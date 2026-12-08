"""Export time-to-resolution and SLA aggregates from the gold star schema to frontend JSON.

    python export_gold.py [target]      (default: the active target, see targets.toml)

Reads GLD.FCT_CASE, GLD.FCT_BACKLOG_DAILY and their dimensions (built by sql/01_silver.sql and
sql/02_gold.sql) and writes frontend/src/data/gold-ttr.json for the Overview, Time to Resolution
and SLA Breaches pages. Ratios (median, P90, breach rate) are computed here from the additive
fact measures, never stored.
"""
import datetime as dt
import decimal
import json
import sys
from pathlib import Path

import snowflake.connector

import targets

HERE = Path(__file__).parent
OUT = HERE / "../frontend/src/data/gold-ttr.json"
SLA_HOURS, TARGET_HOURS = 48, 24

# Genuine cases (spam excluded) joined to every dimension the pages slice by.
BASE = """
with f as (
    select
        f.*,
        dc.week_start   as created_week,
        dc.day_name     as created_dow,
        dc.day_of_week  as created_dow_n,
        dx.week_start   as closed_week,
        o.channel,
        g.region,
        g.market_group,
        g.country_name_en as country_name,
        w.team,
        w.team_kind,
        t.type_label,
        t.type_code,
        p.category,
        date_trunc('week', f.as_of_ts)::date as current_week
    from {{gld}}FCT_CASE f
    join {{gld}}DIM_STATUS s     on s.status_key = f.status_key and s.is_genuine
    join {{gld}}DIM_DATE dc      on dc.date_key = f.created_date_key
    left join {{gld}}DIM_DATE dx on dx.date_key = f.closed_date_key
    join {{gld}}DIM_ORIGIN o     on o.origin_key = f.origin_key
    join {{gld}}DIM_GEOGRAPHY g  on g.geography_key = f.geography_key
    join {{gld}}DIM_OWNER w      on w.owner_key = f.owner_key
    join {{gld}}DIM_CASE_TYPE t  on t.case_type_key = f.case_type_key
    join {{gld}}DIM_PRODUCT p    on p.product_key = f.product_key
)
"""

# Fact-only targets: just {{gld}}FCT_CASE with a text status; weeks derived from the timestamps.
BASE_FACT = """
with f as (
    select
        f.*,
        date_trunc('week', f.created_ts)::date as created_week,
        date_trunc('week', f.closed_ts)::date  as closed_week,
        date_trunc('week', f.as_of_ts)::date   as current_week
    from {{gld}}FCT_CASE f
    where f.status is not null and f.status <> 'Closed-Irrelevant'
)
"""

PERF = """
    sum(case_count)                                                     as cases,
    sum(resolved_count)                                                 as resolved,
    sum(open_count)                                                     as open,
    round(median(resolution_hours), 1)                                  as median_h,
    round(percentile_cont(0.9) within group (order by resolution_hours), 1) as p90_h,
    round(median(first_response_hours), 1)                              as first_response_h,
    sum(breached_sla_count)                                             as breached,
    -- SLA shares are over cases with a care SLA: workshop repair records (no SLA) are left out of the denominator
    round(div0null(sum(breached_sla_count), sum(iff(is_workshop_service, 0, resolved_count))), 4)  as breach,
    round(div0null(sum(within_target_count), sum(iff(is_workshop_service, 0, resolved_count))), 4) as within_24h,
    round(div0null(sum(open_count), sum(case_count)), 4)                as open_share,
    sum(open_overdue_count)                                             as open_overdue,
    sum(iff(is_workshop_service, open_count, 0))                        as open_no_sla
"""

# The same bases without after-sales workshop repair records (AS-SR), for the Overview's SR switch.
BASE_NO_SR = BASE.replace("on p.product_key = f.product_key\n)", "on p.product_key = f.product_key\n    where not f.is_workshop_service\n)", 1)
BASE_FACT_NO_SR = BASE_FACT.replace("<> 'Closed-Irrelevant'\n)", "<> 'Closed-Irrelevant' and not f.is_workshop_service\n)", 1)
assert BASE_NO_SR != BASE and BASE_FACT_NO_SR != BASE_FACT

# After Sales Services (workshop repair records) vs After Sales Enquiries vs every other case: closed in the
# last 30 days (median, within 48h for cases with an SLA) and open at the extract date.
SPLIT = """
, k as (select f.*, case when is_workshop_service then 'services' when type_code = 'AS' then 'enquiries' else 'other' end as kind,
               resolved_count = 1 and closed_ts > dateadd(day, -30, as_of_ts) and closed_ts <= as_of_ts as in_30d from f)
select
    kind as label,
    count_if(in_30d)                                                                         as resolved_30d,
    round(median(iff(in_30d, resolution_hours, null)), 1)                                    as median_h_30d,
    round(count_if(in_30d and not is_workshop_service and resolution_hours <= 48)
          / nullif(count_if(in_30d and not is_workshop_service), 0), 4)                      as within_48h_30d,
    sum(open_count)                                                                          as open,
    sum(open_overdue_count)                                                                  as open_overdue,
    boolor_agg(is_workshop_service)                                                         as no_sla
from k
group by 1
"""

# Resolved-case windows: cases closed in the 30 days up to the latest event in the extract
# (as_of_ts), compared with the 30 days before that. from_day / to_day are the window bounds.
WINDOWS = BASE + f"""
select
    iff(closed_ts > dateadd(day, -30, as_of_ts), 'last_30d', 'prior_30d') as label,
    min(iff(closed_ts > dateadd(day, -30, as_of_ts), dateadd(day, -30, as_of_ts), dateadd(day, -60, as_of_ts)))::date as from_day,
    max(iff(closed_ts > dateadd(day, -30, as_of_ts), as_of_ts, dateadd(day, -30, as_of_ts)))::date as to_day,
    {PERF}
from f
where closed_ts > dateadd(day, -60, as_of_ts) and closed_ts <= as_of_ts
group by 1
"""

OVERALL = BASE + f"select 'All' as label, min(created_week) as from_week, max(as_of_ts) as as_of, max(closed_ts) as last_closed, {PERF} from f"

# Weekly trend: resolution measures by closure week, intake by creation week.
WEEKLY = BASE + f"""
, closed as (
    select closed_week as week, {PERF} from f where closed_week is not null group by 1
),
created as (
    select created_week as week, sum(case_count) as created from f group by 1
)
select c.*, coalesce(n.created, 0) as created
from closed c
left join created n on n.week = c.week
where c.week < (select max(current_week) from f)  -- complete weeks only, so the trend is stable day to day
order by c.week
"""


def segment(dim: str) -> str:
    return BASE + f"select {dim} as label, {PERF} from f group by 1 order by cases desc"


DIST = BASE + """
select
    case
        when resolution_hours < 4 then '< 4h'
        when resolution_hours < 8 then '4–8h'
        when resolution_hours < 24 then '8–24h'
        when resolution_hours < 48 then '24–48h'
        when resolution_hours < 72 then '48–72h'
        when resolution_hours < 120 then '3–5 days'
        when resolution_hours < 240 then '5–10 days'
        else '> 10 days'
    end as bucket,
    min(resolution_hours) as lo,
    team_kind,
    sum(resolved_count) as cases
from f
where resolved_count = 1
group by 1, 3
order by lo
"""

OPEN_AGE = BASE + """
select
    case
        when open_age_hours < 24 then '< 24h'
        when open_age_hours < 48 then '24–48h'
        when open_age_hours < 120 then '2–5 days'
        when open_age_hours < 240 then '5–10 days'
        when open_age_hours < 720 then '10–30 days'
        else '> 30 days'
    end as bucket,
    min(open_age_hours) as lo,
    team_kind,
    sum(open_count) as cases
from f
where open_count = 1
group by 1, 3
order by lo
"""

BACKLOG = """
select
    d.date_day                    as day,
    sum(b.open_cases)             as open_cases,
    sum(b.open_over_target)       as open_over_target,
    sum(b.open_overdue)           as open_overdue
from {{gld}}FCT_BACKLOG_DAILY b
join {{gld}}DIM_DATE d on d.date_key = b.date_key
group by 1
order by 1
"""

# Breach rate by channel x region (row-normalised heat), resolved cases.
CHANNEL_REGION = BASE + """
select channel, region, round(div0null(sum(breached_sla_count), sum(resolved_count)), 4) as breach, sum(resolved_count) as resolved
from f
where region <> 'Unknown' and channel not in ('Unknown', 'Unmapped')
group by 1, 2
"""

DOW_TEAM = BASE + """
select created_dow as dow, created_dow_n as n, team_kind, round(div0null(sum(breached_sla_count), sum(resolved_count)), 4) as breach
from f
where team_kind <> 'Unknown'
group by 1, 2, 3
order by 2
"""

TEAMS = BASE + f"select team as label, team_kind, {PERF} from f where team_kind <> 'Boutique' group by 1, 2 having sum(resolved_count) >= 100 order by breached desc limit 15"

COUNTRIES = BASE + f"select country_name as label, region, {PERF} from f where country_name <> 'Unknown' group by 1, 2 having sum(resolved_count) >= 150 order by breached desc limit 15"


def clean(v):
    if isinstance(v, decimal.Decimal):
        return float(v) if v % 1 else int(v)
    if isinstance(v, (dt.date, dt.datetime)):
        return v.isoformat()[:10] if isinstance(v, dt.date) and not isinstance(v, dt.datetime) else v.isoformat(timespec="minutes")
    return v


def export(target: "targets.Target") -> dict:
    """Query the target's gold layer and write the app JSON. Returns the meta block."""
    cur = target.connect().cursor(snowflake.connector.DictCursor)

    def q(sql: str) -> list[dict]:
        return [{k.lower(): clean(v) for k, v in r.items()} for r in cur.execute(target.render(sql)).fetchall()]

    def pivot(rows, row_key, col_key, val_key, rows_order=None, cols_order=None):
        # Cells without enough resolved cases are null (rendered blank), not 0%.
        rs = rows_order or list(dict.fromkeys(r[row_key] for r in rows))
        cs = cols_order or list(dict.fromkeys(r[col_key] for r in rows))
        m = {(r[row_key], r[col_key]): r[val_key] for r in rows if r.get("resolved", 30) >= 30}
        return {"rows": rs, "cols": cs, "values": [[m.get((a, b)) for b in cs] for a in rs]}

    def meta(overall: dict) -> dict:
        return {
            "target": target.name,
            "target_label": target.label,
            "account": target.connection.get("account"),
            "gold_model": target.gold_model,
            "source": f"{target.database}.{target.layers['gld']}FCT_CASE" + (", FCT_BACKLOG_DAILY + dimensions" if target.gold_model == "star" else " (fact only)"),
            "sla_hours": SLA_HOURS,
            "target_hours": TARGET_HOURS,
            "as_of": overall.pop("as_of"),
            "from_week": overall.pop("from_week"),
            "last_closed": overall.pop("last_closed"),
            "exported_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"),
        }

    def without_sr(rebase) -> dict:
        """Overview headline figures with the workshop repair records left out."""
        w = {r["label"]: r for r in q(rebase(WINDOWS))}
        return {"overall": q(rebase(OVERALL))[0], "last_30d": w.get("last_30d"), "prior_30d": w.get("prior_30d"), "weekly": q(rebase(WEEKLY))[3:]}

    if target.gold_model == "fact_only":
        # Only what the Overview KPI needs; dimension breakdowns stay empty.
        base = lambda sql: sql.replace(BASE, BASE_FACT, 1)  # noqa: E731
        overall = q(base(OVERALL))[0]
        windows = {r["label"]: r for r in q(base(WINDOWS))}
        empty = {"rows": [], "cols": [], "values": []}
        data = {
            "meta": meta(overall), "overall": overall,
            "last_30d": windows.get("last_30d"), "prior_30d": windows.get("prior_30d"),
            "weekly": q(base(WEEKLY))[3:],
            "distribution": [], "open_age": [], "backlog": [],
            "segments": {k: [] for k in ["team_kind", "channel", "region", "market_group", "case_type", "category"]},
            "teams": [], "countries": [], "breach_channel_region": empty, "breach_dow_team": empty,
            "after_sales_split": q(base(BASE) + SPLIT),
            "without_sr": without_sr(lambda sql: base(sql).replace(BASE_FACT, BASE_FACT_NO_SR, 1)),
        }
        OUT.write_text(json.dumps(data, indent=1, ensure_ascii=False))
        return data["meta"]

    overall = q(OVERALL)[0]
    windows = {r["label"]: r for r in q(WINDOWS)}
    weekly = q(WEEKLY)[3:]  # first weeks only hold fast closures of the opening days; drop them
    dist = q(DIST)
    open_age = q(OPEN_AGE)
    teams_kinds = ["Geneva Client Care", "Local client service", "Boutique"]

    def buckets(rows):
        order = list(dict.fromkeys(r["bucket"] for r in rows))
        out = []
        for b in order:
            row = {"bucket": b}
            for k in teams_kinds:
                row[k] = sum(r["cases"] for r in rows if r["bucket"] == b and r["team_kind"] == k)
            row["total"] = sum(r["cases"] for r in rows if r["bucket"] == b)
            out.append(row)
        return out

    channel_region = q(CHANNEL_REGION)
    regions = [r["label"] for r in q(segment("region")) if r["label"] != "Unknown"]
    channels = ["Boutique Visit", "Email", "Web Form", "WeChat", "WhatsApp", "Other Messaging"]

    data = {
        "meta": meta(overall),
        "overall": overall,
        "last_30d": windows.get("last_30d"),
        "prior_30d": windows.get("prior_30d"),
        "weekly": weekly,
        "distribution": buckets(dist),
        "open_age": buckets(open_age),
        "backlog": q(BACKLOG),
        "segments": {
            "team_kind": [r for r in q(segment("team_kind")) if r["label"] != "Unknown"],
            "channel": q(segment("channel")),
            "region": q(segment("region")),
            "market_group": q(segment("market_group")),
            "case_type": [r for r in q(segment("type_label")) if r["cases"] >= 100],
            "category": q(segment("category")),
        },
        "teams": q(TEAMS),
        "countries": q(COUNTRIES),
        "breach_channel_region": pivot(channel_region, "channel", "region", "breach", channels, regions),
        "breach_dow_team": pivot(q(DOW_TEAM), "team_kind", "dow", "breach", teams_kinds),
        "after_sales_split": q(BASE + SPLIT),
        "without_sr": without_sr(lambda sql: sql.replace(BASE, BASE_NO_SR, 1)),
    }
    OUT.write_text(json.dumps(data, indent=1, ensure_ascii=False))
    return data["meta"]


def main() -> None:
    t = targets.get(sys.argv[1] if len(sys.argv) > 1 else None)
    meta = export(t)
    print(f"wrote {OUT.resolve()}  ({OUT.stat().st_size / 1024:.0f} KB) from {t.name}")
    print(json.dumps(meta, indent=1))


if __name__ == "__main__":
    main()
