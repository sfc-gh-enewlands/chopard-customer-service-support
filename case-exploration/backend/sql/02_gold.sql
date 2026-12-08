-- =====================================================================================
-- Chopard Customer Care · Gold star schema (Snowflake SQL, CTAS)
--
-- Source: SLV.CASE (run 01_silver.sql first), BRZ."USER" (case owners),
--         REF.COUNTRY, REF.PRODUCT_MASTER (reference data). No parsing happens here.
--
-- Facts
--   GLD.FCT_CASE            grain: one row per case (accumulating snapshot:
--                           created -> first agent update -> closed)
--   GLD.FCT_BACKLOG_DAILY   grain: day x owner x geography x origin (periodic snapshot
--                           of open cases at end of day)
-- Dimensions (surrogate integer keys; -1 = Unknown member)
--   GLD.DIM_DATE            role-played as created / first response / closed / snapshot date
--   GLD.DIM_ORIGIN          raw Salesforce Origin -> clean channel, channel group, site locale
--   GLD.DIM_GEOGRAPHY       country -> region, market group (Geneva-served vs local team)
--   GLD.DIM_OWNER           case owner -> team, team kind
--   GLD.DIM_CASE_TYPE       Salesforce Type code -> label
--   GLD.DIM_STATUS          Status -> status group, open/closed, counts towards SLA
--   GLD.DIM_PRODUCT         product reference -> model, collection, category
--   GLD.DIM_CASE_PROFILE    junk dimension: how country and product were identified
--
-- Business rules are defined in SLV.CASE; gold adds the SLA thresholds (48h / 24h).
-- Build order: 01_silver.sql, then this file (dimensions, FCT_CASE, FCT_BACKLOG_DAILY).
-- Object names are placeholders resolved per target from backend/targets.toml ({{gld}}, {{slv}}, {{src.*}}).
-- =====================================================================================


-- -------------------------------------------------------------------------------------
-- DIM_DATE: calendar 2025-01-01 .. 2027-12-31
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}DIM_DATE as
with digits as (
    select n from (values (0), (1), (2), (3), (4), (5), (6), (7), (8), (9)) as d(n)
),
days as (
    select dateadd(day, a.n + 10 * b.n + 100 * c.n + 1000 * e.n, to_date('2025-01-01')) as date_day
    from digits a cross join digits b cross join digits c
    cross join (select n from digits where n < 2) e
)
select
    year(date_day) * 10000 + month(date_day) * 100 + day(date_day) as date_key,
    date_day,
    year(date_day)                                                  as year,
    quarter(date_day)                                               as quarter,
    month(date_day)                                                 as month,
    monthname(date_day)                                             as month_name,
    date_trunc('month', date_day)::date                             as month_start,
    weekiso(date_day)                                               as iso_week,
    date_trunc('week', date_day)::date                              as week_start,
    dayofweekiso(date_day)                                          as day_of_week,
    dayname(date_day)                                               as day_name,
    dayofweekiso(date_day) >= 6                                     as is_weekend
from days
where date_day <= to_date('2027-12-31');

-- -------------------------------------------------------------------------------------
-- DIM_ORIGIN: every raw Origin value with its clean channel (mapping defined in SLV.CASE).
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}DIM_ORIGIN as
select
    row_number() over (order by channel, origin) as origin_key,
    origin,
    channel,
    case
        when channel = 'Boutique Visit' then 'In person'
        when channel in ('Email', 'Web Form') then 'Written'
        when channel in ('WeChat', 'WhatsApp', 'Other Messaging') then 'Messaging'
        else 'Unknown'
    end as channel_group,
    site_locale
from (select distinct origin, channel, site_locale from {{slv}}CASE where origin is not null)
union all
select -1, 'Unknown', 'Unknown', 'Unknown', null;

-- -------------------------------------------------------------------------------------
-- DIM_GEOGRAPHY: country with region and market group. Geneva-served = markets without
-- a local client service team (subsidiary 01, outside Switzerland). Country names in English
-- and French (CLDR), for display; country_iso is the join key.
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}DIM_GEOGRAPHY as
select
    row_number() over (order by "region", "iso") as geography_key,
    "iso"          as country_iso,
    "name"         as country_name_en,
    "name_fr"      as country_name_fr,
    "region"       as region,
    "market_group" as market_group,
    "subsidiary"   as subsidiary_code,
    "currency"     as currency
from {{src.country}}
union all
select -1, '??', 'Unknown', 'Inconnu', 'Unknown', 'Unknown', null, null;

-- -------------------------------------------------------------------------------------
-- DIM_OWNER: case owners (Salesforce users). Team attributes come from the user / queue
-- set-up; owners missing from the user table are added with Unknown team.
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}DIM_OWNER as
with users as (
    select "Id" as owner_id, "Name" as owner_name, "team" as team, "team_kind" as team_kind_code,
           "subsidiary" as subsidiary_code, "IsActive" as is_active
    from {{src.user}}
),
orphans as (
    select distinct c.owner_id
    from {{slv}}CASE c
    where c.owner_id is not null and c.owner_id not in (select owner_id from users)
),
all_owners as (
    select * from users
    union all
    select owner_id, owner_id, 'Unknown', 'unknown', null, null from orphans
)
select
    row_number() over (order by team_kind_code, team, owner_name) as owner_key,
    owner_id,
    owner_name,
    team,
    case team_kind_code
        when 'geneva' then 'Geneva Client Care'
        when 'local' then 'Local client service'
        when 'boutique' then 'Boutique'
        else 'Unknown'
    end as team_kind,
    subsidiary_code,
    is_active
from all_owners
union all
select -1, null, 'Unknown', 'Unknown', 'Unknown', null, null;

-- -------------------------------------------------------------------------------------
-- DIM_CASE_TYPE: Salesforce Type codes, labelled from SLV.CASE_TYPE_MAP (confirmed meanings).
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}DIM_CASE_TYPE as
with codes as (
    select distinct type_code from {{slv}}CASE where type_code is not null
)
select
    row_number() over (order by c.type_code) as case_type_key,
    c.type_code,
    coalesce(m.type_label, 'Code ' || c.type_code || ' (meaning unconfirmed)') as type_label,
    m.type_code is not null as is_confirmed_code
from codes c
left join {{slv}}CASE_TYPE_MAP m on m.type_code = c.type_code
union all
select -1, null, 'Unknown', false;

-- -------------------------------------------------------------------------------------
-- DIM_STATUS: status -> group. Only 'Closed' counts towards time-to-resolution;
-- 'Closed-Irrelevant' (spam) is closed but excluded from SLA reporting (rules in SLV.CASE).
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}DIM_STATUS as
select
    row_number() over (order by status) as status_key,
    status,
    status_group,
    is_open,
    is_resolved as counts_for_resolution,
    is_genuine
from (select distinct status, status_group, is_open, is_resolved, is_genuine from {{slv}}CASE where status is not null)
union all
select -1, 'Unknown', 'Unknown', false, false, false;

-- -------------------------------------------------------------------------------------
-- DIM_PRODUCT: product master. Cases where no product could be identified use key -1.
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}DIM_PRODUCT as
select
    row_number() over (order by "collection", "family", "ref") as product_key,
    upper("ref")   as product_ref,
    "family"       as model,
    "collection"   as collection,
    "category"     as category,
    "material"     as material,
    "launch_date"  as launch_date,
    "discontinued" as is_discontinued
from {{src.product_master}}
union all
select -1, null, 'Unresolved', 'Unresolved', 'Unresolved', null, null, null;

-- -------------------------------------------------------------------------------------
-- DIM_CASE_PROFILE (junk): how the case's country and product were identified.
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}DIM_CASE_PROFILE as
select
    row_number() over (order by country_method, product_method) as case_profile_key,
    country_method,
    product_method,
    country_method = 'Case_Country__c' as country_from_field,
    product_method = 'Ref field' as product_from_field
from (select distinct country_method, product_method from {{slv}}CASE);

-- -------------------------------------------------------------------------------------
-- FCT_CASE: accumulating snapshot, one row per case. Surrogate keys, role-played date
-- keys (created / first response / closed), milestone timestamps and additive measures.
-- Ratios such as median time-to-resolution are computed at query time.
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}FCT_CASE as
select
    -- degenerate dimension and flag
    c.case_number,
    c.is_workshop_service,                 -- after-sales workshop repair record: no 48h care SLA
    -- dimension keys
    coalesce(o.origin_key, -1)                                                                as origin_key,
    coalesce(g.geography_key, -1)                                                             as geography_key,
    coalesce(w.owner_key, -1)                                                                 as owner_key,
    coalesce(t.case_type_key, -1)                                                             as case_type_key,
    coalesce(s.status_key, -1)                                                                as status_key,
    coalesce(d.product_key, -1)                                                               as product_key,
    cp.case_profile_key,
    year(c.created_ts) * 10000 + month(c.created_ts) * 100 + day(c.created_ts)                as created_date_key,
    year(c.first_update_ts) * 10000 + month(c.first_update_ts) * 100 + day(c.first_update_ts) as first_response_date_key,
    year(c.closed_ts) * 10000 + month(c.closed_ts) * 100 + day(c.closed_ts)                   as closed_date_key,
    -- milestones
    c.created_ts,
    c.first_update_ts,
    c.closed_ts,
    c.as_of_ts,
    hour(c.created_ts)                                                                        as created_hour_utc,
    -- additive measures
    1                                                                                         as case_count,
    iff(c.is_resolved, 1, 0)                                                                  as resolved_count,
    iff(c.is_open, 1, 0)                                                                      as open_count,
    c.resolution_hours,
    c.first_response_hours,
    c.open_age_hours,
    -- the 48h / 24h care SLA does not apply to workshop repair records (a repair takes weeks)
    iff(c.resolution_hours > 48 and not c.is_workshop_service, 1, 0)                          as breached_sla_count,
    iff(c.resolution_hours <= 24 and not c.is_workshop_service, 1, 0)                         as within_target_count,
    iff(c.open_age_hours > 48 and not c.is_workshop_service, 1, 0)                            as open_overdue_count,
    c.age_days_reported,
    c.pending_customer_days
from {{slv}}CASE c
left join {{gld}}DIM_ORIGIN o on o.origin = c.origin
left join {{gld}}DIM_GEOGRAPHY g on g.country_iso = c.country_iso
left join {{gld}}DIM_OWNER w on w.owner_id = c.owner_id
left join {{gld}}DIM_CASE_TYPE t on t.type_code = c.type_code
left join {{gld}}DIM_STATUS s on s.status = c.status
left join {{gld}}DIM_PRODUCT d on d.product_ref = c.product_ref
left join {{gld}}DIM_CASE_PROFILE cp on cp.country_method = c.country_method and cp.product_method = c.product_method;

-- -------------------------------------------------------------------------------------
-- FCT_BACKLOG_DAILY: open genuine cases at the end of each day, and how many are past
-- the 24h target and the 48h SLA. Periodic snapshot from the first case to as_of.
-- -------------------------------------------------------------------------------------
create or replace table {{gld}}FCT_BACKLOG_DAILY as
with bounds as (
    select min(created_ts)::date as first_day, max(as_of_ts)::date as last_day from {{gld}}FCT_CASE
),
days as (
    select dd.date_key, dd.date_day, dateadd(day, 1, dd.date_day) as day_end
    from {{gld}}DIM_DATE dd cross join bounds bo
    where dd.date_day between bo.first_day and bo.last_day
)
select
    dy.date_key,
    f.owner_key,
    f.geography_key,
    f.origin_key,
    count(*)                                                                    as open_cases,
    -- workshop repair records are open backlog but have no care SLA
    count_if(datediff('second', f.created_ts, dy.day_end) > 24 * 3600 and not f.is_workshop_service) as open_over_target,
    count_if(datediff('second', f.created_ts, dy.day_end) > 48 * 3600 and not f.is_workshop_service) as open_overdue,
    sum(datediff('second', f.created_ts, dy.day_end) / 3600.0)                  as open_age_hours_total
from days dy
join {{gld}}FCT_CASE f
    on f.created_ts < dy.day_end
   and (f.closed_ts is null or f.closed_ts >= dy.day_end)
join {{gld}}DIM_STATUS s on s.status_key = f.status_key
where s.is_genuine
group by dy.date_key, f.owner_key, f.geography_key, f.origin_key;
