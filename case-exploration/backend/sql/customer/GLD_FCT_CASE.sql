use role DEV_SFL_SC_AICUSTOMERSERVICE_AUDIENCE_DATAENGINEER_AD;
use database dev_db;
use schema ai_customer_service;

-- =====================================================================================
-- Chopard Customer Care · FCT_CASE baseline (Snowflake SQL, CTAS)
--
-- FCT_CASE: one row per Salesforce case (accumulating snapshot:
-- created -> first agent update -> closed), built straight from the raw CASE export.
--
-- Source: DEV_DB.AI_CUSTOMER_SERVICE."CASE" (raw Salesforce export, all text).
-- This environment has no SLV / REF / BRZ."USER" / DIM_* objects yet, so the silver
-- typing step is inlined as the case_base CTE and every dimension key is commented out.
-- Rules (same as SLV.CASE / GLD.FCT_CASE):
-- dates export text MM/DD/YYYY HH24:MI:SS.FF6 (UTC assumed)
-- time-to-resolution = ClosedDate - CreatedDate, only for Status = 'Closed'
-- (Closed-Irrelevant = spam, excluded); SLA 48h, target 24h
-- as_of_ts = latest event in the extract, used to age open cases
-- =====================================================================================
-- =====================================================================================
-- GLD_FCT_CASE: one row per Salesforce case (accumulating snapshot), customer account.
-- Run with: use database DEV_DB; use schema AI_CUSTOMER_SERVICE;
--
-- Grain: CaseNumber (unique in the extract; the qualify only guards a re-load).
-- Dates arrive as text 'MM/DD/YYYY HH24:MI:SS.FF6' in the org time zone (assumed UTC, not verified).
-- First_Update_On__c is a DATE (time always 00:00), so first response is measured in calendar days.
-- Point-in-time snapshot as of 2026-10-15 23:59:59 UTC: cases created later are dropped; closes and
-- first updates after the cutoff are rolled back (case re-opened as 'In Progress'); age and
-- pending-customer days are recalculated to the cutoff. Raw Status kept as current_status.
-- Type meanings confirmed so far: AS, PI, OT, OI, RO and SP (spam). Add codes to type_map as Chopard confirms them.
--
-- After-sales split: Type AS mixes two things.
--   workshop service  boutique / WeChat repair intake records (Subject 'SR-<number>'): a piece taken in
--                     for the workshop, closed when it is returned (~30 days). Not a customer contact,
--                     so the 48h care SLA does not apply and they are kept out of the SLA counts.
--   enquiry           customers writing in by web form or email about repairs, straps, warranty...
-- workbench_category: 'after_sales' (enquiries) and 'after_sales_workshop' (service records).
-- =====================================================================================
create or replace table GLD_FCT_CASE as
with type_map (type_code, type_label, workbench_category) as (
    select * from values
        ('AS', 'After-sales', 'after_sales'),
        ('PI', 'Product information', 'product_information'),
        ('OT', 'Other', 'other'),
        ('OI', 'Order information', 'order_information'),
        ('RO', 'Return order', 'returns'),
        ('SP', 'Spam', 'spam')
),
case_base as (
    select
        c."CaseNumber"                                                         as case_number,
        -- status, normalised spelling kept separate from the raw value
        c."Status"                                                             as current_status,
        -- what the case is about and where it came from
        nullif(trim(c."Type"), '')                                             as type_code,
        -- a repair intake record logged by a boutique: Subject is the service request number
        coalesce(nullif(trim(c."Type"), '') = 'AS' and startswith(c."Subject", 'SR-'), false) as is_workshop_service,
        c."Origin"                                                             as origin,
        iff(regexp_like(c."Origin", '^[a-z]{2}-[a-z]{2,4}$'), 'Web Form', coalesce(c."Origin", 'Unknown')) as channel,
        iff(regexp_like(c."Origin", '^[a-z]{2}-[a-z]{2,4}$'), c."Origin", null) as site_locale,
        upper(nullif(trim(c."Case_Country__c"), ''))                           as country_iso,
        lower(nullif(trim(c."PreferredLanguage__c"), ''))                      as preferred_language,
        nullif(trim(c."Subsidiary__c"), '')                                    as subsidiary_code,
        nullif(trim(c."Product_Reference__c"), '')                             as product_ref,
        c."OwnerId"                                                            as owner_id,
        c."ContactId"                                                          as contact_id,
        c."AccountId"                                                          as account_id,
        -- milestones
        try_to_timestamp(c."CreatedDate", 'MM/DD/YYYY HH24:MI:SS.FF6')         as created_ts,
        try_to_timestamp(c."ClosedDate", 'MM/DD/YYYY HH24:MI:SS.FF6')          as closed_ts,
        try_to_date(c."First_Update_On__c", 'MM/DD/YYYY HH24:MI:SS.FF6')       as first_update_date,
        try_to_double(c."Age__c")                                              as age_days_reported,
        try_to_double(c."Pending_Customer_days__c")                            as pending_customer_days
    from "CASE" c
    where c."CaseNumber" is not null
    qualify row_number() over (
        partition by c."CaseNumber"
        order by try_to_timestamp(c."ClosedDate", 'MM/DD/YYYY HH24:MI:SS.FF6') desc nulls last,
                 try_to_timestamp(c."CreatedDate", 'MM/DD/YYYY HH24:MI:SS.FF6') desc
    ) = 1
),
as_of as (
    -- fixed snapshot point: end of day 15 Oct 2026 (UTC)
    select '2026-10-15 23:59:59.999999'::timestamp_ntz as as_of_ts
),
snap as (
    -- rewind each case to how it looked at as_of_ts
    select
        b.* exclude (closed_ts, first_update_date, age_days_reported, pending_customer_days),
        a.as_of_ts,
        b.closed_ts > a.as_of_ts                                               as closed_after_as_of,
        iff(b.closed_ts <= a.as_of_ts, b.closed_ts, null)                      as closed_ts,
        iff(b.first_update_date <= a.as_of_ts::date, b.first_update_date, null) as first_update_date,
        -- closed after the cutoff -> still open at the cutoff; true interim status is unknown
        iff(closed_after_as_of
                and b.current_status in ('Closed', 'Closed-Irrelevant'),
            'In Progress', b.current_status)                                   as status,
        b.age_days_reported                                                    as age_days_reported_extract,
        b.pending_customer_days                                                as pending_customer_days_extract
    from case_base b
    cross join as_of a
    where b.created_ts <= a.as_of_ts
),
snap_status as (
    select
        s.*,
        case s.status
            when 'Closed' then 'Closed'
            when 'Closed-Irrelevant' then 'Irrelevant'
            when 'New' then 'Open'
            when 'In Progress' then 'Open'
            when 'Pending - Customer' then 'Open'
            when 'Pending - Internal' then 'Open'
            else 'Unknown'
        end                                                                    as status_group,
        s.status = 'Closed'                                                    as is_resolved,
        s.status in ('New', 'In Progress', 'Pending - Customer', 'Pending - Internal') as is_open,
        coalesce(s.status <> 'Closed-Irrelevant', false)                       as is_genuine,
        -- age recalculated to the snapshot: created -> closed, or created -> as_of if still open
        datediff('second', s.created_ts, coalesce(s.closed_ts, s.as_of_ts)) / 86400.0 as age_days_reported
    from snap s
),
c as (
    select
        b.*,
        -- no pending-customer history in the extract: cap the extract value at the snapshot age
        least(b.pending_customer_days_extract, b.age_days_reported)            as pending_customer_days,
        t.type_label,
        iff(b.type_code = 'AS', iff(b.is_workshop_service, 'workshop_service', 'enquiry'), null) as after_sales_kind,
        iff(b.is_workshop_service, 'after_sales_workshop',
            coalesce(t.workbench_category, 'uncategorised'))                   as workbench_category,
        -- negative spans are data errors: keep them out of the measures
        iff(b.is_resolved and b.closed_ts >= b.created_ts,
            datediff('second', b.created_ts, b.closed_ts) / 3600.0, null)       as resolution_hours,
        iff(b.first_update_date >= b.created_ts::date,
            datediff('day', b.created_ts::date, b.first_update_date), null)     as first_response_days,
        iff(b.is_open, datediff('second', b.created_ts, b.as_of_ts) / 3600.0, null) as open_age_hours
    from snap_status b
    left join type_map t on t.type_code = b.type_code
)
select
    -- degenerate dimension and descriptive attributes (until the DIM_* tables exist)
    c.case_number,
    c.status,
    c.current_status,
    c.closed_after_as_of,
    c.status_group,
    c.is_open,
    c.is_resolved,
    c.is_genuine,
    c.type_code,
    c.type_label,
    c.workbench_category,
    c.is_workshop_service,
    c.after_sales_kind,                    -- AS only: 'workshop_service' | 'enquiry'
    c.origin,
    c.channel,
    c.site_locale,
    c.country_iso,
    c.preferred_language,
    c.subsidiary_code,
    c.product_ref,
    c.owner_id,
    c.contact_id,
    c.account_id,
    -- date keys (YYYYMMDD)
    to_number(to_char(c.created_ts, 'YYYYMMDD'))                               as created_date_key,
    to_number(to_char(c.first_update_date, 'YYYYMMDD'))                        as first_response_date_key,
    to_number(to_char(c.closed_ts, 'YYYYMMDD'))                                as closed_date_key,
    -- milestones
    c.created_ts,
    c.first_update_date,
    c.closed_ts,
    c.as_of_ts,
    hour(c.created_ts)                                                         as created_hour_utc,
    -- additive measures; open and SLA counts are for genuine cases only
    1                                                                          as case_count,
    iff(c.is_resolved, 1, 0)                                                   as resolved_count,
    iff(c.is_open, 1, 0)                                                       as open_count,
    c.resolution_hours,                    -- ClosedDate - CreatedDate, Status = 'Closed' only
    null::number(24, 6)                                                        as first_response_hours, -- not measurable: first update has no time
    c.first_response_days,
    c.open_age_hours,
    -- the 48h / 24h care SLA does not apply to workshop service records (a repair takes weeks)
    iff(c.resolution_hours > 48 and not c.is_workshop_service, 1, 0)           as breached_sla_count,
    iff(c.resolution_hours <= 24 and not c.is_workshop_service, 1, 0)          as within_target_count,
    iff(c.open_age_hours > 48 and not c.is_workshop_service, 1, 0)             as open_overdue_count,
    c.age_days_reported,                   -- recalculated to as_of_ts
    c.pending_customer_days,               -- extract value capped at snapshot age
    c.age_days_reported_extract,           -- raw Age__c at extract time
    c.pending_customer_days_extract        -- raw Pending_Customer_days__c at extract time
from c;
