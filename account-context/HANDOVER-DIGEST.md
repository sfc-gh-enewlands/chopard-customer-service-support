# Handover digest

Structured extract of `Chopard - Customer Care Handover.html` (prepared 30 Nov 2026, covers Jul to Oct 2026, last log entry 27 Oct 2026). The handover is meeting notes and ideas, **not authoritative**. Each item is checked against `datashape-context/`.

## 1. What the handover adds

### Agreed direction [Handover]
- **First PoC: email template prefill for Product Information**, about 4,000 cases. The tool fills Sandrine's existing answer templates from the case and the available knowledge (a price list, documentation). Sandrine reviews, edits and sends every draft. **This is explicitly not a chatbot.**
- Likely roadmap: (1) prefill for Product Information, then (2) expand prefill to other categories, then (3) a flexible internal chatbot for the Geneva team. Step 3 could come before step 2, but that is less likely. Client-facing agents and chatbots stay long-term ideas.
- **After-sales is out of scope**, because answering it depends on other teams.
- Proposed success criteria: how much Sandrine edits the drafts, and time saved per case.

### Who uses it and how they work [Handover]
- The core users are a **very small Geneva team**. Sandrine handles about 4k cases a year (25 years at Chopard; templates, FAQ, triage). Stanislas spends most of his day on the phone (high-value sales, after-sales, product safety, privacy).
- Geneva is the **catch-all for every market without a local team**: all Russian-speaking markets, India, Pakistan, South Africa, Nigeria, all of North Africa, the Middle East, and others. **The Middle East is where the <48h target is hardest to meet.**
- Handling is fully manual in Salesforce, and updates are pushed back to Salesforce by hand.
- Web forms are often incomplete or filed under the wrong queue or topic, so Sandrine re-triages them.
- The **"Other" category goes unanswered for lack of time**. Standard replies could cover it.
- One customer can have several open cases at once, and Sandrine checks for this by hand.

### Knowledge sources [Handover]
- Sandrine's answer templates (in use since 2019, **same wording as the website FAQ**), stored in Salesforce as template metadata.
- A picture repository, the website, a **price list** (available now), and internal documentation (not yet inventoried).

### Systems and platform [Handover]
- Salesforce holds the cases, **about 400k in total**. Its data model has 98 fields and relationships; the key objects are **Case, Comments, Emails, Templates**. Still to add: Project, Account/Client, Opportunity, Orders (with lines and shipping), Belongings.
- Genesys is used for telephony. **Phone calls are not logged in Salesforce.**
- Snowflake: one account with DEV/TEST/UAT/PROD environments, **medallion BRZ/SLV/GLD schemas**, Azure AD SSO, and Power BI on direct query.
- **Main blocker**: the route for getting Salesforce data into Snowflake is not confirmed.
- **How users will consume the tool is undecided**: Agent / CoWork, Streamlit / custom front end, or writing back into Salesforce. Whatever is chosen has to fit how Sandrine already works in Salesforce.

### Engagement [Handover]
- Active T&M SA engagement (Chopard-648322_T_M). This use case grew out of the FTA extraction use case but is a separate workstream.
- **Team enablement** is a stated goal of the IT Director (Sylvie): upskill Chopard's team rather than hand over a black box. Manon (Data Engineer) should be involved hands-on.
- Visium (partner, Alejandro Bonell) is the main technical counterpart and the likely PoC builder.
- Health is green; the phase is discovery moving to PoC planning.

### People added by the handover
Anne-Elise Blanchet (Global Head of E-commerce, business sponsor), Sandrine Kvicinsky and Stanislas Rautureau (Geneva customer care), Thomas Lainé (analysed top questions and routing), Sylvie Quandalle (IT Director), Clement Aubertin and Mathilde Argaud (roles not captured). These are real employees: **do not use their names in synthetic data or in demo screens**. Use role labels such as `GVA-CC-01` instead.

## 2. Reconciliation with `datashape-context/`

| Topic | Handover says | Datashape / Profile says | Reading [Inference] |
|---|---|---|---|
| Total volume | About 400k cases in Salesforce | 50,965 cases created in one year (Nov 2025 to Nov 2026) [Profile] | Consistent if the 400k covers about 7 to 8 years of history. Ask what period the 400k covers. |
| Product Information volume | About 4k cases (the PoC set) | `Type = PI` is 9% of 50,965, about 4.6k [Profile] | **Strong match.** The PoC set is probably `Type = PI` cases for one year. Confirm it is PI and not an engineered intent. |
| Sandrine's load | About 4k cases a year | 647 distinct owners, about 79 cases each on average [Profile] | Owner load is highly skewed. A few Geneva owners carry far more than average, which matters for Team Performance and for synthetic owner distribution. |
| Pre-sales share | Product Information is the high-volume, standard area | Chopard's own analysis: about 93% pre-sales [Datashape]; `Type`: AS 49%, PI 9% [Profile] | The handover backs "product questions dominate" but treats PI as about 4k, so most product questions may sit under other `Type` codes (e.g. `AS`) or be routed outside Geneva. The Type-versus-intent gap stays open. |
| "Other" | Goes unanswered for lack of time | `OT` is one of the 16 `Type` codes [Profile] | A likely SLA-breach and open-backlog driver. Check the age of open `OT` cases. |
| Statuses | New, Pending Customer, Pending Internally | Closed 65%, Closed-Irrelevant 21%, New 13%, Pending/In Progress <1% [Profile] | Gives probable names for the "<1% pending" statuses. The 13% `New` (most open cases) fits "unanswered for lack of time". |
| Channels | Mostly web form and email; boutique visits create cases; phone not logged | Boutique Visit about 40%, Email about 21%, plus locale codes in `Origin` [Profile]. The channel-mix assumption lists phone at 5% [Datashape] | **Conflict.** The profile wins: boutique visits are the largest channel. "Mostly web form" may describe Geneva's own queue only. Web-form cases may appear under locale-code `Origin` values (`en-us`, `ja-jp`), which would explain them. Set phone to about 0% in synthetic data. |
| Geneva markets | Russian-speaking, IN, PK, ZA, NG, North Africa, Middle East, others | 117 countries; country 62% empty [Profile] | Add a "served from Geneva" market group as a dimension. Missing country makes this harder to measure, so derive it from subsidiary, language or locale. |
| Conversation history | Comments and Emails objects exist in Salesforce | Conversation history not yet ingested; critical gap #3 [Profile] | The Salesforce objects to target are `CaseComment` and `EmailMessage` (standard names; confirm). |
| Templates | Since 2019, same as the website FAQ, stored as Salesforce metadata | Templates not available as data; critical gap #4 [Profile] | Source located: Salesforce templates (likely `EmailTemplate`). The website FAQ can serve as a stand-in corpus until they are ingested. |
| Price list | Available | Price list by market/currency needed; critical gap #2 [Profile] | Partially unblocked for the PoC. Stock, specs and visuals still need sources. |
| Customer data | "Should be available in Snowflake soon-ish" (16 Jul) | `ContactEmail` and `Account_Address__c` 100% empty [Profile] | Probably masked or not yet extracted. Same question as the profile. |
| Stakeholders | Data side: Thibauld, Manon, Alejandro (Visium) | Data side also lists Jérôme Zanolini; Alejandro listed as Chopard data team [Datashape] | The handover says Alejandro is **Visium (partner)**. Update the datashape README when it is next edited. |

## 3. New open questions raised by the handover

1. Is the 4k PoC set exactly `Type = PI` for one year, or an engineered "product information" intent?
2. What period does the 400k total cover, and will history be ingested or only recent cases?
3. Which `Origin` values are web-form cases? Does "mostly web form and email" describe Geneva's queue only?
4. Which countries does Geneva serve (a definitive list)? Is that queue identifiable from `OwnerId`, queue or `Subsidiary__c`?
5. For SLA purposes, does the clock pause in "Pending Customer"? Does "Pending Internally" (after-sales waiting on other teams) count against the SLA?
6. Does the SLA measure first response or resolution? The handover says "response target"; the README and KPI say time-to-resolution. **This changes the headline KPI**, so confirm it.
7. How does Sandrine use templates today (Salesforce Lightning email templates? quick text?) and how many are there per language?
8. Does Genesys phone activity need to show in analytics, given that calls are not logged as cases?
