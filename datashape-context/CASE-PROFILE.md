# CASE table profile (2026 data)

Profile of the current Salesforce `CASE` table as provided by the team [Customer data profile]. Use it, together with the schema in `README.md` section 6, to calibrate synthetic data (volumes, distributions, formats) and to track data gaps to advise the customer. Synthetic data is **not** constrained by the gaps found here. Where this profile contradicts an assumption in `README.md`, this document wins.

## Shape

| Item | Value |
|---|---|
| Rows | 50,965 |
| Columns | 23 (all `TEXT`, including dates and numbers) |
| Primary key | `CaseNumber` (unique) |
| Created-date range | 2025-11-12 to 2026-11-13 (about one year, roughly 140 cases per day on average) |
| Distinct owners | 647 (`OwnerId`) |
| Open cases | 6,997 (no `ClosedDate`; equals New + Pending + In Progress) |

## Column completeness

| Group | Columns (percent empty) |
|---|---|
| Always filled | `CaseNumber`, `OwnerId` (647 owners), `Status`, `Origin`, `CreatedDate`, `Age__c` |
| Mostly filled (under 20% empty) | `Description` 3.5%, `ClosedDate` 13.7%, `Subject` 16.9%, `AccountId` 19.9%, `ContactId` 20.0% |
| Often empty | `Boutique_Name__c` 42.8%, `PreferredLanguage__c` 47.3%, `Case_Country__c` 62.2% |
| Rarely filled | `Product_Reference__c` 87.1%, `Boutique_for_Appointment__c` 88.5%, `Pending_Customer_days__c` 98.0%, `Item_Serial_Number__c` 98.4% |
| Completely empty | `Account_Address__c`, `ContactEmail` (both 100% blank; can be dropped) |
| Not reported in the profile | `Type`, `Subsidiary__c`, `First_Update_On__c` (completeness unknown; `Type` has a value breakdown below) |

## Value breakdowns

**Status**
| Value | Share |
|---|---|
| Closed | 65% |
| Closed-Irrelevant (likely spam) | 21% |
| New | 13% |
| Pending / In Progress (several statuses) | under 1% combined |

**Type**: 16 two- or three-letter codes. Top codes: `AS` 49%, `SP` 19%, `BA` 10%, `PI` 9% (remaining 12 codes share about 13%, including `OT`).

**Origin**: 54 distinct values. Real channels (Boutique Visit 40%, Email 21%, WeChat, ...) are mixed with locale codes such as `en-us`, `ja-jp`, `zh-mo`.

**PreferredLanguage__c**: 15 languages; most common `en_US`, `ja`, `fr`, `de`, `zh_CN` (locale-style codes, not language names).

**Case_Country__c**: when filled, a valid two-letter country code (117 distinct countries).

## Data issues and quirks

- **Dates are text** in `MM/DD/YYYY HH24:MI:SS.FF6` format (month first; e.g. `10/07/2026 03:27:26.000000` is **7 October 2026**). All convert cleanly with `TRY_TO_TIMESTAMP`; no case closes before it is created.
- **Numbers are text**: `Age__c` and `Pending_Customer_days__c` look like `"99.0"`. `Pending_Customer_days__c` also contains `-1.0`, which is unexplained (possibly a sentinel for "not applicable" or "never pending").
- **`ClosedDate` is consistent with status**: the 6,997 cases with no `ClosedDate` match exactly the count of open statuses (New + Pending + In Progress).
- **`Origin` mixes two kinds of value** (channels and locale codes); it should be split or mapped into a clean `channel` and `locale`.
- **Spam and marketing text** appears in `Subject` and `Description` (e.g. promotional emails in Russian and German), consistent with `Closed-Irrelevant`. `Description` can be up to about 32K characters.
- **`Product_Reference__c` and `Item_Serial_Number__c` are messy free text**: values like `##`, invisible formatting characters before `FW17`, and full-width Japanese characters.
- **`Boutique_Name__c` holds an Account ID, not a name**; values use the same `001...` format as `AccountId` (boutiques are modelled as Salesforce accounts).

## Principle: synthetic data is not constrained by current data gaps

Synthetic data should represent the cases and conversations the solution needs to handle, **not reproduce today's null rates and dirty values**. Generate fully populated, clean, consistent fields where the solution benefits from them (product reference, serial, country, language, boutique, contact details, first-update timestamp, pending-days, clean channel/locale). Current gaps are tracked in the register below so that the customer can be advised which missing data is critical to the 48h to <24h objective. Where a gap is business-relevant for the demo (for example, to show the value of extracting a product reference from free text), a configurable "realism" switch may add controlled gaps, but this is a design choice and not the default.

Realism that should be kept (it describes the workload, not a gap):
- **Scale and shape**: about 51K cases per year (about 140 per day), 647 owners (about 79 cases per owner per year), about 14% open at the snapshot date.
- **Spam**: about 21% of cases are spam/marketing in several languages (including Russian and German), closed as `Closed-Irrelevant`; the solution should learn to separate these from real questions.
- **Mix of channels and locales** (Boutique Visit about 40%, Email about 21%, WeChat, ...), languages (`en_US`, `ja`, `fr`, `de`, `zh_CN`, ...) and ISO-2 countries (117).
- **Formats**: dates as `MM/DD/YYYY HH24:MI:SS.FF6` text, `Age__c`/`Pending_Customer_days__c` as decimal text, 18-char Salesforce IDs, boutique fields as boutique Account IDs (with a small boutique account table to resolve names).
- **Consistency**: `ClosedDate` is null if and only if `Status` is New, Pending or In Progress; `ClosedDate` >= `CreatedDate`.
- **Type vs intent**: `Type` is a coarse categorisation code (AS 49%, SP 19%, BA 10%, PI 9%) and differs from Chopard's intent analysis (about 93% pre-sales). Do not derive the engineered intent from `Type`; generate both so that many `AS`-typed cases have a price/availability intent.

## Data gaps register (advice to the customer)

Each gap below is something observed in the 2026 data that limits the solution. Criticality is relative to the goal: resolve customer questions within 48h and move to under 24h. Advice is what we should tell Chopard. Update this table as new gaps are found.

| # | Gap observed | Evidence | Criticality | Why it matters for the SLA goal | Advice to Chopard |
|---|---|---|---|---|---|
| 1 | Product reference rarely captured, and messy when it is | `Product_Reference__c` 87.1% empty; values like `##`, invisible characters, full-width Japanese characters | **Critical** | The product reference is the join key to price, stock, specs and visuals, which cover about 93% of enquiries (Chopard's own analysis). Without it, agents search manually. | Capture the reference at intake (web form field, channel bot, agent picklist with validation against the product master); normalize existing free text; we extract it from `Subject`/`Description` with an LLM as a fallback |
| 2 | No trusted structured sources for price, stock, specs, visuals in the case data | Not present in the `CASE` table; sources not yet identified | **Critical** | The top intents (price 30%, availability 25%, specs 20%, photos 10%) need these to answer within SLA | Identify and expose price list by market/currency, stock by boutique/warehouse, product master and digital asset library in Snowflake |
| 3 | Conversation history not yet ingested | Per customer notes | **Critical** | Needed for multi-turn context, true first-response and resolution timing, reuse of agent answers and template matching | Ingest message-level history (inbound/outbound, timestamps, author, channel) per case |
| 4 | Response templates and FAQ answers not yet available as data | Customer notes (exist by region/language, not ingested) | **Critical** | Drafting answers in the customer's language/region from approved content is the main time saver | Provide templates and FAQ responses with region, language, intent and version metadata |
| 5 | Intent is not captured reliably | `Type` has 16 coarse codes (AS 49%, SP 19%, BA 10%, PI 9%), at odds with Chopard's own intent estimates | **High** | Routing and prioritisation by intent need a clean label; `Type` cannot be used as is | Agree an intent taxonomy (section 5 of the README) and consider capturing it at triage; we engineer it from the text |
| 6 | Spam is not filtered at intake | 21% `Closed-Irrelevant` | **High** | Spam consumes agent time and inflates SLA statistics | Filter spam/marketing before case creation; exclude `Closed-Irrelevant` from SLA reporting |
| 7 | `Origin` mixes channels and locale codes | 54 distinct values | **High** | Channel-level SLA analysis and routing are unreliable | Split into `channel` and `locale`; fix the mapping at the source |
| 8 | Country often missing | `Case_Country__c` 62.2% empty | **High** | Drives region, language, currency, price list and templates | Make country mandatory or derive it from subsidiary, channel, account or locale |
| 9 | Preferred language often missing | `PreferredLanguage__c` 47.3% empty | **Medium** | Needed to pick the template language; detectable from the text | Capture language at intake; we detect it from the text as fallback |
| 10 | Boutique field holds an Account ID rather than a name | `Boutique_Name__c` 42.8% empty; values are `001...` | **Medium** | Availability and appointment cases depend on knowing the boutique | Provide the boutique account dimension (name, city, subsidiary) |
| 11 | Customer identity partly missing; email and address entirely empty | `ContactId` 20.0% and `AccountId` 19.9% empty; `ContactEmail` and `Account_Address__c` 100% empty | **Medium** (**High** if personalised answers are in scope) | Customer history and personalised replies need identity; may be intentionally masked | Confirm whether email/address are masked on purpose; ensure contact and account linking for cases with a known customer |
| 12 | Serial number rarely captured | `Item_Serial_Number__c` 98.4% empty, messy | **Medium** | Only needed on after-sales (repair, warranty, authenticity), which is a small share of cases | Capture serial for after-sales intents with validation |
| 13 | Pending-customer time barely used and has a `-1.0` sentinel | `Pending_Customer_days__c` 98.0% empty; `-1.0` values | **Medium** | Without it, the SLA clock cannot exclude time waiting for the customer, so breaches are overstated | Define and maintain it (or derive it from status history); document `-1.0` |
| 14 | All columns stored as text | Dates as `MM/DD/YYYY...`, numbers as `"99.0"` | **Low** | Fixable in the pipeline | Type the columns at ingestion (`TRY_TO_TIMESTAMP`, numeric casts) |
| 15 | Status history not available | Only the current `Status` and dates in the table | **Medium** | Needed to see where time is lost (queues, handoffs, waiting on customer) | Export the case history (status changes, owner changes) |
| 16 | Time zone and unit definitions undocumented | Date text has no time zone; `Age__c` unit unknown | **Low** | Wrong assumptions skew SLA calculations | Document them |

## Still unknown after this profile

- Meaning of `Type` codes `AS` (assumed after-sales), `SP`, `BA`, `PI` (assumed product info), `OT` and the 12 other codes; the exact list of 16.
- Unit and calculation of `Age__c` (text like `"99.0"`; days or hours?) and the meaning of `Pending_Customer_days__c = -1.0`.
- Time zone of the date text.
- `Subsidiary__c` code-to-entity mapping and its completeness.
- Full list of the 54 `Origin` values and which are channels vs locales.
- Completeness and distribution of `First_Update_On__c` (needed for first-response time).
