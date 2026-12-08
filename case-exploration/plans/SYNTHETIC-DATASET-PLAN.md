# Synthetic dataset plan (very realistic dummy data)

Plan for a synthetic Chopard customer care dataset that the case-exploration app (and later the template-prefill PoC) can run on until real Salesforce data lands in Snowflake.

> **Status (3 Dec 2026): built.** Code is in `universe-generator/` (`python generate.py`). The full-scale run produces 50,965 cases and about 526k rows across 19 tables in about 26s, and 45 of 45 checks against the profile pass. The measured stats feed the app's **Docs > Synthetic Universe** page. It has not been loaded to Snowflake yet: `load.sh` is ready, but the `chopard-demo` token is invalid.
>
> Changes from the original plan:
> - **Noise is part of the world, not an option.** There are 22 deliberate imperfections (§10), each flagged in the ground truth.
> - **Profile field gaps are the default** (`--gaps profile`), so raw `CASE` looks like the real export. The ground truth keeps the clean values. `--gaps clean` gives fully populated fields.
> - **Text is template-composed, not LLM-paraphrased.** The fragment grammars cover 11 languages (§6), which avoids the cost and the dependency on Snowflake access. A Cortex paraphrase pass is still possible later for more variety.
> - **The scenario timeline is explicit** (§11): 18 dated events that shape volume, operations and data quality.
> - **The 48h breach rate (30%) is measured in calendar hours.** The weekend effect alone accounts for a large share of it.

Inputs and precedence: `datashape-context/CASE-PROFILE.md` (measured) **over** `datashape-context/README.md` (customer facts plus assumptions) **over** `account-context/` (handover ideas). Values marked **[Assumption]** are placeholders to tune.

## 1. Goals

1. **Shape-identical** to the real Salesforce export: the same `CASE` DDL, all-text columns, the same date and number formats. Pipelines and the app then switch from synthetic to real data without code changes.
2. **Statistically faithful** to the 2026 profile: volume, status, `Type` and `Origin` mixes, owner count, open-case share.
3. **Behaviourally realistic**: the SLA tail is caused by the drivers the customer described (Geneva catch-all markets, Middle East, after-sales dependencies, misfiled web forms, "Other" left unanswered, missing identifiers, weekends and time zones).
4. **Answerable**: every pre-sales case can be answered from companion reference data (products, price list, stock, assets, templates). This makes the prefill PoC demonstrable.
5. **Evaluable**: a hidden ground-truth table (true intent, product, language, spam, breach reason, ideal template) for scoring classification, extraction and prefill.
6. **No real PII**: all IDs, names, emails and addresses are fictitious. Real Chopard employees from the handover are represented by role labels only (e.g. `GVA-CC-01`).

## 2. Scope and volume

| Parameter | Value | Source |
|---|---|---|
| Created-date range | 2025-11-12 to 2026-11-13; snapshot (for open cases and `Age__c`) = 2026-11-13 | Profile |
| Cases | 50,965 at full scale (about 140 a day). A `SCALE` parameter allows dev runs (e.g. 5%) | Profile |
| Owners | 647 distinct `OwnerId` | Profile |
| Open cases | 6,997 (13.7%) = New + Pending + In Progress | Profile |
| History | One year only. The 400k total history is out of scope [Handover] | Decision |

## 3. Tables

Bronze mirrors Salesforce object shapes, so that it matches what an ingestion connector would land. The handover's `BRZ`/`SLV`/`GLD` medallion layout is adopted.

### Bronze: Salesforce-shaped (all text, Salesforce IDs)
| Table | Grain | Notes |
|---|---|---|
| `CASE` | Case | **Exact DDL** from `datashape-context/README.md` §6 |
| `CASE_COMMENT` | Internal note | Agent/internal notes (e.g. "asked boutique Dubai for stock") [Handover: Comments object] |
| `EMAIL_MESSAGE` | Email message | Inbound and outbound emails per case, including web-form submissions arriving as email [Handover: Emails object]. Standard Salesforce `EmailMessage`-like fields [Assumption] |
| `MESSAGING_ENTRY` | WeChat/WhatsApp turn | Short, informal, multi-turn, with `[image]` / `[voice note]` placeholders. The Salesforce object is unconfirmed [Assumption] |
| `CASE_HISTORY` | Field change | Status and owner changes with timestamps. Not available in the real data (gap #15), but generated so that time-in-status and handoff analysis can be shown as "what you'd get" |
| `EMAIL_TEMPLATE` | Template × language | Sandrine-style answer templates using **website FAQ wording** [Handover] with merge fields (`{{product_name}}`, `{{price}}`, `{{boutique}}` …) |
| `USER` | Owner | 647 owners with role, team/queue, location and time zone |
| `ACCOUNT` | Customer or boutique | Boutiques are accounts (`Boutique_Name__c` holds the boutique `AccountId`) [Profile] |
| `CONTACT` | Customer contact | Fictitious names, emails and phones in the customer's locale |

### Reference: knowledge sources the PoC needs
| Table | Notes |
|---|---|
| `PRODUCT_MASTER` | About 80 to 120 refs across Alpine Eagle, Happy Sport, Happy Diamonds, L.U.C, Mille Miglia, Happy Hearts, Ice Cube, High Jewellery, accessories. Ref formats `NNNNNN-NNNN` (watches) and `NNANNN-NNNN` (jewellery); specs: case size, material, movement, water resistance, power reserve |
| `PRICE_LIST` | Ref × market × currency (CHF, EUR, GBP, USD, AED, SAR, JPY, CNY, HKD, …), within the price bands in README §3. The handover confirms a price list exists |
| `STOCK_BY_BOUTIQUE` | Daily snapshot of on-hand and allocated stock by boutique/warehouse; drives availability answers and "waiting for boutique confirmation" delays |
| `ASSET_LIBRARY` | Picture repository entries (packshot, wrist shot, video) per ref [Handover] |
| `ORDERS`, `ORDER_LINES` | E-commerce orders for order-status and returns cases |
| `BELONGINGS` | Owned pieces (ref, serial, purchase date, retailer, warranty end) for after-sales cases |
| `FAQ` | Website FAQ entries by language (the stand-in for Salesforce templates) |
| `SUBSIDIARY` | 10 to 15 two-digit codes mapped to countries, currency, local team or Geneva [Assumption] |

### Evaluation (hidden from the app's engineered pipeline)
`CASE_GROUND_TRUTH`: `CaseNumber`, `true_intent`, `true_secondary_intent`, `true_product_ref`, `true_language`, `is_spam`, `market_group` (Geneva-served / local team), `breach_reason`, `ideal_template_id`, `ideal_reply`.

Silver and gold (typed, cleaned, engineered: `channel`, `locale`, `intent`, `product_ref_extracted`, `response_time_hours`, `resolution_time_hours`, `sla_48h_breached`, `template_id_used`) are **derived by the pipeline, not generated**. This tests the real pipeline.

## 4. Distributions

### 4.1 Status [Profile]
Closed 65% · Closed-Irrelevant 21% · New 13% · Pending Customer / Pending Internally / In Progress about 1% combined. The status names come from the handover; exact picklist values are unconfirmed.

### 4.2 `Type` code [Profile]
AS 49% · SP 19% · BA 10% · PI 9% · OT 6% · 11 minor codes about 8%: RYI, OI, PR, BS, RO, CA, CP, PS, PY, CM, CMB. All 16 are the real picklist codes from the Salesforce extract, drawn at their observed frequencies (`MINOR_TYPES` in `universe/config.py`). Confirmed meanings: AS after-sales, PI product information, OT other, OI order information, RO return order, SP spam. In the real extract 95% of SP cases are closed as irrelevant and SP is 87.5% of all spam, so the generator recodes Type after rendering (`recode_spam_type`, its own random stream): spam takes the observed spam Type mix and only 1.2% of genuine cases stay SP. The others are mapped in `SLV.CASE_TYPE_MAP` as Chopard confirms them.

After-sales workshop service records [Profile]: in the real extract 92% of AS cases are boutique repair intake records (Subject `SR-<number>`, Origin Boutique Visit 88% / WeChat 12%, closed when the piece comes back, median ~30 days). The generator turns every genuine AS case logged at a boutique or on WeChat into one after rendering (`make_workshop_service`, its own random stream `WORKSHOP_SEED`): an `SR-` subject, a short staff intake note (en/fr/de/it/ja/zh/ar), taken in within hours and closed after a lognormal 20–40 days (capped at the snapshot), no message thread, no product reference or serial in the case fields. That is about 15,700 records, 62% of AS (the demo's AS boutique/WeChat share is lower than the real one). Export runs its gap draws on the rendered fields and swaps the workshop text in afterwards, so no other case changes. In the pipeline they are `workbench_category = 'after_sales_workshop'` (shown as After Sales Services, next to After Sales Enquiries), counted in every total but outside the 48h care SLA (`breached_sla_count`, `within_target_count`, `open_overdue_count` are 0). Their texts are not sent to AI_TRANSLATE.

### 4.3 Engineered intent (ground truth) [Datashape, Chopard's own analysis]
For non-spam cases: Price 30% · Availability 25% · Specs 20% · Photos 10% · Customization 8% · Other 7% (sub-split per README §5: repair 2.0, warranty 1.0, order status 1.0, returns 0.8, authenticity 0.6, care 0.5, boutique 0.5, complaints 0.4, privacy/press/safety 0.2). Secondary intent on about 25% of cases [Assumption].

**Type versus intent (the key realism point).** `Type` (AS 49%) and intent (about 93% pre-sales) must both hold at the same time. Generate the joint distribution `P(Type, intent)` with **iterative proportional fitting** so that both marginals match. Seed it with sensible structure: after-sales intents nearly always `AS`; `PI` mostly price and specs; many price and availability cases coded `AS` or `SP` (miscoding). This reproduces the gap the app's Case Categorisation page is meant to reveal.

**Product Information PoC set.** About 4.6k `Type = PI` cases (9%), consistent with the handover's "about 4k Product Information cases".

### 4.4 Origin (raw) and channel (derived) [Profile, Handover]
Raw `Origin` uses 54 distinct values: Boutique Visit about 40%, Email about 21%, WeChat, WhatsApp, web form and **locale codes** (`en-us`, `ja-jp`, `zh-mo`, …) for the rest. Web-form cases are emitted with locale-code origins [Inference: this explains "mostly web form" in the handover versus the profile's mix]. **Phone = 0%** (not logged in Salesforce [Handover]; this overrides the README's 5% assumption).

### 4.5 Geography and language
- 117 ISO-2 countries with a long-tail weighting [Assumption]: core markets (CH, FR, GB, DE, IT, US, JP, CN, HK, AE, SA, KR, SG); Geneva-served markets (RU, KZ, UA and other Russian-speaking markets, IN, PK, ZA, NG, MA, DZ, TN, EG, the Middle East) [Handover]; then a tail.
- Country, subsidiary, language, currency and boutique must be mutually consistent (README §6).
- Text language follows the country and `PreferredLanguage__c` (15 locale codes, e.g. `en_US`, `ja`, `fr`, `de`, `zh_CN`), plus Arabic and Russian for Geneva-served markets.

### 4.6 Owners [Profile, Handover, Inference]
647 owners with a heavy-tailed load:
- **Geneva customer care** (about 5 to 10 owners). `GVA-CC-01` carries about 4k cases a year [Handover]; `GVA-CC-02` is mostly phone, so few cases.
- **Local market customer service teams** (about 40 to 80 owners).
- **Boutique staff** (the remaining several hundred), owning Boutique Visit cases, typically 5 to 50 a year each. This explains how 647 owners average about 79 cases each [Inference].

### 4.7 Time model
- Arrivals: weekday-weighted, plus seasonal peaks (Nov/Dec gifting, Lunar New Year, Valentine's, Watches and Wonders in April, Cannes in May, Mother's Day) [Datashape].
- Work happens in the **owner's business hours and time zone** (Geneva CET/CEST for catch-all markets). Weekends and holidays delay first response.
- First response and resolution are drawn as **log-normal mixtures by (intent × channel × market group)** [Assumption, tune]:
  - Boutique Visit: logged after the visit, often closed the same day. This deflates TTR, so flag it in the app.
  - Price and specs with the product reference present: median about 20 to 30h.
  - Availability: longer, because it waits on boutique stock confirmation.
  - Customization: multi-day (feasibility and quote).
  - After-sales, authenticity, complaints: multi-day; breach most of the time ("Pending Internally").
  - After-sales workshop repair records (SR-): weeks, no care SLA; the 48h breach check counts customer contacts only.
  - Geneva-served markets, the Middle East especially: higher breach rates [Handover].
  - Missing reference, serial or order number: an extra clarification round trip ("Pending Customer").
  - Misfiled web form: a re-triage delay.
  - `OT` ("Other"): over-represented among old `New` cases [Handover].
  - Spam (`Closed-Irrelevant`): bulk-closed in weekly sweeps [Assumption], so it carries long fake "resolution" times. This shows why it should be excluded from SLA figures.
- Overall 48h breach target: 20 to 30% of non-spam closed cases [Datashape assumption; real attainment unknown].

### 4.8 Field formats and consistency (must pass)
- Dates are text in `MM/DD/YYYY HH24:MI:SS.FF6`; `CreatedDate` ≤ `First_Update_On__c` ≤ `ClosedDate`; `ClosedDate` is null **if and only if** the status is open.
- `Age__c` is decimal text in days (`"3.0"`) [Assumption: unit unconfirmed], consistent with the timestamps and the snapshot date.
- `Pending_Customer_days__c` is mostly empty, with a few `-1.0` values; it is never more than `Age__c`.
- 18-character Salesforce IDs with the correct prefixes (`005` user, `003` contact, `001` account/boutique); `CaseNumber` is an 8-digit number increasing with `CreatedDate`.
- Pre-sales cases have no serial; after-sales cases carry a serial and a ref matching `BELONGINGS`.

## 5. Realism switch (data quality)

Per the CASE-PROFILE principle, the **default output is clean and complete**. A `REALISM=profile` switch re-applies the observed gaps so the app can show the value of extraction and data fixes:

| Field | Clean (default) | `profile` mode (real null rate and mess) |
|---|---|---|
| `Product_Reference__c` | Clean ref | 87.1% empty; `##`, invisible characters, full-width digits |
| `Case_Country__c` | Filled | 62.2% empty |
| `PreferredLanguage__c` | Filled | 47.3% empty |
| `Boutique_Name__c` | Boutique account ID | 42.8% empty |
| `ContactEmail`, `Account_Address__c` | Fictitious values | 100% empty |
| `Item_Serial_Number__c` | Filled on after-sales | 98.4% empty, messy |
| `ContactId` / `AccountId` | Filled | About 20% empty |
| `Subject` / `Description` | Filled | 16.9% / 3.5% empty |

## 6. Text generation

Most of the realism sits in the case text.

1. **Structure first, text second.** Generate every structured field and ground-truth label deterministically (seeded Python), then write text conditioned on those labels: intent, product, language, channel, tone, missing identifiers and multi-intent.
2. **Hybrid text engine.**
   - Slot-filled seed templates per intent and language give control.
   - Cortex `AI_COMPLETE` (in the `chopard-demo` account) paraphrases them for variety, at batch scale over the case table.
   - WeChat/WhatsApp threads are short and informal; emails are formal; web forms follow the contact-form layout (subject type, ref, serial, boutique, country).
3. **Spam corpus** (21%): marketing and promotional mail, much of it in Russian and German [Profile].
4. **Agent replies** are built from `EMAIL_TEMPLATE`: about half of FAQ-type replies match a template nearly verbatim, while after-sales and complaints are free-form. Replies use the correct currency and price from `PRICE_LIST` and stock from `STOCK_BY_BOUTIQUE` at case time.
5. **Conversations**: 1 to N turns. The first customer message often lacks the identifier; internal comments show the causes of delay ("waiting for Dubai boutique", "asked after-sales Fleurier").
6. **Quality gate**: an LLM-judge sample checks language, intent fidelity and factual consistency with the reference tables. Text generation runs on a dev scale first; full-scale cost is estimated before the 51k run.

## 7. Validation suite (a run fails if any check fails)

- Row counts and the open-case count match the profile at scale = 1.
- Status, `Type` and `Origin` (top values plus 54 distinct) marginals within ±1 percentage point.
- Intent marginals within ±1 percentage point; the `Type` × intent cross-tab reproduces the "AS 49% versus 93% pre-sales" gap.
- 647 distinct owners; load skew present (top owner about 4k).
- All §4.8 consistency rules hold with 0 violations.
- In `profile` mode, null rates within ±0.5 percentage points of the profile.
- Every pre-sales ground-truth product ref exists in `PRODUCT_MASTER` and `PRICE_LIST` for the case's market.
- 48h breach rate, median TTR by intent, and the Middle East / Geneva uplift fall within the configured bands.
- No real names or emails (deny-list check against the handover and README stakeholder names).

## 8. Delivery phases

| Phase | Output |
|---|---|
| P0 | Confirm the decisions in §9; restore access to `chopard-demo` |
| P1 | Config files (distributions, code lists, market groups) and reference tables: products, prices, stock, assets, boutiques, subsidiaries, templates, FAQ |
| P2 | Case skeleton: all structured fields plus ground truth, no text; first validation pass |
| P3 | Case text (`Subject`, `Description`) and spam corpus |
| P4 | Conversations (`EMAIL_MESSAGE`, `MESSAGING_ENTRY`, `CASE_COMMENT`) and `CASE_HISTORY` |
| P5 | Full validation suite and a profile-comparison report |
| P6 | Load to `BRZ` in `chopard-demo` (database name TBD); build the `SLV`/`GLD` pipeline that the app reads |

Proposed location for the generator code when approved: `case-exploration/synthetic-data/` (kept separate from `frontend/` and `backend/`).

## 9. Decisions needed

1. **SLA basis**: is the 48h measured on first response or on resolution? (The handover says "response target"; the brief says time-to-resolution.) Generate both regardless.
2. **Spam in SLA**: exclude `Closed-Irrelevant` from SLA metrics by default? (Recommended.)
3. **Business hours versus calendar hours** for the SLA clock.
4. **Target account and database** in `chopard-demo` (e.g. `CHOPARD_CS_DEV` with `BRZ`/`SLV`/`GLD` schemas).
5. **Placeholder `Type` codes**: is it acceptable to invent labels for the 11 unknown codes until Chopard supplies the picklist?
6. **Scale and cost**: full 51k with LLM-paraphrased text, or 51k structured cases with LLM text for a subset (e.g. all Product Information cases plus a sample of the rest)?

## 10. Noise layer (built)

The world is deliberately imperfect so that the analysis and agentic workflows are tested on realistic failure modes. Every item is flagged in `GROUND_TRUTH.CASE_GROUND_TRUTH` (`noise_*` columns) and its measured rate is shown on the Docs page. The definitions are in `universe-generator/universe/config.py` (`NOISE`).

| Group | Imperfections |
|---|---|
| Labels | `Type` disagrees with the true intent (the "AS paradox"); 3% random `Type`; web-form topic misfiled (18% before June, 8% after) |
| Content | Multi-intent messages; missing product ref, serial or order number; vague product mentions; mistyped refs (transposed digits, missing dash, full-width); mixed languages; email cruft (signatures, quoted threads, disclaimers, HTML entities); informal messaging (emoji, `[image]`, lowercase, typos); descriptions inflated by pasted threads up to 32k characters |
| Metadata | `PreferredLanguage__c` disagrees with the text; boutique visits logged late; profile null rates and messy values (`##`, invisible characters, `FW17`) |
| Process | Duplicate submissions; reopened cases; owner reassignment; weekly batch closers; spam missed and genuine questions closed as spam; stale open backlog |
| Data incidents | 6 Oct sync incident (cases moved to load time, a few duplicate rows); price revision with stale quotes in replies |

## 11. Scenario timeline (built)

There are 18 dated events in `config.EVENTS`: demand events (festive peaks, Lunar New Year, Valentine's, Ramadan and Eid, Watches and Wonders launches, Mother's Day, Cannes, summer lull, Golden Week), operational events (Christmas closure, 1 June web-form redesign, August Geneva summer cover) and data events (1 March price revision, two spam waves, the 6 Oct sync incident). Each event lists what it is designed to test.

## 12. Known limitations

- The real `CASE` export has no Salesforce Case `Id`, so related tables (EmailMessage, CaseComment, CaseHistory) cannot be joined to it in the real data. The synthetic related tables carry both a synthetic `ParentId` and a convenience `CaseNumber`. **Ask Chopard to include `Id` in the export.**
- Weekly charts are right-censored at the snapshot: recent slow cases are still open. This is realistic and intentional.
- Customer text is composed from fragment grammars, so phrasing repeats at scale. That is enough for classification and extraction tests, but thinner than real prose.
- Timings, catalogue, prices and events are assumptions. Recalibrate them once real First_Update / Closed timestamps by intent are available.
