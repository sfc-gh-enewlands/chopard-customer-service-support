-- =====================================================================================
-- Chopard Customer Care · Silver layer (Snowflake SQL, CTAS)
--
-- SLV.CASE: one row per Salesforce case, typed, de-duplicated and enriched.
-- All parsing and business rules live here, so gold only models.
--
-- Source: BRZ."CASE" (raw Salesforce export, all text) + REF.COUNTRY, REF.BOUTIQUE,
--         REF.PRODUCT_MASTER.
-- Rules:
--   dates    export text MM/DD/YYYY HH24:MI:SS.FF6 (UTC assumed)
--   channel  Origin mixes channels and chopard.com locale codes; locale codes = Web Form
--   country  Case_Country__c -> boutique account -> web locale -> local subsidiary
--            (subsidiary 01 = Geneva HQ serves many markets, so it is not resolvable)
--   product  clean Product_Reference__c -> exact ref in subject/description -> model code
--            -> model name -> collection only
--   time-to-resolution = ClosedDate - CreatedDate, only for Status = 'Closed'
--            (Closed-Irrelevant = spam, excluded); SLA 48h, target 24h
--   as_of_ts = latest event in the extract, used to age open cases
--   text     subject / description plus stored English and French translations
--            (SLV.TEXT_TRANSLATION, filled by 00_translations.sql; run_snowflake.py --translate)
--   product information (PI) category = the category the customer chose: Salesforce Type 'PI', or
--            'Subject type: Product information' on a chopard.com web form
--   PI subcategory = AI_CLASSIFY (multi-label) on the English subject + description of PI cases
--            only: price / availability / specifications / photos / customization / other. Stored
--            in SLV.CASE_PI_CLASSIFICATION; only new or changed cases are classified.
--   price signals = Product_Reference__c (cleaned), a reference in the subject, the web-form
--            reference and country fields, and the web locale in Origin (language-country, e.g. fr-ch)
-- Object names are placeholders resolved per target from backend/targets.toml:
--   {{slv}}CASE -> e.g. SLV.CASE;  {{src.case}} -> e.g. BRZ."CASE"
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- CASE_PI_CLASSIFICATION: AI_CLASSIFY subcategories for product-information cases.
-- Incremental store, never rebuilt: a case is (re)classified only when its input text changes,
-- so rebuilding silver does not pay for AI_CLASSIFY again. The input is the stored English
-- translation (AI_CLASSIFY works best on English), falling back to the original text.
-- Price is listed first in the routing order because it is what the agent answers.
-- -------------------------------------------------------------------------------------
create table if not exists {{slv}}CASE_PI_CLASSIFICATION (
    case_number        varchar not null,
    pi_source          varchar,
    input_hash         varchar,
    input_text         varchar,
    labels             array,
    pi_subcategory     varchar,
    has_price_request  boolean,
    classified_at      timestamp_ntz,
    method             varchar
);

-- 1) drop stored rows whose case text has changed (they are re-classified below).
-- Delete + insert rather than MERGE: a MERGE whose AI_CLASSIFY source has no rows fails with an
-- internal error, and an unchanged rebuild has no rows to classify.
delete from {{slv}}CASE_PI_CLASSIFICATION k
using (
    with pi as (
        select
            c."CaseNumber" as case_number,
            iff(c."Type" = 'PI', 'Salesforce Type PI', 'Web form subject type') as pi_source,
            'Subject: ' || coalesce(ts.text_en, c."Subject", '') || ' | Message: ' || left(coalesce(td.text_en, c."Description", ''), 3000) as input_text
        from {{src.case}} c
        left join {{slv}}TEXT_TRANSLATION ts on ts.text_hash = sha2(c."Subject", 256)
        left join {{slv}}TEXT_TRANSLATION td on td.text_hash = sha2(c."Description", 256)
        where c."CaseNumber" is not null
          and (c."Type" = 'PI' or startswith(c."Description", 'Subject type: Product information'))
          and c."Status" <> 'Closed-Irrelevant'
        qualify row_number() over (partition by c."CaseNumber" order by c."CreatedDate") = 1
    )
    select case_number, sha2(input_text, 256) as input_hash from pi
) cur
where k.case_number = cur.case_number and k.input_hash <> cur.input_hash;

-- 1b) drop stored rows for cases no longer in scope (Type recoded, or closed as spam)
delete from {{slv}}CASE_PI_CLASSIFICATION k
where not exists (
    select 1 from {{src.case}} c
    where c."CaseNumber" = k.case_number
      and (c."Type" = 'PI' or startswith(c."Description", 'Subject type: Product information'))
      and c."Status" <> 'Closed-Irrelevant'
);

-- 2) classify product-information cases that have no stored row
insert into {{slv}}CASE_PI_CLASSIFICATION (case_number, pi_source, input_hash, input_text, labels, pi_subcategory, has_price_request, classified_at, method)
    with pi as (
        select
            c."CaseNumber" as case_number,
            iff(c."Type" = 'PI', 'Salesforce Type PI', 'Web form subject type') as pi_source,
            'Subject: ' || coalesce(ts.text_en, c."Subject", '') || ' | Message: ' || left(coalesce(td.text_en, c."Description", ''), 3000) as input_text
        from {{src.case}} c
        left join {{slv}}TEXT_TRANSLATION ts on ts.text_hash = sha2(c."Subject", 256)
        left join {{slv}}TEXT_TRANSLATION td on td.text_hash = sha2(c."Description", 256)
        where c."CaseNumber" is not null
          and (c."Type" = 'PI' or startswith(c."Description", 'Subject type: Product information'))
          and c."Status" <> 'Closed-Irrelevant'
        qualify row_number() over (partition by c."CaseNumber" order by c."CreatedDate") = 1
    ),
pending as (
    select pi.*, sha2(pi.input_text, 256) as input_hash
    from pi
    where pi.case_number not in (select case_number from {{slv}}CASE_PI_CLASSIFICATION)
),
classified as (
    select p.*,
            ai_classify(p.input_text, [
                {'label': 'price', 'description': 'Asks the price or cost of a product, or its price in a currency or country.'},
                {'label': 'availability', 'description': 'Asks whether a product is in stock or available in a boutique, country or online, or the delivery time.'},
                {'label': 'specifications', 'description': 'Asks about size, dimensions, materials, movement, water resistance or other technical details.'},
                {'label': 'photos', 'description': 'Asks for photos, pictures or videos of a product.'},
                {'label': 'customization', 'description': 'Asks about engraving, personalisation, resizing or other modifications.'},
                {'label': 'other', 'description': 'Any other product information request.'}
            ], {
                'task_description': 'A Chopard customer asked for product information. Label every kind of information the customer requests.',
                'output_mode': 'multi'
            }):labels::array as labels
    from pending p
)
select
    case_number, pi_source, input_hash, input_text, labels,
    case
        when array_contains('price'::variant, labels) then 'price'
        when array_contains('availability'::variant, labels) then 'availability'
        when array_contains('specifications'::variant, labels) then 'specifications'
        when array_contains('photos'::variant, labels) then 'photos'
        when array_contains('customization'::variant, labels) then 'customization'
        when labels is not null then 'other'
    end as pi_subcategory,
    coalesce(array_contains('price'::variant, labels), false) as has_price_request,
    current_timestamp(),
    'AI_CLASSIFY multi-label'
from classified;

-- -------------------------------------------------------------------------------------
-- CASE: one row per case
-- -------------------------------------------------------------------------------------
-- -------------------------------------------------------------------------------------
-- CASE_TYPE_MAP: the one place Salesforce Type codes get a meaning. Gold DIM_CASE_TYPE takes its
-- labels from here, and silver uses workbench_category when the web form does not say more.
-- Codes not listed are shown as unconfirmed and their cases as not yet categorised.
-- -------------------------------------------------------------------------------------
create or replace table {{slv}}CASE_TYPE_MAP as
select column1 as type_code, column2 as type_label, column3 as workbench_category
from values
    ('AS', 'After-sales', 'after_sales'),
    ('PI', 'Product information', 'product_information'),
    ('OT', 'Other', 'other'),
    ('OI', 'Order information', 'order_information'),
    ('RO', 'Return order', 'returns'),
    ('SP', 'Spam', 'spam');

create or replace table {{slv}}CASE as
with base as (
    select
        c."CaseNumber"                                                        as case_number,
        c."OwnerId"                                                           as owner_id,
        c."ContactId"                                                         as contact_id,
        c."AccountId"                                                         as account_id,
        nullif(trim(c."PreferredLanguage__c"), '')                            as preferred_language,
        c."Boutique_Name__c"                                                  as boutique_account_id,
        nullif(trim(c."Type"), '')                                            as type_code,
        nullif(trim(c."Origin"), '')                                          as origin,
        c."Status"                                                            as status,
        try_to_timestamp(c."CreatedDate", 'MM/DD/YYYY HH24:MI:SS.FF6')        as created_ts,
        try_to_timestamp(c."First_Update_On__c", 'MM/DD/YYYY HH24:MI:SS.FF6') as first_update_ts,
        try_to_timestamp(c."ClosedDate", 'MM/DD/YYYY HH24:MI:SS.FF6')         as closed_ts,
        try_to_double(c."Age__c")                                             as age_days_reported,
        try_to_double(c."Pending_Customer_days__c")                           as pending_customer_days,
        nullif(trim(c."Subsidiary__c"), '')                                   as subsidiary_code,
        upper(nullif(trim(c."Case_Country__c"), ''))                          as country_field,
        c."Product_Reference__c"                                              as product_ref_raw,
        c."Subject"                                                           as subject,
        c."Description"                                                       as description,
        translate(upper(coalesce(c."Subject", '') || ' ' || coalesce(c."Description", '')),
                  '０１２３４５６７８９－', '0123456789-')                    as body
    from {{src.case}} c
    where c."CaseNumber" is not null
    qualify row_number() over (partition by c."CaseNumber" order by c."CreatedDate") = 1
),

as_of as (
    select max(greatest(created_ts, coalesce(closed_ts, created_ts), coalesce(first_update_ts, created_ts))) as as_of_ts
    from base
),

-- country: field -> boutique account -> web locale -> local subsidiary (01 = Geneva HQ, not resolvable)
subsidiary_home as (
    select "subsidiary" as subsidiary_code, "iso" as iso
    from {{src.country}}
    where "subsidiary" <> '01'
    qualify row_number() over (partition by "subsidiary" order by "weight" desc) = 1
),

geo as (
    select
        b.case_number,
        coalesce(cf."iso", bq."country", lc."iso", sh.iso) as country_iso,
        case
            when cf."iso" is not null then 'Case_Country__c'
            when bq."country" is not null then 'Boutique account'
            when lc."iso" is not null then 'Web locale'
            when sh.iso is not null then 'Local subsidiary'
            else 'Unresolved'
        end as country_method
    from base b
    left join {{src.country}} cf on cf."iso" = b.country_field
    left join {{src.boutique}} bq on bq."AccountId" = b.boutique_account_id
    left join {{src.country}} lc
        on regexp_like(b.origin, '^[a-z]{2}-[a-z]{2,3}$') and lc."iso" = upper(split_part(b.origin, '-', 2))
    left join subsidiary_home sh on sh.subsidiary_code = b.subsidiary_code
),

-- product: clean field -> exact ref in text -> model code in text -> model name -> collection only
pm as (
    select upper("ref") as product_ref, upper("family") as model, "collection" as collection, split_part(upper("ref"), '-', 1) as code
    from {{src.product_master}}
),

field_clean as (
    select case_number,
           trim(ltrim(trim(replace(replace(replace(
               translate(upper(coalesce(product_ref_raw, '')), '０１２３４５６７８９－', '0123456789-'),
               chr(8203), ''), chr(65279), ''), 'FW17', '')), '#')) as field
    from base
),

text_hit as (
    select case_number, replace(replace(regexp_substr(body, '[0-9]{2}[0-9A][0-9]{3}[- ]?[0-9]{4}'), '-', ''), ' ', '') as hit
    from base
),

-- the subject alone: web submissions often carry just the reference number there
subject_hit as (
    select case_number,
           nullif(replace(replace(regexp_substr(translate(upper(coalesce(subject, '')), '０１２３４５６７８９－', '0123456789-'),
               '[0-9]{2}[0-9A][0-9]{3}[- ]?[0-9]{4}'), '-', ''), ' ', ''), '') as hit
    from base
),

-- chopard.com web form fields (first lines of the description)
web_form as (
    select case_number,
           nullif(trim(replace(regexp_substr(description, 'Subject type: [^\n]*'), 'Subject type:', '')), '') as form_subject_type,
           nullif(trim(replace(regexp_substr(description, 'Country: [^\n]*'), 'Country:', '')), '') as form_country,
           nullif(trim(replace(regexp_substr(description, 'Reference number: [^\n]*'), 'Reference number:', '')), '') as form_reference
    from base
    where startswith(description, 'Subject type:')
),

model_match as (
    select b.case_number, m.product_ref
    from base b
    join (select model, min(product_ref) as product_ref from pm group by model) m on contains(b.body, m.model)
    qualify row_number() over (partition by b.case_number order by length(m.model) desc) = 1
),

collection_match as (
    select b.case_number, c.collection
    from base b
    join (select distinct collection from pm where collection <> 'Accessories') c on contains(b.body, upper(c.collection))
    qualify row_number() over (partition by b.case_number order by length(c.collection) desc) = 1
),

product as (
    select
        b.case_number,
        coalesce(f.product_ref, sh.product_ref, t.product_ref, k.product_ref, mm.product_ref) as product_ref,
        case
            when f.product_ref is not null then 'Ref field'
            when sh.product_ref is not null then 'Ref in subject'
            when t.product_ref is not null then 'Ref in text'
            when k.product_ref is not null then 'Model code'
            when mm.product_ref is not null then 'Model name'
            when cm.collection is not null then 'Collection only'
            else 'Unresolved'
        end as product_method
    from base b
    left join (select fc.case_number, pm.product_ref from field_clean fc join pm on pm.product_ref = fc.field) f
        on f.case_number = b.case_number
    left join (select h.case_number, pm.product_ref from subject_hit h join pm on pm.product_ref = left(h.hit, 6) || '-' || right(h.hit, 4)) sh
        on sh.case_number = b.case_number
    left join (select h.case_number, pm.product_ref from text_hit h join pm on pm.product_ref = left(h.hit, 6) || '-' || right(h.hit, 4)) t
        on t.case_number = b.case_number
    left join (select h.case_number, min(pm.product_ref) as product_ref from text_hit h join pm on pm.code = left(h.hit, 6) group by h.case_number) k
        on k.case_number = b.case_number
    left join model_match mm on mm.case_number = b.case_number
    left join collection_match cm on cm.case_number = b.case_number
)

select
    b.case_number,
    b.owner_id,
    b.contact_id,
    b.account_id,
    b.boutique_account_id,
    b.type_code,
    b.origin,
    case
        when b.origin in ('Boutique Visit', 'Boutique', 'In Store') then 'Boutique Visit'
        when b.origin in ('Email', 'E-mail', 'Email - Client Service') then 'Email'
        when b.origin = 'WeChat' then 'WeChat'
        when b.origin in ('WhatsApp', 'Whatsapp') then 'WhatsApp'
        when b.origin in ('LINE', 'KakaoTalk', 'Instagram', 'Facebook', 'Live Chat') then 'Other Messaging'
        when regexp_like(b.origin, '^[a-z]{2}-[a-z]{2,3}$') then 'Web Form'
        when b.origin is null then 'Unknown'
        else 'Unmapped'
    end                                                                as channel,
    iff(regexp_like(b.origin, '^[a-z]{2}-[a-z]{2,3}$'), b.origin, null) as site_locale,
    b.status,
    case
        when b.status = 'Closed' then 'Closed'
        when b.status = 'Closed-Irrelevant' then 'Irrelevant'
        else 'Open'
    end                                                                as status_group,
    b.status not in ('Closed', 'Closed-Irrelevant')                    as is_open,
    b.status = 'Closed'                                                as is_resolved,
    b.status <> 'Closed-Irrelevant'                                    as is_genuine,
    b.created_ts,
    b.first_update_ts,
    b.closed_ts,
    a.as_of_ts,
    iff(b.status = 'Closed', datediff('second', b.created_ts, b.closed_ts) / 3600.0, null)                as resolution_hours,
    iff(b.first_update_ts is not null, datediff('second', b.created_ts, b.first_update_ts) / 3600.0, null) as first_response_hours,
    iff(b.status not in ('Closed', 'Closed-Irrelevant'), datediff('second', b.created_ts, a.as_of_ts) / 3600.0, null) as open_age_hours,
    b.age_days_reported,
    b.pending_customer_days,
    b.preferred_language,
    b.subsidiary_code,
    geo.country_iso,
    geo.country_method,
    ctry."name"                                                        as country_name_en,
    ctry."name_fr"                                                     as country_name_fr,
    p.product_ref,
    p.product_method,
    -- case text in the original language and as stored English / French translations
    b.subject,
    b.description,
    ts.text_en                                                         as subject_en,
    ts.text_fr                                                         as subject_fr,
    td.text_en                                                         as description_en,
    td.text_fr                                                         as description_fr,
    -- product information category and its AI_CLASSIFY subcategory
    pic.case_number is not null                                        as is_product_information,
    pic.pi_source,
    pic.pi_subcategory,
    pic.labels                                                         as pi_labels,
    coalesce(pic.has_price_request, false)                             as has_price_request,
    -- workbench category: which Case Support tool handles the case. Salesforce Type alone is not
    -- enough (most codes are unconfirmed and web-form requests are often typed AS), so the web form
    -- subject and the product-information flag come first.
    -- after-sales workshop service: boutique repair intake records (Type AS, Subject SR-<number>). Not customer
    -- contacts: they close when the piece comes back from the workshop and the 48h care SLA does not apply.
    coalesce(b.type_code = 'AS' and startswith(b.subject, 'SR-'), false)  as is_workshop_service,
    case
        when coalesce(b.type_code = 'AS' and startswith(b.subject, 'SR-'), false) then 'after_sales_workshop'
        when pic.case_number is not null then 'product_information'
        when wf.form_subject_type = 'Return of online order' then 'returns'
        when wf.form_subject_type = 'Question related to an online order' then 'order_information'
        when wf.form_subject_type = 'After Sales Service' then 'after_sales'
        when tm.workbench_category is not null and tm.workbench_category <> 'product_information' then tm.workbench_category
        when wf.form_subject_type is not null then 'other'
        else 'uncategorised'
    end                                                                as workbench_category,
    -- price signals: which product, and which market's price the customer is looking at
    nullif(fc.field, '')                                               as product_ref_field,
    fpm.product_ref is not null                                        as product_ref_field_valid,
    iff(sh.hit is not null, left(sh.hit, 6) || '-' || right(sh.hit, 4), null) as subject_ref,
    wf.form_subject_type,
    wf.form_reference,
    wf.form_country,
    split_part(iff(regexp_like(b.origin, '^[a-z]{2}-[a-z]{2,3}$'), b.origin, null), '-', 1) as locale_language,
    lc."iso"                                                           as locale_country_iso,
    iff(regexp_like(b.origin, '^[a-z]{2}-[a-z]{2,3}$') and lc."iso" is null, true, false) as locale_is_international
from base b
cross join as_of a
left join geo on geo.case_number = b.case_number
left join product p on p.case_number = b.case_number
left join {{src.country}} ctry on ctry."iso" = geo.country_iso
left join {{slv}}TEXT_TRANSLATION ts on ts.text_hash = sha2(b.subject, 256)
left join {{slv}}TEXT_TRANSLATION td on td.text_hash = sha2(b.description, 256)
left join {{slv}}CASE_PI_CLASSIFICATION pic on pic.case_number = b.case_number
left join field_clean fc on fc.case_number = b.case_number
left join pm fpm on fpm.product_ref = fc.field
left join subject_hit sh on sh.case_number = b.case_number and sh.hit is not null
left join web_form wf on wf.case_number = b.case_number
left join {{slv}}CASE_TYPE_MAP tm on tm.type_code = b.type_code
left join {{src.country}} lc
    on regexp_like(b.origin, '^[a-z]{2}-[a-z]{2,3}$') and lc."iso" = upper(split_part(b.origin, '-', 2));
