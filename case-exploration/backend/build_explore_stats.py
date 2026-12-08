"""Aggregate the CASE table into the JSON that feeds the Explore pages.

    python build_explore_stats.py [--universe ../../universe-generator/output] [--out ../frontend/src/data/explore-stats.json]

Interim: until the data is in Snowflake (gold views), the app reads this static extract.
Closed-Irrelevant (spam) cases are excluded from every measure.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

from silver import SLA_HOURS, derive

CHANNELS = ["Boutique Visit", "Email", "Web Form", "WeChat", "WhatsApp", "Other Messaging"]
METHOD_LABELS = {"Product_Reference__c": "Ref field", "Ref in message": "Ref in text", "Fuzzy ref (model code)": "Model code",
                 "Model name in message": "Model name", "Collection name only": "Collection only", "Unresolved": "Unresolved"}


def r(x, d=4):
    return None if x is None or pd.isna(x) else round(float(x), d)


def perf(g: pd.DataFrame) -> dict:
    closed = g[g.ttr_h.notna()]
    return {"cases": int(len(g)), "median_h": r(closed.ttr_h.median(), 1), "p90_h": r(closed.ttr_h.quantile(.9), 1),
            "breach": r(closed.breach.mean()), "within_24h": r((closed.ttr_h <= 24).mean()), "open_share": r(g.is_open.mean())}


def breakdown(df: pd.DataFrame, col: str, order=None, top=None) -> list[dict]:
    keys = order or df[col].value_counts().index.tolist()
    rows = [{"label": k, "share": r(len(g) / len(df)), **perf(g)} for k in keys if len(g := df[df[col] == k])]
    rows = sorted(rows, key=lambda x: -x["cases"]) if order is None else rows
    return rows[:top] if top else rows


def weekly(df: pd.DataFrame, col: str, keys: list[str]) -> list[dict]:
    wk = df.created.dt.to_period("W-SUN").dt.start_time
    ct = pd.crosstab(wk, df[col]).reindex(columns=keys, fill_value=0)
    ct = ct.iloc[:-1] if ct.sum(1).iloc[-1] < ct.sum(1).median() * .4 else ct
    return [{"week": w.date().isoformat(), **{k: int(v) for k, v in row.items()}} for w, row in ct.iterrows()]


def matrix(df: pd.DataFrame, rows: str, cols: str, row_keys: list[str], col_keys: list[str]) -> dict:
    ct = pd.crosstab(df[rows], df[cols], normalize="index").reindex(index=row_keys, columns=col_keys).fillna(0)
    return {"rows": row_keys, "cols": col_keys, "values": [[r(v, 3) for v in row] for row in ct.to_numpy()]}


def main():
    here = Path(__file__).parent
    ap = argparse.ArgumentParser()
    ap.add_argument("--universe", default=str(here / "../../universe-generator/output"))
    ap.add_argument("--out", default=str(here / "../frontend/src/data/explore-stats.json"))
    a = ap.parse_args()
    u = Path(a.universe)
    case = pd.read_parquet(u / "bronze/CASE.parquet")
    countries = pd.read_parquet(u / "reference/COUNTRY.parquet")
    boutiques = pd.read_parquet(u / "reference/BOUTIQUE.parquet")
    products = pd.read_parquet(u / "reference/PRODUCT_MASTER.parquet")

    full = derive(case, countries, boutiques, products)
    full["product_method"] = full.product_method.map(METHOD_LABELS)
    df = full[~full.is_irrelevant].copy()
    regions = [x for x in df.region.value_counts().index if x != "Unknown"] + ["Unknown"]
    top_collections = df.collection.value_counts().head(6).index.tolist()

    origin = full.groupby("origin").agg(cases=("case_number", "size"), channel=("channel", "first")).sort_values("cases", ascending=False)
    region_top_countries = {
        reg: [{"label": c, "cases": int(n)} for c, n in g.country.value_counts().head(4).items()] for reg, g in df.groupby("region") if reg != "Unknown"
    }
    wk_region = weekly(df, "region", regions)

    resolved = df[df.category != "Unresolved"]
    launch_refs = products[products.launch_date == "2026-04-15"].ref
    wk_launch = weekly(df.assign(launch=np.where(df.product_ref.isin(launch_refs), "new", "other")), "launch", ["new", "other"])

    names = countries.set_index("iso")["name"]

    def scope(g: pd.DataFrame) -> dict:
        return {"overall": perf(g), "channels": breakdown(g, "channel", CHANNELS), "channel_weekly": weekly(g, "channel", CHANNELS),
                "countries": [{**row, "name": names.get(row["label"], row["label"])} for row in breakdown(g[g.country.notna()], "country")],
                "market_group": breakdown(g, "market_group", ["Local team", "Geneva-served", "Unknown"]),
                "status": [{"label": k, "share": r(v)} for k, v in g.assign(st=np.where(g.is_open, "Open", "Closed")).st.value_counts(normalize=True).items()]}

    out = {
        "meta": {"source": "bronze CASE table + reference dimensions (no ground truth)", "excluded": "Closed-Irrelevant",
                 "cases_total": int(len(full)), "cases_analysed": int(len(df)), "sla_hours": SLA_HOURS,
                 "period": [df.created.min().date().isoformat(), df.created.max().date().isoformat()]},
        "overall": perf(df),
        "channels": {
            "breakdown": breakdown(df, "channel", CHANNELS),
            "weekly": weekly(df, "channel", CHANNELS),
            "origin_map": [{"origin": o, "channel": row.channel, "cases": int(row.cases)} for o, row in origin.iterrows()],
            "origin_distinct": int(full.origin.nunique()),
            "status_by_channel": matrix(df.assign(st=np.where(df.status.eq("Closed"), "Closed", np.where(df.status.eq("New"), "New (untouched)", "In progress / pending"))),
                                        "channel", "st", CHANNELS, ["Closed", "New (untouched)", "In progress / pending"]),
        },
        "scopes": {"All": scope(df), **{reg: scope(g) for reg, g in df.groupby("region")}},
        "country_stats": [{**row, "name": names.get(row["label"], row["label"]), "region": df[df.country == row["label"]].region.iat[0]}
                          for row in breakdown(df[df.country.notna()], "country")],
        "regions": {
            "breakdown": breakdown(df, "region", regions),
            "weekly": wk_region,
            "top_countries": region_top_countries,
            "countries": breakdown(df[df.country.notna()], "country", top=20),
            "market_group": breakdown(df, "market_group", ["Local team", "Geneva-served", "Unknown"]),
            "country_method": [{"label": k, "share": r(v)} for k, v in df.country_method.value_counts(normalize=True).items()],
            "channel_by_region": matrix(df, "region", "channel", regions, CHANNELS),
            "countries_resolved": int(df.country.nunique()),
        },
        "products": {
            "method": [{"label": k, "share": r(v), "cases": int(n)} for (k, v), n in zip(df.product_method.value_counts(normalize=True).items(), df.product_method.value_counts())],
            "method_by_channel": matrix(df, "channel", "product_method", CHANNELS, list(METHOD_LABELS.values())),
            "category": breakdown(df, "category", ["watch", "jewellery", "accessory", "Unresolved"]),
            "collection": breakdown(resolved, "collection"),
            "family": breakdown(resolved[resolved.family.notna()], "family", top=15),
            "refs": [{"ref": k, "family": products.set_index("ref").family.get(k), **perf(g)}
                     for k, g in sorted(resolved[resolved.product_method.isin(["Ref field", "Ref in text"])].groupby("product_ref"), key=lambda x: -len(x[1]))[:15]],
            "weekly_collection": weekly(resolved[resolved.collection.isin(top_collections)], "collection", top_collections),
            "collection_by_channel": matrix(resolved[resolved.collection.isin(top_collections)], "collection", "channel", top_collections, CHANNELS),
            "type_by_category": matrix(df, "category", "type", ["watch", "jewellery", "accessory", "Unresolved"], ["AS", "SP", "BA", "PI", "OT"]),
            "launch_weekly": wk_launch,
            "launch_family": products[products.launch_date == "2026-04-15"].family.iloc[0] if len(launch_refs) else None,
        },
    }
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(out, ensure_ascii=False, default=str))
    print(f"{len(df):,} cases analysed -> {a.out}")
    print("country methods", out["regions"]["country_method"])
    print("product methods", [(m["label"], m["share"]) for m in out["products"]["method"]])


if __name__ == "__main__":
    main()
