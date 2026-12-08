"""Build silver + gold (and the Case Support model) in a Snowflake target from the CTAS files, then run
the integrity checks.

    python sql/run_snowflake.py [target] [--translate]

target defaults to the active target (backend/targets.toml). --translate first runs 00_translations.sql,
which calls AI_TRANSLATE for customer texts not yet in the translation store (billable; incremental).
"""
import sys
import time
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
import targets  # noqa: E402
from pipeline import CHECKS, FILES, statements  # noqa: E402

# Case Support model: star targets only.
SUPPORT = "03_support.sql"
TRANSLATION_STORE = """create table if not exists {{slv}}TEXT_TRANSLATION (text_hash varchar not null, source_text varchar, text_en varchar,
    text_fr varchar, text_truncated boolean, translated_at timestamp_ntz, method varchar)"""
SUPPORT_CHECKS = {
    "AGENT_DRAFT one row per case": "select count(*) - count(distinct case_number) from {{gld}}AGENT_DRAFT",
    "answered drafts have product, price and body": "select count(*) from {{gld}}AGENT_DRAFT where pool = 'answered' and (price_id is null or draft_body is null or price <= 0)",
    "could-not-answer rows have a reason": "select count(*) from {{gld}}AGENT_DRAFT where pool = 'could_not_answer' and reason is null",
    "every topic is a known tag": "select count(*) from {{gld}}AGENT_DRAFT where topic not in ('price', 'availability', 'specifications', 'photos', 'customization', 'other')",
    "every draft agent is registered": "select count(*) from {{gld}}AGENT_DRAFT d where d.agent_id is not null and d.agent_id not in (select agent_id from {{gld}}DIM_AGENT)",
    "every answered price draft names its agent": "select count(*) from {{gld}}AGENT_DRAFT where pool = 'answered' and agent_id is null",
    "PI classifications only for in-scope cases": "select count(*) from {{slv}}CASE_PI_CLASSIFICATION k join {{slv}}CASE s using (case_number) where not s.is_genuine or (s.type_code is distinct from 'PI' and s.pi_source = 'Salesforce Type PI')",
    "every case has a workbench category": "select count(*) from {{slv}}CASE where workbench_category is null",
    "workbench open = fact open": "select (select count(*) from {{gld}}V_WORKBENCH_OPEN) - (select sum(open_count) from {{gld}}FCT_CASE)",
    "agent review: one row per draft": "select count(*) - count(distinct case_number || agent_id) from {{gld}}V_AGENT_REVIEW",
}


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    t = targets.get(args[0] if args else None)
    if not t.allow_build:
        print(f"target '{t.name}' has allow_build = false in targets.toml; not building")
        return 2
    print(f"building in {t.name}: {t.connection.get('account')} / {t.database} as {t.role or 'default role'}")
    cur = t.connect().cursor()
    for sch in t.create_schemas:
        cur.execute(f"create schema if not exists {sch}")
    # 00_translations.sql (AI_TRANSLATE, incremental) only with --translate; silver reads its table either way.
    cur.execute(t.render(TRANSLATION_STORE))
    for f in [*(["00_translations.sql"] if "--translate" in sys.argv else []), *FILES, SUPPORT]:
        for stmt in statements(HERE / f, t):
            t0 = time.time()
            cur.execute(stmt)
            if stmt.lower().startswith("create or replace table"):
                name = stmt.split()[4]
                n = cur.execute(f"select count(*) from {name}").fetchone()[0]
            elif stmt.lower().startswith(("insert into", "merge into")):
                name, n = f"{stmt.split()[2]} (new/changed)", cur.rowcount
            else:
                continue
            print(f"  {name:<32} {n:>10,} rows  {time.time() - t0:5.1f}s")
    print()
    failed = 0
    for name, q in {**CHECKS, **SUPPORT_CHECKS}.items():
        v = cur.execute(t.render(q)).fetchone()[0]
        failed += v != 0
        print(f"  {'PASS' if v == 0 else 'FAIL'}  {name}" + ("" if v == 0 else f"  ({v})"))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
