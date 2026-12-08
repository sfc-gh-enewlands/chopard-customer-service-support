-- =====================================================================================
-- Chopard Customer Care · Case Support: product information cases (Snowflake SQL, CTAS)
--
-- Run after 01_silver.sql and 02_gold.sql (star targets only).
--
-- {{slv}}PRODUCT_SKU          ERP SKU master, one row per SKU (extract has duplicated ids)
-- {{slv}}PRICE_CURRENT        current price per SKU x price list x price type, with validity
-- {{gld}}MAP_MARKET_PRICE     market (country) -> price lists in priority order
-- {{gld}}AGENT_DRAFT          one row per open product-information case, tagged with a topic
--                             (price / availability / specifications / photos / customization / other);
--                             for price questions the agent drafts a reply grounded on product + price +
--                             template, otherwise it records why it could not answer
-- {{gld}}DIM_AGENT            registry of workbench agents, their stage and promotion thresholds
-- {{gld}}CASE_ACTION          reviewer decisions (approve / reject / manual reply); never rebuilt
-- {{gld}}V_AGENT_REVIEW       one row per agent draft with its review outcome (Agent Academy)
-- {{gld}}V_WORKBENCH_OPEN     open genuine cases with their workbench category (Workbench overview)
-- {{gld}}V_PRODUCT_INFO_QUEUE cases still needing a human: drafts awaiting approval and cases the
--                             agent could not answer (including rejected drafts)
--
-- The agent here is rule-based and deterministic, a stand-in for the Cortex agent: every value it
-- writes into a reply comes from a table row that the console shows as a source.
-- Object names are placeholders resolved per target from backend/targets.toml.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- PRODUCT_SKU: one row per SKU id. Four ids appear twice in the extract; keep the row with a
-- lifecycle status, then the lowest inventory status code.
-- -------------------------------------------------------------------------------------
create or replace table {{slv}}PRODUCT_SKU as
select
    upper(trim(s.PRODUCT_SKU_ID))                         as product_sku_id,
    s.PRODUCT_MODEL_ID                                    as product_model_id,
    s.INVENTORY_ITEM_STATUS_CODE                          as inventory_status_code,
    s.PRODUCT_LIFECYCLE_STATUS_CODE                       as lifecycle_code,
    s.PRODUCT_LIFECYCLE_STATUS_NAME                       as lifecycle_name,
    s.PRODUCT_EXCLUSIVITY                                 as exclusivity,
    s.DATE_OF_FIRST_PRODUCTION                            as first_production_date,
    s.HJ_TYPE = 'HJ_YES_IT_IS'                            as is_high_jewellery,
    s.PRODUCT_IMAGE_URL                                   as image_url,
    count(*) over (partition by upper(trim(s.PRODUCT_SKU_ID))) > 1 as had_duplicate_id
from {{src.product_sku}} s
where s.PRODUCT_SKU_ID is not null
qualify row_number() over (
    partition by upper(trim(s.PRODUCT_SKU_ID))
    order by s.PRODUCT_LIFECYCLE_STATUS_CODE is null, s.INVENTORY_ITEM_STATUS_CODE
) = 1;

-- -------------------------------------------------------------------------------------
-- PRICE_CURRENT: PRICE holds the current price point; PRICE_HISTORY gives its start date when the
-- (stale) history extract has it. Price lists are a currency, optionally with a market suffix.
-- -------------------------------------------------------------------------------------
create or replace table {{slv}}PRICE_CURRENT as
select
    p.PRICE_ID                                            as price_id,
    upper(trim(p.PRODUCT_SKU_ID))                         as product_sku_id,
    p.CURRENCY_ISO_3                                      as price_list,
    split_part(p.CURRENCY_ISO_3, '-', 1)                  as currency,
    nullif(split_part(p.CURRENCY_ISO_3, '-', 2), '')      as price_list_market,
    p.PRICE_TYPE                                          as price_type,
    p.PRICE                                               as price,
    p.PRICE <= 0                                          as is_placeholder,
    iff(h.START_DATE = '1900-01-01', null, h.START_DATE)  as valid_from,
    h.PRICE_ID is not null                                as in_history_extract,
    s.product_sku_id is not null                          as sku_in_master
from {{src.price}} p
left join {{src.price_history}} h on h.PRICE_ID = p.PRICE_ID
left join {{slv}}PRODUCT_SKU s on s.product_sku_id = upper(trim(p.PRODUCT_SKU_ID));

-- -------------------------------------------------------------------------------------
-- MAP_MARKET_PRICE: which price list serves a customer's market, in priority order.
--   1 market list    <currency>-<country> where one exists (e.g. EUR-DE for Germany)
--   2 local list     the country's currency (REF.COUNTRY)
-- A currency the customer names in the message overrides both (applied in the agent).
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}MAP_MARKET_PRICE as
with lists as (select distinct price_list, currency, price_list_market from {{slv}}PRICE_CURRENT)
select c."iso" as country_iso, c."name" as country_name_en, l.price_list, 1 as priority, 'Market price list' as rule
from {{src.country}} c join lists l on l.currency = c."currency" and l.price_list_market = c."iso"
union all
select c."iso", c."name", c."currency", 2, 'Local currency'
from {{src.country}} c
where exists (select 1 from lists l where l.price_list = c."currency");

-- -------------------------------------------------------------------------------------
-- AGENT_DRAFT: one row per open, genuine case in the product information (PI) category.
-- Topic is the AI_CLASSIFY subcategory from SLV.CASE (pi_subcategory, price first when the
-- customer asks several things). Only price questions get a drafted reply.
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}AGENT_DRAFT as
with msgs as (
    -- everything the customer wrote: email bodies and messaging entries
    select "CaseNumber" as case_number, "TextBody" as txt, "MessageDate" as at from {{src.email_message}} where "Incoming"
    union all
    select "CaseNumber", "Message", "EntryTime" from {{src.messaging_entry}} where "ActorType" = 'EndUser'
),
customer_text as (
    select case_number, listagg(txt, '\n') within group (order by at) as txt from msgs group by case_number
),
open_cases as (
    select
        s.*,
        coalesce(s.subject, '') || ' ' || coalesce(s.description, '') || ' ' || coalesce(t.txt, '') as body
    from {{slv}}CASE s
    left join customer_text t on t.case_number = s.case_number
    where s.is_open and s.is_genuine and s.is_product_information
),
topics as (
    select o.*, coalesce(o.pi_subcategory, 'other') as topic
    from open_cases o
),
price_q as (
    select t.*,
        regexp_substr(upper(t.body), '(^|[^A-Z])(CHF|EUR|USD|GBP|JPY|CNY|HKD|TWD|SGD|KRW|AUD|AED|SAR|CAD)([^A-Z]|$)', 1, 1, 'e', 2) as named_currency
    from topics t
    where t.topic is not null
),
lang as (
    -- reply language: case preferred language, else the contact's, else English; mapped to template languages
    select q.case_number,
        case
            when l in ('zh_cn', 'zh-cn', 'zh_hans', 'zh') then 'zh_CN'
            when l in ('zh_tw', 'zh-tw', 'zh_hk', 'zh_hant') then 'zh_TW'
            else left(l, 2)
        end as lang
    from (
        select q.case_number, lower(coalesce(q.preferred_language, k."language", 'en')) as l
        from price_q q left join {{src.contact}} k on k."ContactId" = q.contact_id
    ) q
),
pm as (select upper("ref") as product_ref, "family" as family, "collection" as collection from {{src.product_master}}),
market_list as (
    -- the chosen price list, in order: a currency the customer names, then the web locale's market
    -- (the chopard.com site the customer was on, e.g. fr-ch), then the case's resolved country
    select q.case_number, c.price_list, c.rule, c.market_iso
    from price_q q
    join (
        select q2.case_number, q2.named_currency as price_list, 'Currency named by the customer' as rule, 0 as priority, null as market_iso
        from price_q q2 where q2.named_currency is not null
        union all
        select q2.case_number, m.price_list, 'Web locale ' || q2.site_locale || ': ' || lower(m.rule), 10 + m.priority, q2.locale_country_iso
        from price_q q2 join {{gld}}MAP_MARKET_PRICE m on m.country_iso = q2.locale_country_iso
        union all
        select q2.case_number, m.price_list, 'Case country: ' || lower(m.rule), 20 + m.priority, q2.country_iso
        from price_q q2 join {{gld}}MAP_MARKET_PRICE m on m.country_iso = q2.country_iso
    ) c on c.case_number = q.case_number
    join {{slv}}PRICE_CURRENT p on p.product_sku_id = q.product_ref and p.price_list = c.price_list and p.price_type = 'Retail'
    qualify row_number() over (partition by q.case_number order by c.priority) = 1
),
variants as (
    -- a model name can cover several variants; they must share one price in the chosen list
    select q.case_number, count(distinct pm2.product_ref) as n_variants, count(distinct p.price) as n_prices
    from price_q q
    join pm pm1 on pm1.product_ref = q.product_ref
    join pm pm2 on pm2.family = pm1.family
    left join market_list ml on ml.case_number = q.case_number
    left join {{slv}}PRICE_CURRENT p on p.product_sku_id = pm2.product_ref and p.price_list = ml.price_list and p.price_type = 'Retail' and not p.is_placeholder
    where q.product_method = 'Model name'
    group by q.case_number
),
tpl as (
    select "language" as lang, "Id" as template_id, "Name" as template_name, "DeveloperName" as template_key, "Body" as template_body
    from {{src.email_template}}
    where "intent_key" = 'price' and "IsActive"
),
assembled as (
    select
        q.case_number,
        q.topic,
        q.subject,
        q.created_ts,
        q.channel,
        q.origin,
        q.country_iso,
        q.country_method,
        -- price signals (SLV.CASE)
        q.site_locale,
        q.locale_language,
        q.locale_country_iso,
        q.locale_is_international,
        q.product_ref_field,
        q.product_ref_field_valid,
        q.subject_ref,
        q.form_reference,
        q.form_country,
        q.pi_source,
        q.pi_labels,
        ml.market_iso,
        q.contact_id,
        k."Name" as contact_name,
        k."last_name" as contact_last_name,
        lg.lang,
        q.named_currency,
        q.product_ref,
        q.product_method,
        pm.family as product_name,
        pm.collection,
        sku.product_sku_id is not null as sku_found,
        ml.price_list,
        ml.rule as price_list_rule,
        pc.price_id,
        pc.currency,
        pc.price,
        pc.is_placeholder,
        pc.valid_from,
        v.n_variants,
        v.n_prices,
        coalesce(t.template_id, te.template_id) as template_id,
        coalesce(t.template_name, te.template_name) as template_name,
        coalesce(t.template_body, te.template_body) as template_body,
        t.template_id is null as template_fallback_en,
        left(regexp_replace(q.body, '\\s+', ' '), 600) as request_excerpt
    from price_q q
    left join lang lg on lg.case_number = q.case_number
    left join {{src.contact}} k on k."ContactId" = q.contact_id
    left join pm on pm.product_ref = q.product_ref
    left join {{slv}}PRODUCT_SKU sku on sku.product_sku_id = q.product_ref
    left join market_list ml on ml.case_number = q.case_number
    left join {{slv}}PRICE_CURRENT pc on pc.product_sku_id = q.product_ref and pc.price_list = ml.price_list and pc.price_type = 'Retail'
    left join variants v on v.case_number = q.case_number
    left join tpl t on t.lang = lg.lang
    left join tpl te on te.lang = 'en'
),
decided as (
    select a.*,
        case
            when a.topic <> 'price' then 'out_of_scope'
            when a.product_ref is null then 'no_product'
            when not a.sku_found then 'not_in_catalogue'
            when coalesce(a.n_prices, 1) > 1 then 'ambiguous_variant'
            when a.country_iso is null and a.locale_country_iso is null and a.named_currency is null then 'no_market'
            when a.price_list is null then 'no_price'
            when a.is_placeholder then 'placeholder_price'
        end as reason_code,
        a.currency || ' ' || trim(to_varchar(a.price, '999,999,999,999')) as price_text
    from assembled a
)
select
    d.*,
    iff(d.reason_code is null, 'answered', 'could_not_answer') as pool,
    case d.reason_code
        when 'out_of_scope' then 'Subcategory: ' || d.topic || '. The agent only answers price requests so far.'
        when 'no_product' then 'No product reference or model name could be identified in the case.'
        when 'not_in_catalogue' then 'The product ' || d.product_ref || ' is not in PRODUCT_SKU.'
        when 'ambiguous_variant' then d.product_name || ' has ' || d.n_variants || ' variants with ' || d.n_prices || ' different prices, and the customer did not say which.'
        when 'no_market' then 'The customer''s market could not be determined (no named currency, ' || iff(d.locale_is_international, 'international web locale ' || d.site_locale, 'no web locale') || ', no case country), so no price list could be chosen.'
        when 'no_price' then 'No retail price for ' || d.product_ref || ' in the price lists for ' || coalesce(d.country_iso, 'this market') || '.'
        when 'placeholder_price' then 'The ' || d.price_list || ' price list holds a placeholder (' || d.price || ') for ' || d.product_ref || '.'
    end as reason,
    iff(d.reason_code is null,
        replace(replace(replace(replace(d.template_body,
            '{{Contact.Name}}', coalesce(d.contact_name, '')),
            '{{Contact.LastName}}', coalesce(d.contact_last_name, '')),
            '{{Product.Name}}', d.product_name || ' (ref. ' || d.product_ref || ')'),
            '{{Price}}', d.price_text),
        null) as draft_body,
    -- the agent responsible for this topic; price is the only one built so far
    iff(d.topic = 'price', 'pi_price', null) as agent_id,
    iff(d.topic = 'price', '1.0', null) as agent_version,
    current_timestamp() as generated_at
from decided d;

-- -------------------------------------------------------------------------------------
-- DIM_AGENT: the workbench agents. stage: planned -> human_review (every draft approved by a
-- reviewer) -> auto_send (replies go to the customer directly). The promotion thresholds are a
-- proposal for the team to agree, measured over the last window_days of reviews.
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}DIM_AGENT as
select
    column1 as agent_id, column2 as agent_name, column3 as workbench, column4 as topic,
    column5 as agent_version, column6 as stage, column7 as description,
    column8::int as min_reviews, column9::float as min_unedited_rate, column10::float as max_reject_rate,
    column11::int as window_days
from values
    ('pi_price', 'Price reply', 'Product Information', 'price', '1.0', 'human_review',
     'Answers price requests from the retail price list of the customer''s market, using the price reply template in the customer''s language.',
     100, 0.95, 0.02, 30),
    ('pi_availability', 'Availability reply', 'Product Information', 'availability', null, 'planned',
     'Will answer stock and availability questions.', 100, 0.95, 0.02, 30),
    ('pi_specifications', 'Specifications reply', 'Product Information', 'specifications', null, 'planned',
     'Will answer questions on materials, dimensions and movements.', 100, 0.95, 0.02, 30),
    ('pi_photos', 'Photos reply', 'Product Information', 'photos', null, 'planned',
     'Will send product imagery on request.', 100, 0.95, 0.02, 30),
    ('pi_customization', 'Customization reply', 'Product Information', 'customization', null, 'planned',
     'Will handle engraving and personalisation requests.', 100, 0.95, 0.02, 30);

-- -------------------------------------------------------------------------------------
-- CASE_ACTION: reviewer decisions, appended by the app. Not rebuilt (create if not exists).
--   approved     agent draft sent as is or edited; case moves to 'Awaiting customer'
--   rejected     draft refused; the case returns to the 'could not answer' pool
--   replied      reviewer wrote the reply for a case the agent could not answer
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
    acted_at       timestamp_ntz default current_timestamp()
);

-- Review capture for the Agent Academy, filled by the app when the action is written. The draft
-- is copied so a review stays measurable after AGENT_DRAFT is rebuilt.
--   edit_distance  EDITDISTANCE(draft, sent reply); 0 = approved exactly as the agent wrote it
--   price_kept     the quoted price is still in the sent reply
--   reject_code    structured reason chosen by the reviewer; reject_reason holds any free text
--   review_seconds time from opening the case to the decision
alter table {{gld}}CASE_ACTION add column if not exists agent_id varchar;
alter table {{gld}}CASE_ACTION add column if not exists agent_version varchar;
alter table {{gld}}CASE_ACTION add column if not exists draft_body varchar;
alter table {{gld}}CASE_ACTION add column if not exists draft_lang varchar;
alter table {{gld}}CASE_ACTION add column if not exists draft_length number;
alter table {{gld}}CASE_ACTION add column if not exists edit_distance number;
alter table {{gld}}CASE_ACTION add column if not exists price_kept boolean;
alter table {{gld}}CASE_ACTION add column if not exists reject_code varchar;
alter table {{gld}}CASE_ACTION add column if not exists review_seconds number;

-- -------------------------------------------------------------------------------------
-- V_PRODUCT_INFO_QUEUE: what still needs a human. A case leaves once a reply is sent
-- (approved or replied -> Awaiting customer); a rejected draft moves it to 'could_not_answer'.
-- -------------------------------------------------------------------------------------
create or replace view {{gld}}V_PRODUCT_INFO_QUEUE as
with last_action as (
    select * from {{gld}}CASE_ACTION
    qualify row_number() over (partition by case_number order by acted_at desc) = 1
)
select
    d.case_number,
    coalesce(d.subject, left(d.request_excerpt, 80)) as title,
    coalesce(s.subject_en, left(s.description_en, 80)) as title_en,
    coalesce(s.subject_fr, left(s.description_fr, 80)) as title_fr,
    d.topic,
    -- every subcategory tag on the case (a case can carry several); untagged cases keep their routing topic
    iff(array_size(d.pi_labels) > 0, d.pi_labels, array_construct(d.topic)) as labels,
    d.created_ts,
    d.channel,
    d.country_iso,
    s.country_name_en,
    s.country_name_fr,
    d.lang,
    iff(la.action = 'rejected', 'could_not_answer', d.pool) as pool,
    iff(la.action = 'rejected', 'Draft rejected by reviewer' || coalesce(': ' || la.reject_reason, ''), d.reason) as reason,
    d.product_ref,
    d.price_list,
    la.action as last_action
from {{gld}}AGENT_DRAFT d
join {{slv}}CASE s on s.case_number = d.case_number
left join last_action la on la.case_number = d.case_number
where la.action is null or la.action not in ('approved', 'replied');

-- -------------------------------------------------------------------------------------
-- V_AGENT_REVIEW: one row per agent draft. The first approve/reject decision on a draft is its
-- outcome; drafts still in the queue are pending. Segments come from the case in silver.
--   approved_unedited  sent exactly as drafted (what auto-send would have done)
--   approved_edited    sent after the reviewer changed it
--   rejected           discarded; the reviewer answers the case instead
-- -------------------------------------------------------------------------------------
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
select r.*, s.channel, s.country_iso, s.country_name_en, s.country_name_fr, s.created_ts
from (select * from reviewed union all select * from pending) r
join {{slv}}CASE s on s.case_number = r.case_number;

-- -------------------------------------------------------------------------------------
-- V_WORKBENCH_OPEN: one row per open genuine case at the extract date, with the workbench category
-- from silver and the open-age measures from the case fact.
-- -------------------------------------------------------------------------------------
create or replace view {{gld}}V_WORKBENCH_OPEN as
select
    f.case_number,
    s.workbench_category,
    s.type_code,
    s.form_subject_type,
    st.status,
    o.channel,
    s.country_iso,
    s.country_name_en,
    f.created_ts,
    f.as_of_ts,
    f.open_age_hours,
    f.open_overdue_count = 1 as is_over_sla,
    f.is_workshop_service,
    f.created_ts >= dateadd(day, -7, f.as_of_ts) as is_new_7d
from {{gld}}FCT_CASE f
join {{gld}}DIM_STATUS st on st.status_key = f.status_key
join {{gld}}DIM_ORIGIN o on o.origin_key = f.origin_key
join {{slv}}CASE s on s.case_number = f.case_number
where st.is_open and st.is_genuine;

