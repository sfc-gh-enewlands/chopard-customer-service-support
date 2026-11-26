## Chopard

> Purpose of this document: give future agents enough grounding on Chopard (the customer) and on the customer-service solution being built to (a) understand why the solution exists and (b) generate realistic **synthetic Salesforce Cases and conversations** for it. Facts are tagged by source: **[Customer call]** (conversation notes from the account team), **[Customer analysis]** (Chopard's own early analysis of question intents), **[Customer data shape]** (the Salesforce `CASE` table DDL provided by the team), **[CASE-PROFILE]** (profile of the 2026 data, see `CASE-PROFILE.md`), **[Raven]** (Snowflake GTM agent, Salesforce/consumption data), **[Web]** (public Chopard sources, chopard.com FAQ/policies/Wikipedia/Europa Star), **[Assumption]** (reasonable inference for synthetic data, not confirmed by Chopard; validate before relying on it).

---

## 1. Purpose of the solution

Help Chopard's **Customer Service team** answer customer questions **faster, more effectively, and with more trusted data**.

| Item | Detail |
|---|---|
| Persona | Customer Service team (case owners / agents) [Customer call] |
| Process | Agents respond to customer concerns (product info, after-sales, orders, returns, etc.) and want to resolve them faster using trusted data |
| KPI | Customer question **time-to-resolution**, SLA of **48 hours** [Customer call] |
| Problem today | Not all cases are closed within 48h [Customer call] |
| Ambition | Move resolution to **< 24 hours** [Customer call] |

Solution intent (for builders): ground an AI-assisted experience (e.g. case triage, intent/subject classification, retrieval of trusted product / order / policy data, draft replies built from Chopard response templates) on Snowflake so agents can resolve cases inside SLA, in the customer's language and region, without hunting across systems.

### Data grains and fields known today [Customer call]

**Coarse grain: Salesforce Cases for customer questions**

| Field | Status | Notes |
|---|---|---|
| Case (customer question) | Available | The primary entity; one row per case |
| Conversation history | Not yet ingested, but available | Message-level thread under each case (inbound customer messages, outbound agent replies) |
| Country the question was opened in | Available | Global footprint; drives language and template selection |
| Origin / channel | Available | e.g. email, in person (boutique), WeChat, WhatsApp |
| Question **intent** | Engineered (to be derived) | Classification of what the customer wants (e.g. order status, return, repair quote) |
| Question **subject** (product reference number) | Engineered (to be derived) | Extracted Chopard product ref (e.g. `298600-3001`) |
| Owning employee ID | Available | Case owner (agent) |

**Response templates (Chopard-owned content)**
- Templates exist **by region / language**.
- Go-to responses exist for **FAQs**.
- Synthetic data should include these as a reference corpus, and case replies should visibly reuse or adapt them.

**SLA derivation**: time-to-resolution = case closed timestamp minus case created timestamp; target `<= 48h` today, aspiration `< 24h`. Synthetic data must include a realistic share of breaches (see section 6).

---

## 2. Who Chopard is

**Company** [Web]
- Swiss luxury **watch and jewellery** maison (also accessories, fragrances, pens, small leather goods, etc.). Legal name: *Le Petit-Fils de L.-U. Chopard & Cie S.A.*
- Founded **1860** by Louis-Ulysse Chopard in Sonvilier, Switzerland. Headquartered in **Geneva** (Meyrin). Movement manufacture (Chopard Manufacture) in **Fleurier**; jewellery production in Pforzheim (Germany) and Geneva. Owns dial maker Metalem and an in-house gold foundry.
- **Family-owned** by the **Scheufele family** since 1963. Co-Presidents: **Caroline Scheufele** (jewellery and women's collections) and **Karl-Friedrich Scheufele** (watches, L.U.C).
- Roughly 75,000 timepieces and 75,000 jewellery pieces per year (Wikipedia; treat as order of magnitude). Sold in 100+ countries through own boutiques, authorized retailers and chopard.com (online sales operate in selected markets; e.g. the US site ships within the 50 states).
- Brand positioning: haute horlogerie + fine and high jewellery; **"Journey to Sustainable Luxury"**; **100% ethical gold since July 2018**. Competes with Cartier, Rolex, Patek Philippe, Audemars Piguet, Omega, Tiffany, Van Cleef & Arpels, Harry Winston.
- Cultural partnerships: Cannes Film Festival (Palme d'Or, red carpet jewellery), Mille Miglia classic car race.

**Customer profile for Snowflake** [Raven]
- Region: EMEA / Switzerland; Enterprise segment. Salesforce industry tag is "Manufacturing & Industrial (Industrial Goods)" (does not fit well). Employee and revenue figures on record (about 727 employees, about $60M revenue) look understated; do not use them to size case volume.
- Capacity customer since FY24 (current contract started 2026-07-08). Small, steady consumption (low single-digit $K per month), forecast to finish under capacity.
- Account team: Samuel Ganem (AE), Gael Charriere (Lead SE). Services Delivery is advising on AI/ML (Euan Newlands).
- Customer-side data stakeholders: Thibauld Parra d'Andert (Head of Data, Integration & IS Development), Manon Charvet (Data Platform Engineer), Jérôme Zanolini and Alejandro Bonell (data team).
- Existing Snowflake use cases: Watchmaking Data Platform, Watchmaking Governance, AI for FTA (trade agreement) analysis of material imports. Lost earlier: Customer 360, Unistore. Tech stack on record: Snowflake, Databricks, BigQuery, Spark, SQL Server, Oracle, PostgreSQL. Current interest areas: Openflow, Snowflake Postgres, AI/ML.
- **Gap**: Raven found **no** prior opportunity, use case or meeting note on customer service / Salesforce Cases. This project is new scope. Upcoming "Global review and Plan for 2027" meeting on 2026-12-10 is a natural moment to position it. Whether Chopard runs Salesforce Service Cloud was not confirmed in Raven; the customer call states cases live in Salesforce.

---

## 3. Product universe (what customers ask about)

All from chopard.com unless noted [Web].

**Watches** (women's, men's, unisex)
- **Happy Sport** (first luxury watch collected by women, floating diamonds, steel/gold; refs like `278559-3003`, `278602-3002`)
- **Happy Diamonds** (since 1976, free-moving diamonds between sapphire crystals; watches and jewellery)
- **Alpine Eagle** (steel/titanium sport-luxury; e.g. Alpine Eagle 41 `298600-3001`/`-3002`/`-3005`, Alpine Eagle 36 `298601-3001`/`-3002`, Alpine Eagle XL Chrono `298609-3004`; Cadence 8HF)
- **L.U.C** (in-house manufacture, Fleurier; COSC chronometer, Poinçon de Genève, Fleurier Quality Foundation certified; complications such as L.U.C Full Strike minute repeater)
- **Mille Miglia** (racing chronographs, e.g. `168511-3036`, `168589-3002`), **L'Heure du Diamant**, **Imperiale**
- Exceptional watches: grand complications, Métiers d'art, Beehive Table Clock, TIMEFORART, The Mystery Nut

**Jewellery**: Happy Hearts, Ice Cube, Happy Diamonds, L'Heure du Diamant, Precious Lace; rings, necklaces and pendants, bracelets, earrings, wedding and engagement rings (e.g. True Love); **High Jewellery** (Red Carpet, Animal World, Garden of Kalahari, Queen of Kalahari, Caroline's Dreams, Insofu).

**Accessories and lifestyle**: bags, small leather goods, fragrances (Haute Parfumerie), sunglasses, scarves, cufflinks, pens, clocks, baby gifts.

**Reference number formats** (use for the engineered "question subject" field):
- Watches: `NNNNNN-NNNN`, e.g. `298600-3001`, `278559-3003`, `168589-3002`. First 6 digits = model/family, last 4 = case/dial/strap variant.
- Jewellery: `NNANNN-NNNN`, e.g. `82A611-0000`, `82A616-5000`, `82A086-5800`, `82A024-9000` (web shows these prefixed with `@`).
- Every piece has a **serial number** recorded in Chopard archives, and an **official Certificate of Origin and Guarantee** listing the reference and serial numbers and the retailer.
- **[Assumption]** Price band: entry accessories/jewellery from low hundreds to a few thousand EUR/USD/CHF; core steel watches roughly 10K to 25K; complications and high jewellery well beyond. Keep synthetic prices consistent with these bands.

---

## 4. Policies and facts that answers must be consistent with [Web]

Synthetic agent replies should be factually consistent with the following. These are drawn from the US site; other regions will differ (see assumptions in section 6).

**Warranty**
- International guarantee: **24 months** from original purchase at an authorized dealer for manufacturing defects (watches and jewellery), after confirmation by Chopard technicians. **12 months** on repairs. Optional extension to **5 years** via online registration (watches and jewellery purchased after 2020-07-01 and still under original warranty).
- Not covered: normal wear and tear, accidents, improper use. Happy Diamonds that fall, stop spinning or move differently are **not** considered a manufacturing defect.
- Lost certificate/warranty card: it is issued only once; a **Certificate of Authenticity** can be obtained (item goes to Geneva HQ for identification; flat fee).

**Service and repair**
- Only Chopard service centres can service/repair. Customers go via a boutique/authorized retailer or ship directly using the **Service Request Form** (proof of purchase/warranty copy required; email is preferred contact method). Vintage and complicated watches take longer to estimate and repair. Quotes depend on model, complexity, damage and service items.
- Dropped watch still running: no need to send in unless timekeeping is off after about two weeks. Misting under crystal: usually temporary condensation; consult service centre if persistent.
- Care advice: avoid magnets, rinse after sea water, do not operate crown/pushers under water, avoid chemicals/perfume/extreme temperatures. Happy Diamonds jewellery is water-friendly but avoid alcohol-based products and chemicals.
- Group-level after-sales has separate staff and service areas for high-end timepieces, high-jewellery watches and jewellery (Europa Star interview with the Group Customer Service Manager).
- Valuation / replacement value or insurance certificate: via retailer to Geneva HQ, for a fee. Authenticity checks (counterfeit/stolen suspicion): workshop examination, for a fee.

**Orders and delivery (chopard.com, US example)**
- In-stock orders processed within **48 hours (2 business days)** Mon-Fri; complimentary FedEx Overnight (fragrances ship ground); next-business-day arrival after shipping email; adult 21+ signature required; no P.O. boxes/APO; ships within US only; state sales tax applies; gift wrap and gift message options; back-in-stock notification for up to three months; order tracking page and email notifications.
- Holiday cut-off messaging (e.g. order by Dec 23, 12PM EST for Christmas delivery) and extended holiday returns. Expect seasonal volume spikes (Q4 gifting, Valentine's, Mother's Day, Lunar New Year, Cannes in May, Watches and Wonders in spring).

**Returns and exchanges**
- Online purchases: **30 days from delivery** for exchange or full refund in original, saleable condition with invoice, all packaging and certificates (missing certificate: **$250** replacement cost in the US). Customer must first obtain an **RMA number** and Return Form from customer service (email or phone). Insured, tracked shipping recommended; Chopard is not liable for lost/stolen returns. Boutique returns of online purchases: exchange or store credit only. Online purchases cannot be returned to third-party authorized resellers.

**Contact surfaces**: web "Contact us" form with subject types (Product information, Question related to an online order, Return of online order, After Sales Service, Press and PR, Privacy, Boutique appointment, Product safety, Others) and fields (order number, reference number, serial number, boutique, country); phone (US customer service in Coral Gables, FL, weekdays 9-5 ET; international HQ Meyrin-Geneva); boutique appointments; Asian channels such as WeChat and Hong Kong after-sales (the Hong Kong service centre line quotes 1-2 working days for inspection, appointment required for warranty service) [Web, third-party source; treat as indicative].

---

## 5. Case taxonomy for synthetic data

Top-level intents and shares come from **Chopard's own early analysis** (estimated share of inbound questions, "% estimé") [Customer analysis]. The "Other" bucket (7%) is broken down by us into sub-intents **[Assumption]** so the dataset still covers after-sales, order and returns scenarios; tune the sub-split once real data is profiled.

| Intent (engineered field) | % of cases | Typical subject | What the customer asks / what the agent needs |
|---|---|---|---|
| Price requests | 30% | Product ref (or description) | "How much is the Alpine Eagle 41?", price in local currency, price of a specific size/strap/stone setting, price difference between variants. Needs: trusted **price list by market/currency** |
| Product availability | 25% | Product ref | In stock? Which boutique/retailer has it? Lead time, waitlist/back-in-stock, limited editions. Needs: **stock by boutique / warehouse** and allocation rules |
| Product specifications | 20% | Product ref | Case size, materials (ethical gold, titanium, steel), movement (automatic/quartz/Cadence 8HF), water resistance, power reserve, bracelet/strap options, stone weight. Needs: **product master data** |
| Additional photos / visuals | 10% | Product ref | Extra photos, wrist shots, video, size comparison, real-life visuals before buying (very common on WeChat/WhatsApp). Needs: **digital asset library** access |
| Customization / special order | 8% | Product ref | Engraving, strap changes, custom stone/setting, ring size, special-order or made-to-measure requests. Needs: feasibility rules, lead times, quote |
| **Other** | **7%** | | Split below |

**Breakdown of "Other" (7% of total)** [Assumption]

| Sub-intent | % of total | % of Other | Typical subject | Examples |
|---|---|---|---|---|
| After-sales: repair / service request | 2.0% | 29% | Ref + serial | Service quote, turnaround, where to send, battery, resizing, polishing, stopped watch, misting crystal, loose diamond |
| After-sales: warranty | 1.0% | 14% | Ref + serial | Is it covered, 5-year extension registration, lost certificate/card |
| Order status and delivery | 1.0% | 14% | Order number | Where is my order, delay, change address, customs, signature |
| Returns / exchanges / refunds | 0.8% | 11% | Order number + ref | RMA request, return window, store credit vs refund, damaged on arrival |
| Authenticity and valuation | 0.6% | 9% | Ref + serial | Verify inherited/second-hand piece, insurance valuation, certificate of authenticity |
| Care and usage | 0.5% | 7% | Ref | Winding, date setting, water exposure, cleaning, Happy Diamonds movement |
| Boutique / appointment / client services | 0.5% | 7% | Boutique | Book appointment, find boutique, private viewing |
| Complaints and escalations | 0.4% | 6% | Any | Repair delay, dissatisfied with outcome, public/social complaint |
| Privacy, press, product safety | 0.2% | 3% | n/a | Data access/erasure request, PR enquiry, allergic reaction |
| **Total** | **7.0%** | **100%** | | |

Implications for builders:
- About **93% of volume is pre-purchase / product-enquiry** (price, availability, specs, visuals, customization); after-sales, orders and returns are a small tail. The solution value is mostly in fast, trusted answers to product questions, not policy lookups (section 4 still applies to the tail).
- Most intents depend on **structured trusted data** (price lists, stock, product master, asset library) rather than free-text knowledge, so synthetic cases must be answerable from a companion product/price/stock dataset.
- Many cases are **multi-intent** in one message (e.g. price + availability + photos); generate a primary intent and optionally a secondary intent.
- Product-enquiry cases are likely higher volume but quicker to resolve when data is at hand, so SLA breaches there come from data lookup and routing delays; tail intents (repair, authenticity, complaints) breach for process reasons.

The engineered **question subject** (not to be confused with the Salesforce `Subject` text column) is almost always a product reference number held in `Product_Reference__c` (sometimes only a free-text description or a photo; the engineered extraction should sometimes be ambiguous or missing, e.g. "my Happy Sport with the pink dial").

---

## 6. Guidance for generating synthetic Salesforce Cases and conversations

**Core design**
- One **Case** with 1 to N **messages** (conversation history: customer, agent, internal note). Generate cases closed, open and breached, so SLA analytics have real signal.
- Timestamps must obey business hours per region and weekends (boutique-run channels such as in person are logged with a delay).
- Reuse a **realistic product catalogue** (a few dozen refs from the families above, with serial numbers `NNNNNNNN`-style, purchase date, retailer, warranty end date) and a small **order table** (order number, status, carrier, ship/delivery dates) so cases can reference verifiable facts.

**Source schema: `CASE` table (50,965 rows for 2026; see `CASE-PROFILE.md` for null rates, distributions and data issues; Salesforce export, all columns VARCHAR, timestamps and numbers stored as text)** [Customer data shape]. Synthetic data must match this exact shape (quoted, case-sensitive column names) so downstream pipelines work unchanged. **Synthetic data is not constrained by the data gaps in the real data** (null rates, messy values): generate complete, clean values where the solution benefits, and track the real gaps in the data gaps register in `CASE-PROFILE.md` so we can advise the customer on missing data that is critical.

```sql
create or replace TABLE CASE (
  "Subject" VARCHAR(255), "Description" VARCHAR(32000),
  "Boutique_for_Appointment__c" VARCHAR(255), "CaseNumber" VARCHAR(255),
  "OwnerId" VARCHAR(255), "Boutique_Name__c" VARCHAR(255),
  "PreferredLanguage__c" VARCHAR(255), "Subsidiary__c" VARCHAR(255),
  "ContactId" VARCHAR(255), "AccountId" VARCHAR(255), "Account_Address__c" VARCHAR(255),
  "Case_Country__c" VARCHAR(255), "Type" VARCHAR(255), "Origin" VARCHAR(255),
  "Status" VARCHAR(255), "First_Update_On__c" VARCHAR(255), "CreatedDate" VARCHAR(255),
  "ClosedDate" VARCHAR(255), "Age__c" VARCHAR(255), "Pending_Customer_days__c" VARCHAR(255),
  "Item_Serial_Number__c" VARCHAR(255), "ContactEmail" VARCHAR(255),
  "Product_Reference__c" VARCHAR(255)
);
```

Field guide, mapping to the taxonomy and SLA logic (value formats marked **[Assumption]** must be confirmed against a real extract):

| Column | Meaning and how to synthesize it | Taxonomy / SLA role |
|---|---|---|
| `CaseNumber` | Unique, primary key [CASE-PROFILE]; **[Assumption]** 8-digit zero-padded Salesforce auto-number increasing with `CreatedDate` | Key |
| `Subject` | Short free-text title; 16.9% empty [CASE-PROFILE]; often in the customer's language; includes spam/marketing text (e.g. Russian, German promotions) on Closed-Irrelevant cases | Input for intent classification |
| `Description` | Full first customer message, up to ~32K chars; 3.5% empty [CASE-PROFILE]; includes spam on Closed-Irrelevant cases. Later conversation turns come from the separate conversation-history table (not yet ingested) | **Primary input for engineered `intent` and `product_ref` extraction** |
| `Type` | **Categorisation code**, not a true intent; 16 distinct codes. Top: `AS` 49%, `SP` 19%, `BA` 10%, `PI` 9%, rest ~13% (incl. `OT`) [CASE-PROFILE]. `AS` = after-sales and `PI` = product info per the customer; `SP`, `BA`, `OT` and the other codes are unconfirmed. Coarser than, and distributed differently from, the engineered intent in section 5 (`AS` at 49% vs Chopard's ~93% pre-sales estimate), so do not derive intent from it | Weak label to compare against engineered intent |
| `Origin` | 54 distinct values mixing **channels** (Boutique Visit ~40%, Email ~21%, WeChat, ...) and **locale codes** (`en-us`, `ja-jp`, `zh-mo`); always filled [CASE-PROFILE]. Generate raw messy values and a cleaned `channel` + `locale` | Channel mix (section 6) |
| `Status` | Closed 65%, Closed-Irrelevant 21% (spam), New 13%, Pending/In Progress under 1% [CASE-PROFILE]. Always filled | SLA state |
| `CreatedDate` | Text in `MM/DD/YYYY HH24:MI:SS.FF6`, e.g. `10/07/2026 03:27:26.000000` = 7 October 2026 [CASE-PROFILE]; time zone unknown. Always filled; range 2025-11-12 to 2026-11-13 | SLA start |
| `First_Update_On__c` | Same text format as `CreatedDate`; first agent update; completeness not in the profile | First-response time |
| `ClosedDate` | Same text format as `CreatedDate`; null for exactly the open statuses (New, Pending, In Progress), 13.7% null [CASE-PROFILE]; never earlier than `CreatedDate` | SLA end; resolution time = `ClosedDate` - `CreatedDate` (parse with `TRY_TO_TIMESTAMP`) |
| `Age__c` | Decimal text such as `"99.0"`, always filled [CASE-PROFILE]; unit and computation unconfirmed (**[Assumption]** days) | SLA monitoring; keep consistent with the timestamps |
| `Pending_Customer_days__c` | Decimal text; 98% empty; contains `-1.0` values of unknown meaning [CASE-PROFILE] | Explains breaches not caused by agents; rare |
| `OwnerId` | Salesforce-generated **18-char ID**, user prefix `005`, e.g. `005TE00000CluMPYAZ`; always filled; **647 distinct owners** [CASE-PROFILE] | Workload and routing analysis |
| `ContactId` | Salesforce-generated 18-char ID (prefix `003`); 20.0% empty [CASE-PROFILE] | Customer identity (synthetic only) |
| `AccountId` | Salesforce-generated 18-char ID (prefix `001`); 19.9% empty [CASE-PROFILE] | Customer identity |
| `ContactEmail` | **100% empty** in the 2026 data [CASE-PROFILE]; populate with fictitious values in synthetic data (a tracked data gap, see `CASE-PROFILE.md`) | n/a |
| `Account_Address__c` | **100% empty** in the 2026 data [CASE-PROFILE]; populate with fictitious values in synthetic data (a tracked data gap, see `CASE-PROFILE.md`) | n/a |
| `Case_Country__c` | 2-char ISO code (e.g. `CH`, `JP`, `CN`), 117 distinct countries, **62.2% empty** [CASE-PROFILE] | Global country (section 1) |
| `Subsidiary__c` | Chopard regional entity as a **2-digit numeric code** (e.g. `01`, `22`) [Customer confirmed format]; completeness not in the profile; code-to-entity mapping unknown, so generate a small fixed code set (~10 to 15 codes) and keep country-to-subsidiary consistent | Drives templates, price list/currency, policy |
| `PreferredLanguage__c` | Locale-style codes (`en_US`, `ja`, `fr`, `de`, `zh_CN`, ...), 15 distinct values, **47.3% empty** [CASE-PROFILE] | Response-template language; `Description` should usually match |
| `Boutique_Name__c` | Despite the name, holds a **boutique Account ID** (`001...`, same format as `AccountId`), 42.8% empty [CASE-PROFILE]; boutiques are Salesforce accounts, so generate a small boutique-account table to resolve names | Availability / boutique-run channel cases |
| `Boutique_for_Appointment__c` | 88.5% empty [CASE-PROFILE]; boutique requested for an appointment (format likely the same as `Boutique_Name__c`, unconfirmed) | Appointment and availability intents |
| `Product_Reference__c` | **87.1% empty** [CASE-PROFILE]; when filled it is messy free text (`##`, invisible formatting characters before `FW17`, full-width Japanese characters), not clean `NNNNNN-NNNN` refs. The engineered **question subject** must usually be extracted from `Subject`/`Description` | Subject label |
| `Item_Serial_Number__c` | **98.4% empty** [CASE-PROFILE]; messy free text when filled; mostly on after-sales cases | Distinguishes after-sales from pre-purchase |

Engineered columns to be derived (not in the source table): `intent` and optional `secondary_intent` (section 5), `product_ref_extracted`, `response_time_hours` (`First_Update_On__c` - `CreatedDate`), `resolution_time_hours`, `sla_48h_breached`, `template_id_used`.

Consistency rules for synthetic rows:
- `CreatedDate` <= `First_Update_On__c` <= `ClosedDate`; open cases have null `ClosedDate`; `Status` must agree with `ClosedDate`.
- `Pending_Customer_days__c` <= `Age__c`.
- `Case_Country__c` (ISO-2), `Subsidiary__c` (2-digit code), `PreferredLanguage__c`, currency in `Description`/replies, and `Boutique_Name__c` must be mutually plausible (e.g. a Hong Kong case: country `HK`, the matching 2-digit subsidiary code, Chinese or English, HKD, WeChat/WhatsApp).
- Pre-sales intents (price, availability, specs, photos, customization): `Item_Serial_Number__c` null, `Product_Reference__c` populated (clean) and consistent with the product named in `Description` (a configurable share may be left blank to demonstrate extraction); after-sales intents: serial present.
- `Origin` = Boutique/in person cases carry `Boutique_Name__c`; web-form cases mimic the contact form fields (subject type, ref number, boutique).
- All IDs, emails, names and addresses are fictitious.

**Channel mix [Assumption, tune later]**: Email ~45%, web form ~15%, WhatsApp ~15%, WeChat ~10% (concentrated in Greater China), in-person/boutique logged ~10%, phone ~5%. WeChat and WhatsApp threads are short, informal, multi-turn and often contain photos or voice notes (represent as `[image]` / `[voice note]` placeholders).

**Country and language mix [Assumption]**: Chopard sells globally with localized sites (US, UK, France, Germany, Italy, Spain, Switzerland FR/DE/IT, Monaco, Middle East incl. Arabic, Russia, Greater China, Hong Kong, Japan, Korea, Singapore, India, Australia, others). Generate case text in English, French, German, Italian, Spanish, Simplified/Traditional Chinese, Japanese, Korean and Arabic, weighted to match country. Currency, date format, address format and policy specifics must follow the country (e.g. US 30-day online return with RMA; EU consumer-rights wording differs, and online sales are not available in every market).

**Agent responses**
- Replies should often be built from **regional/language templates** (greeting, empathy line, answer block, next steps, sign-off, boutique signature) with light personalization; roughly half of FAQ-type cases should match a "go-to FAQ response" nearly verbatim, while complex cases (repair estimates, complaints) are free-form.
- Include realistic inefficiencies that explain why SLA is missed today: waiting on data from another system (order or repair status in a separate tool), agent searching for the right product reference, back-and-forth clarification (missing serial/order number), translation or template lookup delay, hand-off between teams (online orders vs after-sales vs boutique), repair-centre status delays, and reopened cases.

**SLA realism [Assumption, tune to customer's real numbers]**
- Overall: majority of cases closed within 48h, with a meaningful tail breaching (e.g. 20 to 30% overall). Product-enquiry intents (price, availability, specs, visuals) breach mainly due to data lookup, stock confirmation with boutiques, or routing delays; repair, authenticity and complaint intents breach at much higher rates. Median time-to-resolution of roughly 20 to 30h for simple intents (price, specs), longer for availability (needs boutique confirmation) and customization, multi-day for repair quotes and authenticity checks.
- Weekend, holiday and cross-time-zone effects (Geneva HQ vs Asia/US) should visibly delay first response.
- Target state for evaluation: show how intent classification, product-ref extraction, trusted-data retrieval and template-grounded drafting would pull simple intents well under 24h.

**Example synthetic case seeds** (the first five reflect the dominant pre-purchase intents; the rest are the after-sales / order tail)
- *Price + availability (UK, email, EN)*: "What is the price of the Alpine Eagle 41 `298600-3001` and is it available in London this week?" Agent needs price list (GBP) and boutique stock.
- *Specs (Germany, web form, DE)*: asks case diameter, water resistance and power reserve of Alpine Eagle 36 `298601-3002`.
- *Photos (China, WeChat, ZH)*: asks for wrist shots and a video of Happy Sport `278559-3003` on a small wrist; agent shares assets from the library.
- *Customization (UAE, WhatsApp, AR/EN)*: asks to engrave a message on a Happy Hearts ring and resize before a wedding date; agent confirms feasibility, lead time, quote.
- *Price request, no ref (US, email, EN)*: "How much is the pink Happy Sport on your site?" Extraction of the product ref is ambiguous.
- *Order status (US, email, EN)*: "I ordered a Happy Hearts ring (82A086-5800) on Dec 12 as a Christmas gift and have not received a shipping notice." Owner replies with order status, FedEx tracking, delivery ETA, adult signature reminder. Closed in hours.
- *Warranty / repair (France, WhatsApp, FR)*: Alpine Eagle 41 (`298600-3001`) loses time after 14 months; customer sends photo of warranty card; agent explains the 24-month guarantee, Service Request Form and drop-off at the boutique; repair status follow-ups over several days (likely > 48h overall unless the case is closed at "instructions given").
- *Returns (US, web form, EN)*: wants to return a gifted ring on day 27 without the certificate; agent explains RMA, 30-day window, and the $250 missing-certificate charge.
- *Authenticity (UK, email, EN)*: inherited Mille Miglia (`168589-3002`) with no papers; agent explains Certificate of Authenticity route via retailer to Geneva and the fee; long cycle time.
- *Care (Germany, email, DE)*: Happy Diamonds pendant diamonds no longer spin after a fall; agent cites the policy that diamond movement is not a manufacturing defect and offers a service check.

**Do / don't**
- Do keep pricing, policies and product facts consistent with sections 3 and 4; mark any invented value (serial numbers, order numbers, names, employee IDs) as synthetic.
- Do generate multi-turn conversations where the first customer message often lacks the key identifier (reference, serial, order number).
- Don't use real customer PII; generate fictitious names, emails and phone numbers.
- Don't claim confirmed Chopard internal numbers (volumes, SLA breach rate, channel mix) for the assumptions above. These are placeholders until real profiled data replaces them.

---

## 7. Open questions to confirm with Chopard

- ANSWERED: whether timestamp text is `DD/MM/YYYY` or `MM/DD/YYYY`: it is `MM/DD/YYYY HH24:MI:SS.FF6` (month first). Time zone is still open.
- ANSWERED (partly): how `Product_Reference__c` and `Item_Serial_Number__c` are populated and how often blank: 87.1% and 98.4% empty, messy free text when filled. Agent-entered vs automatic is still open.
- ANSWERED (partly): value list for `Status`: Closed, Closed-Irrelevant, New, and a few Pending/In Progress statuses (under 1%). Exact names of the Pending/In Progress statuses still open.
- ANSWERED (partly): value list for `Origin`: 54 values mixing channels (Boutique Visit, Email, WeChat, ...) and locale codes (`en-us`, `ja-jp`, `zh-mo`). Full list and mapping still open.
- ANSWERED (partly): meaning of `Type` codes: 16 codes, `AS` = after-sales, `PI` = product info, `OT` = other/unknown (customer), with top shares AS 49%, SP 19%, BA 10%, PI 9%. Meaning of `SP`, `BA` and the other 12 codes is still open.
- OPEN: the `Subsidiary__c` code-to-entity mapping and its completeness.
- OPEN: unit and calculation of `Age__c` (decimal text like `"99.0"`; days vs hours) and the meaning of `Pending_Customer_days__c = -1.0`.
- OPEN: completeness and distribution of `First_Update_On__c`.
- OPEN: why `Type` (AS 49%) differs so much from Chopard's own intent analysis (~93% pre-sales); how agents code cases; whether `Closed-Irrelevant` (21%, spam) should be excluded from SLA reporting.
- OPEN: why `Account_Address__c` and `ContactEmail` are 100% empty (extraction omission or masking?) and whether `Boutique_Name__c` should be joined to boutique account names.
- OPEN: Salesforce org setup (Service Cloud? Email-to-Case? Messaging for WhatsApp/WeChat? record types, queues) and the real case schema and picklists.
- OPEN: Real volumes by country, channel and intent; current SLA attainment and breach reasons; definition of "resolved" (closed vs first reply).
- OPEN: Where order, repair/service-centre, product-master and warranty data live (and whether Snowflake already holds them via the Watchmaking Data Platform).
- OPEN: Source and format of the response templates and FAQ responses (Salesforce Knowledge, documents, spreadsheet) and the languages covered.
- OPEN: Regional policy differences (returns, warranty, shipping) outside the US.
- OPEN: Data privacy constraints (Swiss FADP/GDPR) on conversation history ingestion and use with LLMs.
