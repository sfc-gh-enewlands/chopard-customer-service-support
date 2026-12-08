"""Product SKU master and price tables shaped like Chopard's ERP extracts (PRODUCT_SKU, PRICE, PRICE_HISTORY).

Derived from PRODUCT_MASTER and PRICE_LIST so the prices agents quote in the synthetic conversations are the
prices found here. Volumes are scaled down from the real extracts (370k SKUs, 5.9M prices, 35M history rows);
the shape and the quirks follow the real profiles:

PRODUCT_SKU      a few duplicated SKU ids; letter-prefixed component ids (C381086-935, M4050F120-0B0);
                 exclusivity mostly null; 9 lifecycle states (5.5% null); first-production date 62% null with
                 a few in the future; HJ_TYPE (high jewellery flag) 59% null; a handful of catalogue references
                 that customers ask about are missing.
PRICE            one row per SKU x price list x price type (Retail / Wholesale); price lists include
                 currency codes and market lists (USD-C, CHF-SG, EUR-DE); -1 and 0 are placeholders; some rows
                 point at SKUs not in PRODUCT_SKU; tiny lists (BHD, AZN) are nearly empty.
PRICE_HISTORY    every PRICE row (same PRICE_ID) plus superseded versions; unknown start dates are 1900-01-01;
                 IS_CURRENT is exactly "END_DATE is null"; the extract stops at HISTORY_CUTOFF (about three
                 months stale) and misses some market lists that PRICE has.
"""
from datetime import date, timedelta

import numpy as np
import pandas as pd

from . import config as C

SEED_OFFSET = 7919
HISTORY_CUTOFF = date(2026, 8, 27)
# A mid-year gold-price revision on jewellery: visible in PRICE and as the latest PRICE_HISTORY version.
GOLD_REVISION, GOLD_UPLIFT = HISTORY_CUTOFF, 0.03

# Price lists beyond the 14 case currencies: (multiplier vs CHF, rounding step, share of SKUs priced) [Assumption]
EXTRA_LISTS = {
    "MOP": (9.7, 100, 0.95), "NZD": (2.05, 100, 0.55), "INR": (102, 1_000, 0.45), "CZK": (27, 1_000, 0.35),
    "SEK": (12.6, 1_000, 0.40), "DKK": (8.4, 100, 0.40), "THB": (41, 1_000, 0.45), "MYR": (5.3, 100, 0.40),
    "QAR": (4.4, 100, 0.40), "KWD": (0.37, 10, 0.35), "BHD": (0.45, 10, 0.004), "AZN": (2.0, 100, 0.004),
    # market price lists, named after the currency plus the market they serve
    "USD-C": (1.14, 100, 0.50), "CHF-SG": (1.0, 100, 0.35), "EUR-DE": (1.10, 100, 0.45),
}
HISTORY_SKIPS = {"USD-C", "MOP", "CHF-SG", "NZD", "INR", "CZK", "SEK", "DKK", "EUR-DE", "AZN"}  # absent from history

LIFECYCLE = [  # (code, name, weight) from the profile
    ("70", "AFS", 112), ("30", "Current", 76), ("40", "AFScompo", 63), ("80", "Historical", 23), ("90", "Expense", 12),
    ("50", "Phasing out", 8), ("20", "Launch", 6), ("10", "Project", 4), ("60", "Discontinued", 3),
]
INVENTORY_CODES = [f"{c}{n}" for c in "ABCDEFGHIJK" for n in ("0", "1", "2")]  # 33 codes


def _code(rng, alpha: bool) -> str:
    """Model code: 6 digits, or 2 digits + 'A' + 3 digits for jewellery-style references."""
    d = rng.integers(0, 10, 6)
    return f"{d[0]}{d[1]}A{d[2]}{d[3]}{d[4]}" if alpha else "".join(map(str, d))


def product_sku(prod: pd.DataFrame, n_extra: int, rng: np.random.Generator) -> pd.DataFrame:
    rows = []
    # Catalogue references that customers ask about: all but a few low-popularity ones (deliberate gaps).
    missing = set(prod.sort_values("popularity").ref.head(4))
    for p in prod.itertuples():
        if p.ref in missing:
            continue
        code = p.ref.split("-")[0]
        if p.discontinued:
            lc = ("80", "Historical") if rng.random() < 0.5 else ("50", "Phasing out")
        elif str(p.launch_date) >= "2025-11-01":
            lc = ("20", "Launch")
        else:
            lc = ("30", "Current")
        rows.append(dict(
            PRODUCT_SKU_ID=p.ref, kind=p.category, base_chf=p.base_price_chf, lifecycle=lc,
            PRODUCT_MODEL_ID=f"{code}-{p.ref.split('-')[1][:2]}00" if rng.random() < 0.3 else p.ref,
            DATE_OF_FIRST_PRODUCTION=pd.Timestamp(p.launch_date) - pd.Timedelta(days=int(rng.integers(60, 400))),
            high_jewellery=p.category == "jewellery" and p.base_price_chf > 40_000, catalogue=True,
        ))
    # The wider catalogue: finished goods, after-sales parts and components.
    lc_w = np.array([w for _, _, w in LIFECYCLE], float)
    for _ in range(n_extra):
        kind = rng.choice(["watch", "jewellery", "accessory", "component"], p=[0.38, 0.30, 0.07, 0.25])
        if kind == "component":
            sku = f"C{rng.integers(100000, 999999)}-{rng.integers(100, 999)}" if rng.random() < 0.6 else \
                f"M{rng.integers(1000, 9999)}F{rng.integers(100, 999)}-{rng.integers(0, 9)}B{rng.integers(0, 9)}"
            base = float(rng.lognormal(5.0, 1.2))
        else:
            sku = f"{_code(rng, kind == 'jewellery')}-{rng.integers(1000, 9999)}"
            base = float(rng.lognormal(9.6 if kind == "watch" else 8.9 if kind == "jewellery" else 6.5, 0.8))
        c, n, _w = LIFECYCLE[rng.choice(len(LIFECYCLE), p=lc_w / lc_w.sum())]
        rows.append(dict(
            PRODUCT_SKU_ID=sku, kind=kind, base_chf=base, lifecycle=(c, n),
            PRODUCT_MODEL_ID=sku if rng.random() < 0.88 else f"{sku.split('-')[0]}-{rng.integers(1000, 9999)}",
            DATE_OF_FIRST_PRODUCTION=pd.Timestamp(date(1949, 10, 1)) + pd.Timedelta(days=int(rng.integers(0, 27_400))),
            high_jewellery=kind == "jewellery" and (base > 15_000 or rng.random() < 0.45), catalogue=False,
        ))
    df = pd.DataFrame(rows).drop_duplicates("PRODUCT_SKU_ID").reset_index(drop=True)
    # 4 SKU ids appear twice (re-keyed extract): the copy carries a different inventory status.
    unique_n = len(df)
    df = pd.concat([df, df[~df.catalogue].sample(4, random_state=int(rng.integers(1e9)))], ignore_index=True)
    n = len(df)

    df["INVENTORY_ITEM_STATUS_CODE"] = rng.choice(INVENTORY_CODES, n)
    df.loc[df.index >= unique_n, "INVENTORY_ITEM_STATUS_CODE"] = "K2"
    excl = rng.random(n)
    df["PRODUCT_EXCLUSIVITY"] = np.where(excl < 0.032, "B", np.where(excl < 0.059, "X", np.where(excl < 0.0645, "BC", None)))
    lc_null = (rng.random(n) < 0.055) & ~df.catalogue
    df["PRODUCT_LIFECYCLE_STATUS_CODE"] = [None if z else l[0] for z, l in zip(lc_null, df.lifecycle)]
    df["PRODUCT_LIFECYCLE_STATUS_NAME"] = [None if z else l[1] for z, l in zip(lc_null, df.lifecycle)]
    df["PRODUCT_LIFECYCLE_STATUS"] = [None if z else f"{l[0]} {l[1]}" for z, l in zip(lc_null, df.lifecycle)]
    fp_null = (rng.random(n) < 0.62) & ~df.catalogue
    df.loc[fp_null, "DATE_OF_FIRST_PRODUCTION"] = pd.NaT
    future = df[~df.catalogue & df.DATE_OF_FIRST_PRODUCTION.notna()].sample(3, random_state=int(rng.integers(1e9))).index
    df.loc[future, "DATE_OF_FIRST_PRODUCTION"] = [pd.Timestamp("2051-09-01"), pd.Timestamp("2031-05-01"), pd.Timestamp("2027-02-15")]
    df["DATE_OF_FIRST_PRODUCTION"] = pd.to_datetime(df.DATE_OF_FIRST_PRODUCTION).dt.date
    df["PRODUCT_IMAGE_URL"] = "https://media.chopard.example/sku/" + df.PRODUCT_SKU_ID.str.replace("/", "_") + ".jpg"
    hj_null = rng.random(n) < 0.59
    df["HJ_TYPE"] = np.where(hj_null & ~df.catalogue, None, np.where(df.high_jewellery, "HJ_YES_IT_IS", "HJ_NO_IT_IS_NOT"))
    return df


def _round(x: float, step: int) -> int:
    return int(round(x / step) * step)


def prices(sku: pd.DataFrame, prod: pd.DataFrame, price_list: pd.DataFrame, rng: np.random.Generator) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Return (PRICE, PRICE_HISTORY). Catalogue references reuse PRICE_LIST so conversations and tables agree."""
    pl = {(r.ref, r.currency, r.price_list_version): r.price for r in price_list.itertuples()}
    cat = prod.set_index("ref")
    lists = {**{k: (m, s, 1.0) for k, (m, s) in C.CURRENCY.items()}, **EXTRA_LISTS}
    skus = sku.drop_duplicates("PRODUCT_SKU_ID")
    hist, cur = [], []
    next_id = [70_000_000]

    def pid() -> int:
        next_id[0] += int(rng.integers(1, 4))
        return next_id[0]

    def add(sku_id, lst, ptype, versions):
        """versions: [(start, end, price)] oldest first; the last has end None and becomes PRICE."""
        for i, (start, end, price) in enumerate(versions):
            row = dict(PRICE_ID=pid(), PRODUCT_SKU_ID=sku_id, CURRENCY_ISO_3=lst, PRICE=price, PRICE_TYPE=ptype,
                       START_DATE=start, END_DATE=end, IS_CURRENT=end is None)
            if end is None:
                cur.append({k: row[k] for k in ["PRICE_ID", "PRODUCT_SKU_ID", "CURRENCY_ISO_3", "PRICE", "PRICE_TYPE"]})
            if lst not in HISTORY_SKIPS:
                hist.append(row)

    d25, d26e, d26 = date(2025, 1, 1), date(2026, 2, 28), C.PRICE_REVISION
    for s in skus.itertuples():
        if s.kind == "component" and rng.random() < 0.7:
            continue  # most components are not priced
        if not s.catalogue and rng.random() < 0.45:
            continue  # about half the wider catalogue has no price at all
        p = cat.loc[s.PRODUCT_SKU_ID] if s.catalogue else None
        gold = s.kind == "jewellery"
        for lst, (mult, step, share) in lists.items():
            if not s.catalogue and rng.random() > share:
                continue
            if s.catalogue and lst in EXTRA_LISTS and (lst in ("BHD", "AZN") or rng.random() > max(share, 0.5)):
                continue
            ccy = lst.split("-")[0]
            for ptype, factor in (("Retail", 1.0), ("Wholesale", 0.52)):
                if ptype == "Wholesale" and rng.random() < 0.3:
                    continue
                # retail by version: catalogue refs take PRICE_LIST where the currency exists there
                r25 = pl.get((s.PRODUCT_SKU_ID, ccy, "2025")) if s.catalogue and lst in C.CURRENCY else None
                r26 = pl.get((s.PRODUCT_SKU_ID, ccy, "2026")) if s.catalogue and lst in C.CURRENCY else None
                base = s.base_chf * mult
                r25 = r25 if r25 is not None else _round(base, step)
                r26 = r26 if r26 is not None else _round(base * (1 + C.PRICE_REVISION_UPLIFT.get(s.kind, 0.03)), step)
                v = []
                if rng.random() < 0.55:  # an older version whose start date is unknown
                    v.append((date(1900, 1, 1), date(2024, 12, 31), _round(r25 * 0.95 * factor, step)))
                    v.append((d25, d26e, _round(r25 * factor, step)))
                else:
                    v.append((date(1900, 1, 1) if rng.random() < 0.08 else d25, d26e, _round(r25 * factor, step)))
                v.append((d26, None, _round(r26 * factor, step)))
                if gold and rng.random() < 0.85:  # gold revision, the latest change in the extract
                    v[-1] = (v[-1][0], GOLD_REVISION - timedelta(days=1), v[-1][2])
                    v.append((GOLD_REVISION, None, _round(r26 * (1 + GOLD_UPLIFT) * factor, step)))
                if not s.catalogue and rng.random() < 0.027:
                    v[-1] = (*v[-1][:2], -1)  # placeholder
                elif not s.catalogue and rng.random() < 0.011:
                    v[-1] = (*v[-1][:2], 0)
                add(s.PRODUCT_SKU_ID, lst, ptype, v)

    # Orphans: price rows for SKUs that are not in PRODUCT_SKU (about 2% of PRICE).
    for _ in range(max(1, int(len(cur) * 0.022) // 8)):
        o = f"{_code(rng, rng.random() < 0.4)}-{rng.integers(1000, 9999)}"
        old = _round(float(rng.lognormal(9.5, 0.7)), 100)
        for lst in rng.choice(list(C.CURRENCY), 8, replace=False):
            add(o, str(lst), "Retail", [(date(1900, 1, 1), date(2025, 12, 31), old), (date(2026, 1, 1), None, _round(old * 1.04, 100))])
    price, history = pd.DataFrame(cur), pd.DataFrame(hist)

    # Deliberate gaps on catalogue references so the agent meets placeholders: a few market prices are -1 / 0.
    cat_rows = price[price.PRODUCT_SKU_ID.isin(cat.index) & price.CURRENCY_ISO_3.isin(["GBP", "AED", "SGD", "KRW", "SAR"]) & (price.PRICE_TYPE == "Retail")]
    hole = cat_rows.sample(frac=0.06, random_state=int(rng.integers(1e9))).index
    price.loc[hole, "PRICE"] = rng.choice([-1, 0], len(hole), p=[0.7, 0.3])
    holes = dict(zip(price.loc[hole, "PRICE_ID"], price.loc[hole, "PRICE"]))
    history.loc[history.PRICE_ID.isin(holes), "PRICE"] = history.PRICE_ID.map(holes)
    # The history extract stops at HISTORY_CUTOFF: nothing starts later (all generated versions already comply).
    assert (history.START_DATE <= HISTORY_CUTOFF).all()
    price["PRICE_ID"] = price.PRICE_ID.astype("int64")
    history["PRICE_ID"] = history.PRICE_ID.astype("int64")
    return price, history


def build(prod: pd.DataFrame, price_list: pd.DataFrame, seed: int = C.SEED, n_extra: int = 12_000) -> dict[str, pd.DataFrame]:
    rng = np.random.default_rng(seed + SEED_OFFSET)
    sku = product_sku(prod, n_extra, rng)
    price, history = prices(sku, prod, price_list, rng)
    cols = ["PRODUCT_SKU_ID", "INVENTORY_ITEM_STATUS_CODE", "PRODUCT_EXCLUSIVITY", "PRODUCT_LIFECYCLE_STATUS", "PRODUCT_LIFECYCLE_STATUS_NAME",
            "PRODUCT_LIFECYCLE_STATUS_CODE", "DATE_OF_FIRST_PRODUCTION", "PRODUCT_MODEL_ID", "PRODUCT_IMAGE_URL", "HJ_TYPE"]
    return {"PRODUCT_SKU": sku[cols].sample(frac=1, random_state=1).reset_index(drop=True), "PRICE": price, "PRICE_HISTORY": history}
