-- =====================================================================================
-- Customer account · Product Information support, part 2: agent drafts, review capture, queue.
-- Same shape as the demo model (sql/03_support.sql) so the console and Agent Academy are shared.
--
-- {{gld}}AGENT_DRAFT          one row per open case in EXPLORE_PI_SUBCATEGORIES, with topic, product,
--                             price and a drafted price reply (or why the agent could not answer)
-- {{gld}}CASE_ACTION          reviewer decisions; never rebuilt
-- {{gld}}V_PRODUCT_INFO_QUEUE cases still needing a human
-- {{gld}}DIM_AGENT            agent registry and promotion thresholds
-- {{gld}}V_AGENT_REVIEW       one row per agent draft with its review outcome
--
-- Rule-based, like the demo agent: every value in a reply comes from a row the console shows.
-- Product: Product_Reference__c (else a reference in the subject). A reference starting with @ is the
-- chopard.com reference of a product model (PRODUCT_SKU.PRODUCT_MODEL_ID). The model id is @ + the SKU
-- the website page shows (3,121 of 4,637 models), so that SKU is the one priced. Only when the model has
-- no such SKU and its variants are priced differently does the agent decline (ambiguous_variant).
-- Currency, first that has a retail price for the product: one the customer names, the web locale's
-- country, the case country (GLD_MAP_COUNTRY_CURRENCY, CHF where the country has no price list), CHF.
-- =====================================================================================

create or replace table {{gld}}AGENT_DRAFT as
with pi as (
    select
        e."CaseNumber"                                                        as case_number,
        nullif(trim(e."Subject"), '')                                         as subject,
        nullif(trim(e."Description"), '')                                     as description,
        e."Status"                                                            as status,
        e."Origin"                                                            as origin,
        try_to_timestamp(e."CreatedDate", 'MM/DD/YYYY HH24:MI:SS.FF6')        as created_ts,
        upper(nullif(trim(e."Case_Country__c"), ''))                          as country_iso,
        lower(nullif(trim(e."PreferredLanguage__c"), ''))                     as preferred_language,
        e."ContactEmail"                                                      as contact_email,
        nullif(trim(e."Product_Reference__c"), '')                            as product_ref_field,
        coalesce(e."PI_SUBCATEGORIES":labels::array, array_construct())       as labels
    from {{src.pi_cases}} e
    where e."CaseNumber" is not null
      and e."Status" in ('New', 'In Progress', 'Pending - Customer', 'Pending - Internal')
    qualify row_number() over (partition by e."CaseNumber" order by e."CreatedDate") = 1
),
base as (
    select
        p.*,
        iff(regexp_like(p.origin, '^[a-z]{2}-[a-z]{2,4}$'), 'Web Form', coalesce(p.origin, 'Unknown')) as channel,
        iff(regexp_like(p.origin, '^[a-z]{2}-[a-z]{2,4}$'), p.origin, null)                         as site_locale,
        iff(regexp_like(p.origin, '^[a-z]{2}-[a-z]{2}$'), upper(split_part(p.origin, '-', 2)), null) as locale_country_iso,
        p.origin = 'en-intl' or regexp_like(p.origin, '^[a-z]{2}-intl$')                             as locale_is_international,
        -- topic: price first when the customer asks several things, then the order of the labels
        case
            when array_contains('price-request'::variant, p.labels) then 'price'
            when array_contains('availbility-request'::variant, p.labels) then 'availability'
            when array_contains('specs-request'::variant, p.labels) then 'specifications'
            when array_contains('media-request'::variant, p.labels) then 'photos'
            when array_contains('customization-request'::variant, p.labels) then 'customization'
            else 'other'
        end                                                                                           as topic,
        array_construct_compact(
            iff(array_contains('price-request'::variant, p.labels), 'price', null),
            iff(array_contains('availbility-request'::variant, p.labels), 'availability', null),
            iff(array_contains('specs-request'::variant, p.labels), 'specifications', null),
            iff(array_contains('media-request'::variant, p.labels), 'photos', null),
            iff(array_contains('customization-request'::variant, p.labels), 'customization', null),
            iff(array_contains('other'::variant, p.labels), 'other', null))                           as pi_labels,
        -- a currency the customer names in the subject or message
        regexp_substr(upper(coalesce(p.subject, '') || ' ' || coalesce(p.description, '')),
            '(^|[^A-Z])(CHF|EUR|USD|GBP|JPY|CNY|HKD|TWD|SGD|KRW|AUD|AED|SAR|CAD|QAR|KWD|BHD|INR|MYR|THB)([^A-Z]|$)', 1, 1, 'e', 2) as named_currency,
        -- product reference: the field, else one in the subject; strip a 'Ref. number:' label
        nullif(upper(trim(regexp_replace(
            coalesce(p.product_ref_field, regexp_substr(p.subject, '@?[0-9A-Z]{4,8}-[0-9A-Z]{2,5}')),
            '^\\s*REF\\.?\\s*(NUMBER)?\\s*:?\\s*', '', 1, 1, 'i'))), '')                               as product_ref,
        case
            when p.product_ref_field is not null and startswith(trim(p.product_ref_field), '@') then 'Product_Reference__c (website model reference)'
            when p.product_ref_field is not null then 'Product_Reference__c'
            when regexp_substr(p.subject, '@?[0-9A-Z]{4,8}-[0-9A-Z]{2,5}') is not null then 'Reference in subject'
            else 'Not identified'
        end                                                                                           as product_method,
        regexp_substr(p.subject, '@?[0-9A-Z]{4,8}-[0-9A-Z]{2,5}')                                     as subject_ref
    from pi p
),
cand as (
    -- SKUs the reference points to: the SKU itself, or every SKU of a model (@ reference)
    select b.case_number, s.*,
           -- the SKU itself, or the SKU a website model reference (@ + SKU) names
           s.product_sku_id = ltrim(b.product_ref, '@') as is_exact
    from base b
    join {{slv}}PRODUCT_SKU s
      on s.product_sku_id = b.product_ref
      or s.product_model_id = b.product_ref
      or (left(b.product_ref, 1) <> '@' and s.product_model_id = '@' || b.product_ref)
),
matched as (
    select case_number, count(*) as n_variants, count_if(is_exact) > 0 as has_exact,
           count_if(is_exact) > 0 and count(*) > 1 as is_model_head from cand group by 1
),
chosen as (
    select * from cand
    qualify row_number() over (partition by case_number order by is_exact desc, product_sku_id) = 1
),
retail as (
    select PRODUCT_SKU_ID as product_sku_id, CURRENCY_ISO_3 as currency, PRICE as price, PRICE_ID as price_id
    from {{src.price}}
    where PRICE_TYPE = 'Retail Price'
),
currency_cand as (
    select b.case_number, b.named_currency as currency, 'Currency named by the customer' as rule, 0 as priority, false as is_fallback, null as market_iso
    from base b where b.named_currency is not null
    union all
    select b.case_number, m.price_currency,
           'Web locale ' || b.site_locale || ': ' || iff(m.is_fallback, 'no ' || coalesce(m.currency_iso3, 'local') || ' price list, CHF', m.price_currency),
           10, m.is_fallback, b.locale_country_iso
    from base b join {{gld}}MAP_COUNTRY_CURRENCY m on m.country_iso2 = b.locale_country_iso
    union all
    select b.case_number, m.price_currency,
           'Case country ' || b.country_iso || ': ' || iff(m.is_fallback, 'no ' || coalesce(m.currency_iso3, 'local') || ' price list, CHF', m.price_currency),
           20, m.is_fallback, b.country_iso
    from base b join {{gld}}MAP_COUNTRY_CURRENCY m on m.country_iso2 = b.country_iso
    union all
    select b.case_number, 'CHF', 'CHF fallback (no price in the market currency)', 90, true, null from base b
),
market as (
    -- the first currency with a retail price for the chosen SKU
    select k.case_number, k.currency, k.rule, k.is_fallback, k.market_iso, r.price, r.price_id
    from currency_cand k
    join chosen c on c.case_number = k.case_number
    join retail r on r.product_sku_id = c.product_sku_id and r.currency = k.currency
    qualify row_number() over (partition by k.case_number order by k.priority) = 1
),
variant_prices as (
    -- prices of all variants of the model in the chosen currency (shown to the reviewer; decisive only when
    -- the reference does not name one SKU)
    select k.case_number, count(distinct r.price) as n_prices, min(r.price) as variant_min_price, max(r.price) as variant_max_price
    from cand k
    join market m on m.case_number = k.case_number
    left join retail r on r.product_sku_id = k.product_sku_id and r.currency = m.currency and r.price > 1
    group by 1
),
lang as (
    select b.case_number,
        case
            when l like 'zh%' and (l like '%tw%' or l like '%hk%' or l like '%hant%') then 'zh_TW'
            when l like 'zh%' then 'zh_CN'
            else left(l, 2)
        end as lang
    from (select b.case_number, coalesce(b.preferred_language, split_part(b.site_locale, '-', 1), 'en') as l from base b) b
),
assembled as (
    select
        b.case_number, b.topic, b.subject, b.description, b.status, b.origin, b.created_ts, b.channel,
        b.country_iso, gc.country_name_en, gc.country_name_fr,
        iff(b.country_iso is not null, 'Case_Country__c', 'Not set') as country_method,
        b.site_locale, split_part(b.site_locale, '-', 1) as locale_language, b.locale_country_iso, b.locale_is_international,
        b.product_ref_field, b.subject_ref, b.pi_labels, b.preferred_language, b.contact_email,
        'EXPLORE_PI_SUBCATEGORIES' as pi_source,
        b.named_currency, m.market_iso,
        b.product_ref, b.product_method,
        c.product_sku_id, c.product_model_id, c.lifecycle_name, c.lifecycle_code, c.first_production_date,
        c.image_url, c.inventory_status_code, c.is_high_jewellery, c.had_duplicate_id,
        c.product_sku_id is not null as sku_found,
        mt.n_variants, mt.has_exact, mt.is_model_head, vp.n_prices, vp.variant_min_price, vp.variant_max_price,
        m.currency as price_list, m.rule as price_list_rule, m.is_fallback as price_is_fallback,
        m.price_id, m.currency, m.price, m.price <= 1 as is_placeholder,
        coalesce(lg.lang, 'en') as lang,
        coalesce(t.template_id, te.template_id) as template_id,
        coalesce(t.name, te.name) as template_name,
        coalesce(t.body, te.body) as template_body,
        coalesce(t.is_placeholder, te.is_placeholder) as template_is_placeholder,
        t.template_id is null as template_fallback_en,
        left(regexp_replace(coalesce(b.description, b.subject, ''), '\\s+', ' '), 600) as request_excerpt
    from base b
    left join {{gld}}MAP_COUNTRY_CURRENCY gc on gc.country_iso2 = b.country_iso
    left join chosen c on c.case_number = b.case_number
    left join matched mt on mt.case_number = b.case_number
    left join market m on m.case_number = b.case_number
    left join variant_prices vp on vp.case_number = b.case_number
    left join lang lg on lg.case_number = b.case_number
    left join {{gld}}EMAIL_TEMPLATE t on t.language = coalesce(lg.lang, 'en')
    left join {{gld}}EMAIL_TEMPLATE te on te.language = 'en'
),
decided as (
    select a.*,
        case
            when a.topic <> 'price' then 'out_of_scope'
            when a.product_ref is null then 'no_product'
            when not a.sku_found then 'not_in_catalogue'
            when not a.has_exact and coalesce(a.n_prices, 1) > 1 then 'ambiguous_variant'
            when a.price is null then 'no_price'
            when a.is_placeholder then 'placeholder_price'
        end as reason_code,
        a.currency || ' ' || trim(to_varchar(a.price, '999,999,999,999')) as price_text,
        iff(a.has_exact, a.product_sku_id, ltrim(a.product_ref, '@')) as product_display
    from assembled a
)
select
    d.*,
    iff(d.reason_code is null, 'answered', 'could_not_answer') as pool,
    case d.reason_code
        when 'out_of_scope' then 'Subcategory: ' || d.topic || '. The agent only answers price requests so far.'
        when 'no_product' then 'No product reference in Product_Reference__c or the subject.'
        when 'not_in_catalogue' then 'The reference ' || d.product_ref || ' is not in PRODUCT_SKU (as a SKU or a model).'
        when 'ambiguous_variant' then 'Model ' || d.product_ref || ' has ' || d.n_variants || ' variants with ' || d.n_prices || ' different prices in ' || d.currency || ', and the customer did not say which.'
        when 'no_price' then 'No retail price for ' || d.product_sku_id || ' in the market currency or CHF.'
        when 'placeholder_price' then 'The ' || d.currency || ' retail price for ' || d.product_sku_id || ' is a placeholder (' || d.price || ').'
    end as reason,
    iff(d.reason_code is null,
        replace(replace(d.template_body, '{{Product.Name}}', 'ref. ' || d.product_display), '{{Price}}', d.price_text),
        null) as draft_body,
    iff(d.topic = 'price', 'pi_price', null) as agent_id,
    iff(d.topic = 'price', '1.0', null) as agent_version,
    current_timestamp() as generated_at
from decided d;

-- -------------------------------------------------------------------------------------
-- CASE_ACTION: reviewer decisions, appended by the app. Not rebuilt (create if not exists).
-- -------------------------------------------------------------------------------------
create table if not exists {{gld}}CASE_ACTION (
    action_id      varchar default uuid_string(),
    case_number    varchar not null,
    action         varchar not null,
    reply_body     varchar,
    was_edited     boolean,
    reject_reason  varchar,
    new_status     varchar,
    acted_by       varchar default current_user(),
    acted_at       timestamp_ntz default current_timestamp(),
    agent_id       varchar,
    agent_version  varchar,
    draft_body     varchar,
    draft_lang     varchar,
    draft_length   number,
    edit_distance  number,
    price_kept     boolean,
    reject_code    varchar,
    review_seconds number
);

-- -------------------------------------------------------------------------------------
-- V_PRODUCT_INFO_QUEUE: what still needs a human. Approved or replied cases leave the queue,
-- a rejected draft moves the case to could_not_answer. No translations in this account.
-- -------------------------------------------------------------------------------------
create or replace view {{gld}}V_PRODUCT_INFO_QUEUE as
with last_action as (
    select * from {{gld}}CASE_ACTION
    qualify row_number() over (partition by case_number order by acted_at desc) = 1
)
select
    d.case_number,
    coalesce(d.subject, left(d.request_excerpt, 80)) as title,
    null::varchar as title_en,
    null::varchar as title_fr,
    d.topic,
    -- every subcategory tag on the case (a case can carry several); untagged cases keep their routing topic
    iff(array_size(d.pi_labels) > 0, d.pi_labels, array_construct(d.topic)) as labels, d.created_ts, d.channel, d.country_iso, d.country_name_en, d.country_name_fr, d.lang,
    iff(la.action = 'rejected', 'could_not_answer', d.pool) as pool,
    iff(la.action = 'rejected', 'Draft rejected by reviewer' || coalesce(': ' || la.reject_reason, ''), d.reason) as reason,
    d.product_ref, d.price_list,
    la.action as last_action
from {{gld}}AGENT_DRAFT d
left join last_action la on la.case_number = d.case_number
where la.action is null or la.action not in ('approved', 'replied');

-- -------------------------------------------------------------------------------------
-- DIM_AGENT and V_AGENT_REVIEW: Agent Academy, as in the demo model.
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}DIM_AGENT as
select
    column1 as agent_id, column2 as agent_name, column3 as workbench, column4 as topic,
    column5 as agent_version, column6 as stage, column7 as description,
    column8::int as min_reviews, column9::float as min_unedited_rate, column10::float as max_reject_rate,
    column11::int as window_days
from values
    ('pi_price', 'Price reply', 'Product Information', 'price', '1.0', 'human_review',
     'Answers price requests with the retail price in the customer''s market currency (CHF where the market has no price list), using the price reply template in the customer''s language. Templates are placeholders until Chopard shares its own.',
     100, 0.95, 0.02, 30),
    ('pi_availability', 'Availability reply', 'Product Information', 'availability', null, 'planned',
     'Will answer stock and availability questions.', 100, 0.95, 0.02, 30),
    ('pi_specifications', 'Specifications reply', 'Product Information', 'specifications', null, 'planned',
     'Will answer questions on materials, dimensions and movements.', 100, 0.95, 0.02, 30),
    ('pi_photos', 'Photos reply', 'Product Information', 'photos', null, 'planned',
     'Will send product imagery on request.', 100, 0.95, 0.02, 30),
    ('pi_customization', 'Customization reply', 'Product Information', 'customization', null, 'planned',
     'Will handle engraving and personalisation requests.', 100, 0.95, 0.02, 30);

create or replace view {{gld}}V_AGENT_REVIEW as
with decision as (
    select * from {{gld}}CASE_ACTION
    where agent_id is not null and action in ('approved', 'rejected')
    qualify row_number() over (partition by case_number, agent_id order by acted_at) = 1
),
reviewed as (
    select
        x.agent_id, x.agent_version, x.case_number, x.draft_lang as lang,
        iff(x.action = 'rejected', 'rejected', iff(x.edit_distance = 0, 'approved_unedited', 'approved_edited')) as outcome,
        x.edit_distance, x.draft_length,
        x.edit_distance / greatest(x.draft_length, 1) as edit_ratio,
        x.price_kept, x.reject_code, x.reject_reason, x.review_seconds,
        x.acted_by as reviewer, x.acted_at as decided_at, x.draft_body, x.reply_body
    from decision x
),
pending as (
    select
        d.agent_id, d.agent_version, d.case_number, d.lang, 'pending' as outcome,
        null::number, length(d.draft_body), null::float, null::boolean, null, null, null::number,
        null, null::timestamp_ntz, d.draft_body, null
    from {{gld}}AGENT_DRAFT d
    where d.pool = 'answered' and d.agent_id is not null
      and not exists (select 1 from {{gld}}CASE_ACTION a where a.case_number = d.case_number)
)
select r.*, d.channel, d.country_iso, d.country_name_en, d.country_name_fr, d.created_ts
from (select * from reviewed union all select * from pending) r
left join {{gld}}AGENT_DRAFT d on d.case_number = r.case_number;
