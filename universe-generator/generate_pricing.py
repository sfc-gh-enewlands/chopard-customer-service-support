"""Build the pricing bronze tables (PRODUCT_SKU, PRICE, PRICE_HISTORY) from an existing universe's reference data.

    python generate_pricing.py [--out output]

Deterministic (own seed offset), so it does not disturb the rest of the universe; generate.py calls the same code.
"""
import argparse
from pathlib import Path

import pandas as pd

from universe import config as C
from universe import pricing as P


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="output")
    ap.add_argument("--seed", type=int, default=C.SEED)
    a = ap.parse_args()
    out = Path(a.out)
    tables = P.build(pd.read_parquet(out / "reference" / "PRODUCT_MASTER.parquet"), pd.read_parquet(out / "reference" / "PRICE_LIST.parquet"), a.seed)
    for k, t in tables.items():
        t.to_parquet(out / "bronze" / f"{k}.parquet", index=False)
        print(f"bronze.{k:<14} {len(t):>10,} rows")


if __name__ == "__main__":
    main()
