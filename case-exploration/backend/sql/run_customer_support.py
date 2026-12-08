"""Build the Product Information workbench objects in the customer account (support_model = "customer_pi").

    python3 sql/run_customer_support.py [target]      # default: chopard-cust

Runs sql/customer/01_map_country_currency.sql, 02_reference.sql, loads price_templates.json, then 03_support.sql.
Only the objects in ALLOWED may be created or replaced; anything else stops the run before it executes.
GLD_CASE_ACTION (reviewer decisions) is created if missing and never replaced.
"""
import json
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # backend/ for targets

import targets  # noqa: E402
from pipeline import statements  # noqa: E402

HERE = Path(__file__).parent / "customer"
FILES = ["01_map_country_currency.sql", "02_reference.sql", "03_support.sql"]
ALLOWED = ["{{gld}}MAP_COUNTRY_CURRENCY", "{{slv}}PRODUCT_SKU", "{{gld}}EMAIL_TEMPLATE", "{{gld}}AGENT_DRAFT",
           "{{gld}}CASE_ACTION", "{{gld}}V_PRODUCT_INFO_QUEUE", "{{gld}}DIM_AGENT", "{{gld}}V_AGENT_REVIEW"]
CREATE = re.compile(r"^\s*create\s+(?:or\s+replace\s+)?(?:table|view)\s+(?:if\s+not\s+exists\s+)?([\w.\"]+)", re.I)

CHECKS = {
    "AGENT_DRAFT one row per case": "select count(*) - count(distinct case_number) from {{gld}}AGENT_DRAFT",
    "only open cases are drafted": "select count(*) from {{gld}}AGENT_DRAFT where status not in ('New', 'In Progress', 'Pending - Customer', 'Pending - Internal')",
    "every open PI case is in AGENT_DRAFT": """select count(*) from {{src.pi_cases}} e where e."Status" in ('New', 'In Progress', 'Pending - Customer', 'Pending - Internal')
        and not exists (select 1 from {{gld}}AGENT_DRAFT d where d.case_number = e."CaseNumber")""",
    "answered drafts have product, price and body": "select count(*) from {{gld}}AGENT_DRAFT where pool = 'answered' and (price_id is null or draft_body is null or price <= 1)",
    "could-not-answer rows have a reason": "select count(*) from {{gld}}AGENT_DRAFT where pool = 'could_not_answer' and reason is null",
    "no unfilled template placeholder": "select count(*) from {{gld}}AGENT_DRAFT where draft_body like '%{{%'",
    "country mapping unique": "select count(*) - count(distinct country_iso2) from {{gld}}MAP_COUNTRY_CURRENCY",
    "mapped currency has a PRICE list": """select count(*) from (select distinct price_currency from {{gld}}MAP_COUNTRY_CURRENCY) m
        where not exists (select 1 from {{src.price}} p where p.CURRENCY_ISO_3 = m.price_currency and p.PRICE_TYPE = 'Retail Price')""",
    "one template per language": "select count(*) - count(distinct language) from {{gld}}EMAIL_TEMPLATE",
    "SKU ids unique": "select count(*) - count(distinct product_sku_id) from {{slv}}PRODUCT_SKU",
}


def main() -> int:
    t = targets.get(sys.argv[1] if len(sys.argv) > 1 else "chopard-cust")
    if t.support_model != "customer_pi":
        print(f"target '{t.name}' has support_model = {t.support_model!r}; this runner is for 'customer_pi'")
        return 2
    allowed = {t.render(n).upper() for n in ALLOWED}
    plan = [(f, statements(HERE / f, t)) for f in FILES]
    for f, stmts in plan:  # refuse before running anything
        for s in stmts:
            m = CREATE.match(s)
            if s.lower().lstrip().startswith(("create", "drop", "alter")) and (not m or m.group(1).upper() not in allowed):
                raise SystemExit(f"{f}: statement creates or changes an object outside the allow-list:\n{s[:200]}")
    print(f"building Product Information support in {t.name}: {t.connection.get('account')} / {t.database} as {t.role}")
    cur = t.connect().cursor()
    cur.execute(f"use database {t.database}")
    for f, stmts in plan:
        for s in stmts:
            t0 = time.time()
            cur.execute(s)
            m = CREATE.match(s)
            if m and s.lower().lstrip().startswith("create or replace table"):
                n = cur.execute(f"select count(*) from {m.group(1)}").fetchone()[0]
                print(f"  {m.group(1):<52} {n:>8,} rows {time.time() - t0:6.1f}s")
            elif m:
                print(f"  {m.group(1):<52} {'ok':>8} {time.time() - t0:10.1f}s")
        if f == "02_reference.sql":
            rows = json.loads((HERE / "price_templates.json").read_text())
            cur.executemany(t.render("insert into {{gld}}EMAIL_TEMPLATE values (%s, %s, %s, %s, %s, %s)"),
                            [(r["language"], r["template_id"], r["name"], r["body"], r["is_placeholder"], r["source"]) for r in rows])
            print(f"  {t.render('{{gld}}EMAIL_TEMPLATE'):<52} {len(rows):>8,} rows loaded (placeholders)")
    print()
    failed = 0
    for name, q in CHECKS.items():
        v = cur.execute(t.render(q)).fetchone()[0]
        failed += v != 0
        print(f"  {'PASS' if v == 0 else 'FAIL'}  {name}" + ("" if v == 0 else f"  ({v})"))
    print()
    for r in cur.execute(t.render("select pool, coalesce(reason_code, 'answered'), count(*) from {{gld}}AGENT_DRAFT group by 1, 2 order by 3 desc")).fetchall():
        print(f"  {r[0]:<18} {r[1]:<20} {r[2]:>5}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
