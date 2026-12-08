"""Load the synthetic universe into Snowflake (same steps as load.sh, via the Python connector).

    python load.py [connection] [database]     (defaults: chopard-demo CHOPARD_CS_DEV)
"""
import sys
from pathlib import Path

import snowflake.connector

HERE = Path(__file__).parent
conn_name = sys.argv[1] if len(sys.argv) > 1 else "chopard-demo"
db = sys.argv[2] if len(sys.argv) > 2 else "CHOPARD_CS_DEV"

con = snowflake.connector.connect(connection_name=conn_name, warehouse="COMPUTE_WH")
cur = con.cursor()
for q in [f"create database if not exists {db}", f"create schema if not exists {db}.BRZ",
          f"create file format if not exists {db}.BRZ.PARQUET_FF type = parquet",
          f"create stage if not exists {db}.BRZ.UNIVERSE_STAGE file_format = {db}.BRZ.PARQUET_FF"]:
    cur.execute(q)
for f in sorted((HERE / "output").glob("*/*.parquet")):
    cur.execute(f"put 'file://{f}' @{db}.BRZ.UNIVERSE_STAGE/{f.parent.name}/ auto_compress = false overwrite = true")
    print("staged", f.parent.name, f.name)
sql = (HERE / "sql/load.sql").read_text().replace("<% db %>", db)
for c in con.execute_string(sql):
    print("ok", (c.query or "").strip().splitlines()[0][:80])
for row in cur.execute(f"select table_schema, table_name, row_count from {db}.information_schema.tables where table_schema in ('BRZ','REF','GROUND_TRUTH') order by 1, 2").fetchall():
    print(f"  {row[0]}.{row[1]:<24} {row[2]:>10,}")
