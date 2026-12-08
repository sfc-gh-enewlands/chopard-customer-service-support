# Universe generator

Builds the synthetic Chopard customer care universe: Salesforce-shaped cases and conversations, reference data (products, prices, stock, assets, boutiques) and a hidden ground truth for scoring workflows. Design and rationale: `case-exploration/plans/SYNTHETIC-DATASET-PLAN.md`. All numbers live in `universe/config.py`.

```bash
python generate.py                                   # full scale, profile field gaps -> output/
python generate.py --scale 0.1                       # dev run
python generate.py --gaps clean                      # fully populated fields
python generate.py --stats-out ../case-exploration/frontend/src/data/universe-stats.json   # refresh the Docs page
./load.sh chopard-demo CHOPARD_CS_DEV                # stage + load to Snowflake (BRZ / REF / GROUND_TRUTH)
```

Requires Python 3.11+ with numpy, pandas and pyarrow (`uv run generate.py` uses `pyproject.toml`). The output is deterministic for a given `--seed`.

| Module | Role |
|---|---|
| `universe/config.py` | Distributions, geography, events, noise catalogue, time-model parameters |
| `universe/reference.py` | Countries, boutiques, owners, product catalogue, price list, stock, assets, customers, belongings |
| `universe/text.py` | Multilingual fragment grammars (11 languages), spam corpus, noise helpers |
| `universe/cases.py` | Arrivals, IPF-fitted channel and Type mixes (the 16 real Salesforce Type codes, minor ones at observed frequencies), routing, business-hours timelines, status; post-render steps on their own random streams: SP spam recode and after-sales workshop repair records (`SR-` subject, staff intake note, ~30-day workshop close) |
| `universe/conversations.py` | Emails, messaging turns, comments, history, email templates |
| `universe/export.py` | Exact `CASE` DDL, profile null rates and messy values, ground truth |
| `universe/stats.py` | Measured stats for the Docs page and validation against the profile |
