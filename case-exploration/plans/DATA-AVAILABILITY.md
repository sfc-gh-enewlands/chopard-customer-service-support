# Data availability (as of 3 Dec 2026)

**Short answer: no real case-level data yet. A complete synthetic universe now exists locally** (`universe-generator/`, see `SYNTHETIC-DATASET-PLAN.md`). The real-data sources below describe the data; they are not the data.

| Source | What it gives us | Usable rows? |
|---|---|---|
| `datashape-context/README.md` | Exact `CASE` DDL (23 VARCHAR columns), field meanings, Chopard's intent analysis, policies, product universe, synthetic-data guidance | No |
| `datashape-context/CASE-PROFILE.md` | Profile of the real 2026 `CASE` table: 50,965 rows, null rates, value distributions, data quirks, data gaps register | No: aggregates only |
| `account-context/` (handover) | Process, people, PoC scope, Salesforce objects (Case, Comments, Emails, Templates), knowledge sources | No |
| Snowflake connection `chopard-demo` (`SFPSCOGS-CHOPARD_AWS_CUSTSERV`) | Presumably the demo account intended for synthetic data (git log: "once account is created") | **Unknown**: the connection fails with "Programmatic access token is invalid", so its contents could not be checked |
| Chopard's own Snowflake account | Real Salesforce data, once ingested | No: per the handover, the Salesforce to Snowflake route is not confirmed (main blocker) |

Not available anywhere yet: conversation history (Comments/Emails), templates, the price list (exists at Chopard), product master, stock, the picture repository, orders, belongings, status history.

## Next steps

1. Refresh the PAT for `chopard-demo` (in `~/.snowflake/config.toml`), then re-run the inventory query: list non-system tables in `SNOWFLAKE.ACCOUNT_USAGE.TABLES` with row counts.
2. If the account is empty, it becomes the target for the synthetic dataset in `SYNTHETIC-DATASET-PLAN.md`.
3. Ask Chopard for a small, masked sample of real rows (cases plus comments/emails, and templates) to calibrate the text style. Aggregates alone cannot calibrate it.
