"""Generate the synthetic Chopard customer care universe.

    python generate.py                      # full scale (50,965 cases), profile gaps
    python generate.py --scale 0.1          # dev run
    python generate.py --gaps clean         # fully populated fields
    python generate.py --stats-out ../case-exploration/frontend/src/data/universe-stats.json
"""
import argparse
import json
import time
from pathlib import Path

import numpy as np
import pandas as pd

from universe import cases as K
from universe import config as C
from universe import conversations as V
from universe import export as X
from universe import pricing as P
from universe import reference as R
from universe import stats as S
from universe.salesforce import PREFIX, IdFactory


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scale", type=float, default=1.0)
    ap.add_argument("--gaps", choices=["profile", "clean"], default="profile")
    ap.add_argument("--seed", type=int, default=C.SEED)
    ap.add_argument("--out", default="output")
    ap.add_argument("--stats-out", default=None)
    a = ap.parse_args()
    t0 = time.time()
    rng = np.random.default_rng(a.seed)
    ids = {k: IdFactory(v, rng) for k, v in PREFIX.items()}

    print("reference data ...")
    ref = {"countries": R.countries(), "subsidiaries": R.subsidiaries()}
    ref["boutiques"] = R.boutiques(ref["countries"], ids["account"])
    ref["owners"] = R.owners(ref["countries"], ref["boutiques"], ids["user"], rng)
    ref["products"] = R.products(rng)
    ref["price_list"] = R.price_list(ref["products"])
    ref["stock"] = R.stock(ref["boutiques"], ref["products"], rng)
    ref["assets"] = R.assets(ref["products"], rng)
    ref["contacts"] = R.contacts(ref["countries"], int(C.N_CASES * a.scale * 0.62), rng, ids["contact"], ids["account"])
    ref["belongings"] = R.belongings(ref["contacts"], ref["products"], rng)
    spam_senders = R.contacts(ref["countries"][ref["countries"].iso.isin(["RU", "DE", "US", "CN", "GB"])].assign(weight=lambda d: d.weight / d.weight.sum()),
                              max(50, int(C.N_CASES * a.scale * 0.05)), rng, ids["contact"], ids["account"]).assign(spam_sender=True)
    ref["contacts"] = pd.concat([ref["contacts"].assign(spam_sender=False), spam_senders], ignore_index=True)

    print("cases ...")
    df = K.build_cases(a.scale, rng, ref)
    X.link_belongings(df, ref["belongings"], rng, ref["products"])

    print("conversations ...")
    tmpl = V.templates(rng)
    rnd = V.Renderer(rng, ref, tmpl)
    df = rnd.render(df)
    df = K.recode_spam_type(df)
    df = K.make_workshop_service(df, ref["products"])
    # workshop repair records are staff intake, not customer contacts: no message thread
    ws = set(df.case_id[df.is_workshop_service])
    rnd.emails, rnd.msgs, rnd.comments = ([r for r in t if r["ParentId"] not in ws] for t in (rnd.emails, rnd.msgs, rnd.comments))
    rnd.history = [r for r in rnd.history if r["CaseId"] not in ws]

    print("export ...")
    case, gt = X.export(df, rng, ref, a.gaps)
    num = dict(zip(df.case_id, case.CaseNumber))
    tables = {"emails": pd.DataFrame(rnd.emails), "messaging": pd.DataFrame(rnd.msgs), "comments": pd.DataFrame(rnd.comments), "history": pd.DataFrame(rnd.history)}
    for k, t in tables.items():
        key = "CaseId" if k == "history" else "ParentId"
        t["CaseNumber"] = t[key].map(num)

    out = Path(a.out)
    (out / "bronze").mkdir(parents=True, exist_ok=True)
    (out / "reference").mkdir(exist_ok=True)
    (out / "ground_truth").mkdir(exist_ok=True)
    case.to_csv(out / "bronze" / "CASE.csv.gz", index=False)
    case.to_parquet(out / "bronze" / "CASE.parquet", index=False)
    bronze = {"EMAIL_MESSAGE": tables["emails"], "MESSAGING_ENTRY": tables["messaging"], "CASE_COMMENT": tables["comments"], "CASE_HISTORY": tables["history"],
              "EMAIL_TEMPLATE": tmpl, "USER": ref["owners"][["Id", "label", "team", "team_kind", "subsidiary", "utc_offset", "IsActive"]].rename(columns={"label": "Name"}),
              "ACCOUNT": pd.concat([ref["contacts"][["AccountId", "Name", "country"]].assign(Type="Person Account"),
                                    ref["boutiques"][["AccountId", "Name", "country"]].assign(Type="Boutique")]),
              "CONTACT": ref["contacts"][["ContactId", "AccountId", "Name", "first_name", "last_name", "country", "language", "Email"]]}
    bronze.update(P.build(ref["products"], ref["price_list"], a.seed))  # PRODUCT_SKU, PRICE, PRICE_HISTORY
    for k, t in bronze.items():
        t.to_parquet(out / "bronze" / f"{k}.parquet", index=False)
    refs = {"PRODUCT_MASTER": ref["products"], "PRICE_LIST": ref["price_list"], "STOCK_BY_BOUTIQUE": ref["stock"], "ASSET_LIBRARY": ref["assets"],
            "BELONGINGS": ref["belongings"], "BOUTIQUE": ref["boutiques"], "SUBSIDIARY": ref["subsidiaries"],
            "COUNTRY": ref["countries"].assign(languages=lambda d: d.languages.map(json.dumps), boutique_cities=lambda d: d.boutique_cities.map(";".join))}
    for k, t in refs.items():
        t.to_parquet(out / "reference" / f"{k}.parquet", index=False)
    gt.to_parquet(out / "ground_truth" / "CASE_GROUND_TRUTH.parquet", index=False)
    ref["owners"].to_parquet(out / "ground_truth" / "OWNER_PROFILE.parquet", index=False)

    print("stats + validation ...")
    sizes = {**{f"bronze.{k}": len(v) for k, v in bronze.items()}, "bronze.CASE": len(case),
             **{f"reference.{k}": len(v) for k, v in refs.items()}, "ground_truth.CASE_GROUND_TRUTH": len(gt)}
    stats = S.compute(case, gt, df, ref, tables, sizes, dict(scale=a.scale, gaps=a.gaps, seed=a.seed))
    (out / "universe-stats.json").write_text(json.dumps(stats, ensure_ascii=False, indent=1, default=str))
    if a.stats_out:
        Path(a.stats_out).parent.mkdir(parents=True, exist_ok=True)
        Path(a.stats_out).write_text(json.dumps(stats, ensure_ascii=False, default=str))
    failed = [v for v in stats["validation"] if not v["pass"]]
    print(f"done in {time.time() - t0:.0f}s: {len(case):,} cases, {sum(sizes.values()):,} rows; validation {len(stats['validation']) - len(failed)}/{len(stats['validation'])} pass")
    for v in failed:
        print("  FAIL", v["check"], v["expected"], v["actual"])


if __name__ == "__main__":
    main()
