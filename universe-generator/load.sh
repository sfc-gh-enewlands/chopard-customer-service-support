#!/usr/bin/env bash
# Usage: ./load.sh [connection] [database]   (defaults: chopard-demo CHOPARD_CS_DEV)
set -euo pipefail
CONN="${1:-chopard-demo}"; DB="${2:-CHOPARD_CS_DEV}"
cd "$(dirname "$0")"
snow sql -c "$CONN" -q "CREATE DATABASE IF NOT EXISTS $DB; CREATE SCHEMA IF NOT EXISTS $DB.BRZ; CREATE FILE FORMAT IF NOT EXISTS $DB.BRZ.PARQUET_FF TYPE = PARQUET; CREATE STAGE IF NOT EXISTS $DB.BRZ.UNIVERSE_STAGE FILE_FORMAT = $DB.BRZ.PARQUET_FF;"
for dir in bronze reference ground_truth; do
  snow stage copy "output/$dir/" "@$DB.BRZ.UNIVERSE_STAGE/$dir/" -c "$CONN" --recursive --overwrite
done
snow sql -c "$CONN" -f sql/load.sql -D "db=$DB"
