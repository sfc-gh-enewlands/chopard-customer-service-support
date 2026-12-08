# App enrichment plan (from the handover)

How the handover could enrich what we have built and discussed so far. **This is a plan only. Nothing in `case-exploration/frontend` or `case-exploration/backend` has changed.** Every suggestion rests on handover ideas, which are not authoritative, so treat each one as a candidate to confirm with Chopard.

## 1. Where we are

The skeleton React app (Chopard branded, collapsible sidebar) has:

| Sidebar section | Items today |
|---|---|
| Explore | Customer Care Overview, Channels & Regions, Products |
| Performance | Time to Resolution, SLA Breaches, Team Performance |
| Analysis | Case Categorisation |
| Case Support | *Coming soon*, no items yet (titles deliberately not decided) |
| Docs | *Coming soon*, no items yet |
| Manage | Settings |

Brief so far: surface intent and categorisation results across dimensions; Overview shows customer themes and closure performance; the KPI is time-to-resolution against a 48h SLA (aspiration <24h); an agent helper comes later.

## 2. What the handover changes for the deliverable

| # | Handover point | Impact on the app or deliverable | Strength |
|---|---|---|---|
| D1 | The agreed first PoC is **template prefill for Product Information**, not a chatbot, with Sandrine reviewing every draft | The "agent helper" should start as a **draft-review workflow** (case, then prefilled template, then edit, then send or copy), not a chat window. The Case Support section is where it goes. | High: stated as agreed |
| D2 | Consumption is undecided (Agent/CoWork, Streamlit/custom, or Salesforce write-back), and it must fit Sandrine's Salesforce workflow | A custom React app is one of the options under discussion, **not a given**. Position it as (a) the analytics and exploration layer and (b) a prototype review screen whose logic (classification, prefill) sits in Snowflake, so it can also feed Salesforce or CoWork later. Keep the backend API thin and reusable. | High: affects scope |
| D3 | Power BI on direct query already exists | Avoid rebuilding generic BI. The app should show what Power BI cannot easily show: engineered intents, Type versus intent, template coverage, prefill quality and drill-down into cases. Consider exposing gold tables to Power BI too. | Medium |
| D4 | Medallion BRZ/SLV/GLD, DEV/TEST/UAT/PROD, Azure AD SSO | The backend should read gold-layer views with environment-specific config. Plan for Azure AD SSO if hosted (e.g. SPCS behind Snowflake OAuth/SSO). Synthetic data should land in the same BRZ/SLV/GLD shape. | Medium |
| D5 | Team enablement is the IT Director's stated goal; Manon should be hands-on | Prefer plain, documented code and SQL-first logic over clever abstractions. Docs (currently *Coming soon*) becomes part of the deliverable: definitions, data gaps, how-to. | High: stakeholder goal |
| D6 | After-sales is out of scope | Keep after-sales visible in analytics (it drives breaches) but exclude it from Case Support / prefill. | High |
| D7 | Real employees, very small team | Team Performance must not become a ranking of named individuals. Frame it as workload and capacity (queue, owner group, market group) and pseudonymise in demos. | High: sensitivity |
| D8 | Salesforce to Snowflake ingestion is not confirmed | The app must run on **synthetic data first**, with a clean switch to real gold views (see `case-exploration/plans/SYNTHETIC-DATASET-PLAN.md`). | High: blocker |
| D9 | "Response target" wording versus the time-to-resolution KPI | Build both **first-response time** and **time-to-resolution** and make the SLA basis a setting, until Chopard confirms which one the 48h applies to. | High: KPI definition |

## 3. Section-by-section enrichment ideas

Ideas only; no titles or items are being committed. Existing items are listed for reference.

### Explore
- **Customer Care Overview**
  - Add a headline split: **Geneva catch-all markets versus markets with local teams**. The handover puts the SLA pain there, Middle East first.
  - Add an open-backlog tile by status (New / Pending Customer / Pending Internally) and the age of open `OT` ("Other") cases. The handover says these go unanswered.
  - Add a toggle to exclude `Closed-Irrelevant` (spam, 21%) from SLA figures. That is already recommended in the data gaps register.
- **Channels & Regions**
  - Add a "market group" dimension: Geneva-served (Russian-speaking, IN, PK, ZA, NG, North Africa, Middle East, …), local team, unknown.
  - Show the `Origin` split into a clean channel and locale, with a note that phone (Genesys) is not logged, so phone demand is invisible.
  - Show language mix for Geneva-served markets (drives template language coverage).
- **Products**
  - For Product Information cases, show coverage of the price list: share of cases whose product reference is resolvable and priced. This is a direct readiness metric for the PoC.

### Performance
- **Time to Resolution**: show first response and resolution side by side (D9). Break it down by status path (time in Pending Customer versus Pending Internally) once status history exists. Keep the SLA basis configurable.
- **SLA Breaches**: show breach drivers that match the handover's pain points: Geneva-routed, Middle East, after-sales (dependency on other teams), misfiled web forms, "Other" left unanswered, and multiple open cases for the same customer.
- **Team Performance**: show workload concentration (the Geneva team handles thousands of cases a year against an average of about 79 per owner) and capacity pressure, presented per queue or group, not per person (D7).

### Analysis
- **Case Categorisation**
  - Compare `Type` codes with engineered intent. The profile already flags this gap, and the handover adds that web forms are misfiled.
  - Add a **misrouting / re-triage** view: cases whose engineered intent disagrees with the topic chosen on the web form.
  - Add a **Product Information deep-dive**, the PoC population: sub-topics (price, availability, specs, photos, customization) mapped to the existing templates, which is one of the open handover actions.
  - Add **template coverage**: share of cases per category that an existing template could answer. This sizes step 2 of the roadmap (expanding prefill to other categories).

### Case Support (currently *Coming soon*, titles undecided)
The handover gives the likely order of capabilities, which can guide this section later without naming items now:
1. A review queue for **prefilled drafts for Product Information cases**: case, detected intent and product, chosen template, filled draft, edit, approve, then copy or send (or write back to Salesforce, per D2).
2. The same flow extended to further categories, guided by template coverage from Analysis.
3. A flexible internal assistant (chat) grounded on templates, price list and documentation.
4. Client-facing agents stay out of scope.

Built-in measurement that supports the proposed success criteria: **edit distance between draft and sent text**, time from opening to sending, and acceptance rate per template and intent.

### Docs (currently *Coming soon*)
Candidates: metric definitions (first response, resolution, SLA basis, spam exclusion), the data gaps register from `CASE-PROFILE.md`, the knowledge-source inventory (templates, FAQ, price list, picture repository, documentation), and enablement notes for the Chopard team.

### Manage → Settings
Candidates: SLA basis (first response or resolution), threshold (48h; 24h aspiration), spam exclusion default, business-hours versus calendar-hours clock, and a data source switch (synthetic or real).

## 4. Effect on the backend (not built)

No backend changes now. When it is built, the handover suggests:
- Read-only queries against **gold** views first; a separate, audited write path only if draft approval or Salesforce write-back is chosen.
- The logic sits in Snowflake (classification, product extraction, template selection, prefill via Cortex), so it is reusable from React, Streamlit, CoWork or Salesforce (D2).
- An environment config for DEV/TEST/UAT/PROD and the synthetic/real switch (D4, D8).

## 5. Decisions needed before building on this

1. Does the 48h SLA apply to first response or to resolution? (D9)
2. Is the React app the agreed consumption surface for case support, or is it analytics only while Sandrine stays in Salesforce? (D2)
3. Confirm the Product Information PoC population (`Type = PI`?) and the template set it maps to.
4. Confirm the list of Geneva-served markets and how to identify the Geneva queue in the data.
5. How should named-individual performance be handled in Team Performance? (D7)
