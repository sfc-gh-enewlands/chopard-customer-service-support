"""Shared pieces of the Snowflake build: build order, integrity checks and the statement splitter.

SQL files are run statement by statement: comment lines are dropped, placeholders ({{slv}}, {{gld}},
{{src.*}}) are resolved for the target, and the text is split on semicolons (so string literals in
the SQL must not contain a semicolon).
"""
from pathlib import Path

from targets import Target

FILES = ["01_silver.sql", "02_gold.sql"]

# Star-schema integrity: every check returns 0 when it holds.
CHECKS = {
    # primary keys unique
    "FCT_CASE.case_number unique": "select count(*) - count(distinct case_number) from {{gld}}FCT_CASE",
    **{f"{t} key unique": f"select count(*) - count(distinct {k}) from {{{{gld}}}}{t}" for t, k in [
        ("DIM_ORIGIN", "origin_key"), ("DIM_GEOGRAPHY", "geography_key"), ("DIM_OWNER", "owner_key"),
        ("DIM_CASE_TYPE", "case_type_key"), ("DIM_STATUS", "status_key"), ("DIM_PRODUCT", "product_key"),
        ("DIM_CASE_PROFILE", "case_profile_key"), ("DIM_DATE", "date_key")]},
    # every fact foreign key resolves
    **{f"FCT_CASE.{k} -> {t}": f"select count(*) from {{{{gld}}}}FCT_CASE f left join {{{{gld}}}}{t} d on d.{dk} = f.{k} where d.{dk} is null"
       for k, t, dk in [("origin_key", "DIM_ORIGIN", "origin_key"), ("geography_key", "DIM_GEOGRAPHY", "geography_key"),
                        ("owner_key", "DIM_OWNER", "owner_key"), ("case_type_key", "DIM_CASE_TYPE", "case_type_key"),
                        ("status_key", "DIM_STATUS", "status_key"), ("product_key", "DIM_PRODUCT", "product_key"),
                        ("case_profile_key", "DIM_CASE_PROFILE", "case_profile_key"), ("created_date_key", "DIM_DATE", "date_key")]},
    "FCT_CASE.closed_date_key -> DIM_DATE": "select count(*) from {{gld}}FCT_CASE f left join {{gld}}DIM_DATE d on d.date_key = f.closed_date_key where f.closed_date_key is not null and d.date_key is null",
    "FCT_BACKLOG_DAILY.date_key -> DIM_DATE": "select count(*) from {{gld}}FCT_BACKLOG_DAILY f left join {{gld}}DIM_DATE d on d.date_key = f.date_key where d.date_key is null",
    # reconciliation and business rules
    "FCT_CASE rows = bronze case numbers": "select abs((select count(*) from {{gld}}FCT_CASE) - (select count(distinct \"CaseNumber\") from {{src.case}}))",
    "closed >= created": "select count(*) from {{gld}}FCT_CASE where closed_ts < created_ts",
    "resolution only for Closed": "select count(*) from {{gld}}FCT_CASE f join {{gld}}DIM_STATUS s using (status_key) where (f.resolution_hours is not null) <> s.counts_for_resolution",
    "open iff no ClosedDate (genuine)": "select count(*) from {{gld}}FCT_CASE f join {{gld}}DIM_STATUS s using (status_key) where s.is_genuine and (f.closed_ts is null) <> s.is_open",
    "breach implies resolved": "select count(*) from {{gld}}FCT_CASE where breached_sla_count = 1 and resolved_count = 0",
    # after-sales workshop repair records: AS only, their own category, never in the care SLA counts
    "workshop records are AS": "select count(*) from {{slv}}CASE where is_workshop_service and type_code <> 'AS'",
    "workshop records are after_sales_workshop": "select count(*) from {{slv}}CASE where is_workshop_service <> (workbench_category = 'after_sales_workshop')",
    "workshop records have no SLA counts": "select count(*) from {{gld}}FCT_CASE where is_workshop_service and breached_sla_count + within_target_count + open_overdue_count > 0",
    "backlog last day = open cases": "select abs((select sum(open_cases) from {{gld}}FCT_BACKLOG_DAILY where date_key = (select max(date_key) from {{gld}}FCT_BACKLOG_DAILY)) - (select sum(open_count) from {{gld}}FCT_CASE))",
    "unknown members present": "select 6 - (select count(*) from (select origin_key k from {{gld}}DIM_ORIGIN union all select geography_key from {{gld}}DIM_GEOGRAPHY union all select owner_key from {{gld}}DIM_OWNER union all select case_type_key from {{gld}}DIM_CASE_TYPE union all select status_key from {{gld}}DIM_STATUS union all select product_key from {{gld}}DIM_PRODUCT) where k = -1)",
}


def statements(path: Path, target: Target) -> list[str]:
    sql = "\n".join(l for l in path.read_text().splitlines() if not l.strip().startswith("--"))
    sql = target.render(sql)
    return [s.strip() for s in sql.split(";") if s.strip()]
