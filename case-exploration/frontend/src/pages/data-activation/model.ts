import type { MetricFormula } from '../../components/ui/format'
// Business surface, KPIs and the grain hierarchy linking data signals to the KPIs.
// One model drives every view on the Data Activation page.

export type Availability = 'case' | 'salesforce' | 'external' | 'missing' | 'derived'
export type Synthetic = 'yes' | 'partial' | 'no'
export type Grain = 'message' | 'case' | 'customer' | 'employee-day' | 'queue-day' | 'boutique-day' | 'market-day' | 'day'

export const AVAILABILITY: Record<Availability, { label: string; hint: string }> = {
  case: { label: 'In CASE table', hint: 'Available in the Salesforce CASE export today' },
  derived: { label: 'Derivable', hint: 'Computed from available data (dates, text, reference dimensions)' },
  salesforce: { label: 'Salesforce, not ingested', hint: 'Exists in Salesforce (EmailMessage, CaseComment, CaseHistory, LoginHistory) but not yet in Snowflake' },
  external: { label: 'External source', hint: 'Needs a calendar, HR, marketing, product or retail system feed' },
  missing: { label: 'Not captured', hint: 'Not known to be captured anywhere yet; needs a decision with Chopard' },
}

export const GRAINS: { id: Grain; label: string; key: string; examples: string }[] = [
  { id: 'message', label: 'Message', key: 'EmailMessage / messaging entry Id', examples: 'response time per message, answer accuracy, language match, sentiment' },
  { id: 'case', label: 'Case', key: 'Case Id (CaseNumber today)', examples: 'time-to-resolution, first response, turns, clarification, reopen, CSAT response' },
  { id: 'customer', label: 'Customer', key: 'ContactId / AccountId', examples: 'repeat contact, multiple open cases, VIP, lifetime satisfaction' },
  { id: 'employee-day', label: 'Employee-day', key: 'OwnerId + date', examples: 'logged-in hours, cases handled, cases per employee, backlog per employee' },
  { id: 'queue-day', label: 'Team / queue-day', key: 'Queue (Geneva, local team, boutique) + date', examples: 'inbound volume, active staff, backlog, out-of-hours share, spam share' },
  { id: 'boutique-day', label: 'Boutique-day', key: 'Boutique AccountId + date', examples: 'store open/closed, staffing, stock, boutique-visit cases' },
  { id: 'market-day', label: 'Market-day', key: 'Country / subsidiary + date', examples: 'public holidays, festive season, campaigns, launches, price list version' },
  { id: 'day', label: 'Calendar day', key: 'Date', examples: 'day of week, global events, system incidents' },
]

export interface Kpi {
  id: string
  name: string
  /** Plain-text definition (PDF tables, tooltips); when `formula` is set it reads formula + scope. */
  definition: string
  formula?: MetricFormula
  /** Text that follows the formula, e.g. which cases count. */
  scope?: string
  measures: string[]
  target: string
  grain: Grain
  availability: Availability
  synthetic: Synthetic
}

export interface Measure {
  id: string
  name: string
  definition: string
  stats: string
  grain: Grain
  feeds: string[] // KPI ids
  availability: Availability
  source: string
  synthetic: Synthetic
}

export interface Signal {
  id: string
  name: string
  theme: string
  grain: Grain
  feeds: string[] // measure ids
  availability: Availability
  source: string
  synthetic: Synthetic
}

export const KPIS: Kpi[] = [
  {
    id: 'ttr', name: 'Case time-to-resolution', grain: 'case', availability: 'case', synthetic: 'yes',
    formula: { expr: ['Case Closed Date', 'minus', 'Case Created Date'], source: 'Salesforce' },
    scope: 'Genuine closed cases only; cases closed as irrelevant (spam) are excluded.',
    definition: 'Case Closed Date minus Case Created Date (Salesforce). Genuine closed cases only; cases closed as irrelevant (spam) are excluded.',
    measures: ['Median', 'P90', 'Share within 48h (SLA)', 'Share within 24h (ambition)'],
    target: 'Within 48h today; ambition under 24h',
  },
  {
    id: 'csat', name: 'Case customer satisfaction', grain: 'case', availability: 'missing', synthetic: 'no',
    definition: 'Not tracked today. The only signal is an optional NPS survey offered at the end of some interactions. Proposed: an engineered CSAT score from sentiment in the case conversation, checked against NPS where a response exists.',
    measures: ['Engineered CSAT (sentiment)', 'NPS (optional survey)', 'NPS response rate', 'Agreement: sentiment vs NPS'],
    target: 'No reduction from baseline as resolution gets faster',
  },
]

export const MEASURES: Measure[] = [
  { id: 'volume', name: 'Inbound cases per day', definition: 'New genuine cases per queue, market and channel', stats: 'count; vs 28-day baseline', grain: 'queue-day', feeds: ['ttr', 'csat'], availability: 'case', source: 'CASE CreatedDate, Origin, owner queue', synthetic: 'yes' },
  { id: 'backlog', name: 'Open backlog', definition: 'Open cases at the start of each day, and their age', stats: 'count; median and P90 age', grain: 'queue-day', feeds: ['ttr', 'csat'], availability: 'derived', source: 'CASE Created/Closed dates (exact with CaseHistory)', synthetic: 'yes' },
  { id: 'active_staff', name: 'Active customer care staff', definition: 'Staff logged in or on shift per queue per day', stats: 'headcount; logged-in hours', grain: 'queue-day', feeds: ['ttr', 'csat'], availability: 'missing', source: 'Salesforce LoginHistory / Genesys presence / rota', synthetic: 'partial' },
  { id: 'cases_per_employee', name: 'Daily cases per employee', definition: 'New plus worked cases divided by active staff', stats: 'mean; P90 across employees', grain: 'employee-day', feeds: ['ttr', 'csat'], availability: 'missing', source: 'CASE OwnerId + active staff', synthetic: 'partial' },
  { id: 'backlog_per_employee', name: 'Open cases per employee', definition: 'Backlog divided by active staff', stats: 'mean; max', grain: 'employee-day', feeds: ['ttr', 'csat'], availability: 'missing', source: 'Backlog + active staff', synthetic: 'partial' },
  { id: 'first_response', name: 'First response time', definition: 'First agent update minus case creation', stats: 'median; P90; share within 4h', grain: 'case', feeds: ['ttr', 'csat'], availability: 'case', source: 'CASE First_Update_On__c', synthetic: 'yes' },
  { id: 'response_per_message', name: 'Response time per customer message', definition: 'Agent reply time after each inbound customer message', stats: 'median; P90 per case and per day', grain: 'message', feeds: ['csat', 'ttr'], availability: 'salesforce', source: 'EmailMessage, messaging entries', synthetic: 'yes' },
  { id: 'turns', name: 'Turns per case', definition: 'Customer and agent message exchanges before resolution', stats: 'mean; share with more than 3', grain: 'case', feeds: ['ttr', 'csat'], availability: 'salesforce', source: 'EmailMessage, messaging entries', synthetic: 'yes' },
  { id: 'clarification', name: 'Clarification rate', definition: 'Cases where the agent had to ask for a reference, serial or order number', stats: 'share of cases', grain: 'case', feeds: ['ttr', 'csat'], availability: 'salesforce', source: 'Conversation text', synthetic: 'yes' },
  { id: 'pending_customer', name: 'Time waiting on the customer', definition: 'Hours in Pending Customer', stats: 'median; share of TTR', grain: 'case', feeds: ['ttr'], availability: 'salesforce', source: 'CaseHistory (Pending_Customer_days__c is 98% empty)', synthetic: 'yes' },
  { id: 'pending_internal', name: 'Time waiting on other teams', definition: 'Hours waiting on after-sales, workshop, boutique stock checks or logistics', stats: 'median; P90 by team', grain: 'case', feeds: ['ttr', 'csat'], availability: 'salesforce', source: 'CaseHistory, CaseComment', synthetic: 'yes' },
  { id: 'misroute', name: 'Misroute and reassignment rate', definition: 'Cases whose owner or queue changed, or whose web-form topic was wrong', stats: 'share; added hours', grain: 'case', feeds: ['ttr'], availability: 'salesforce', source: 'CaseHistory; web form topic vs intent', synthetic: 'yes' },
  { id: 'fcr', name: 'First-contact resolution', definition: 'Resolved with a single agent reply', stats: 'share of cases', grain: 'case', feeds: ['csat', 'ttr'], availability: 'salesforce', source: 'Conversation', synthetic: 'yes' },
  { id: 'reopen', name: 'Reopen rate', definition: 'Closed cases reopened by the customer', stats: 'share within 14 days', grain: 'case', feeds: ['csat', 'ttr'], availability: 'salesforce', source: 'CaseHistory', synthetic: 'yes' },
  { id: 'accuracy', name: 'Answer accuracy', definition: 'Reply quotes the correct current price, stock, specification and policy', stats: 'share of replies verified', grain: 'message', feeds: ['csat'], availability: 'derived', source: 'Conversation + price list, stock, product master', synthetic: 'yes' },
  { id: 'language_match', name: 'Language match', definition: "Reply in the customer's language with the regional template", stats: 'share of replies', grain: 'message', feeds: ['csat'], availability: 'derived', source: 'Conversation + language detection', synthetic: 'yes' },
  { id: 'out_of_hours', name: 'Out-of-hours arrivals', definition: "Cases arriving outside the owning team's hours, at weekends or on holidays", stats: 'share; added hours', grain: 'queue-day', feeds: ['ttr'], availability: 'derived', source: 'CreatedDate + team calendars', synthetic: 'yes' },
  { id: 'spam_share', name: 'Spam share of inbound', definition: 'Closed-Irrelevant share of inbound', stats: 'share per day', grain: 'queue-day', feeds: ['ttr'], availability: 'case', source: 'CASE Status', synthetic: 'yes' },
  { id: 'intake_quality', name: 'Intake completeness', definition: 'Reference, country and language captured when the case is created', stats: 'share per field', grain: 'case', feeds: ['ttr'], availability: 'case', source: 'CASE fields (87% of refs empty)', synthetic: 'yes' },
  { id: 'sentiment', name: 'Customer sentiment in messages', definition: 'Tone of inbound messages; a leading indicator for CSAT', stats: 'share negative; trend', grain: 'message', feeds: ['csat'], availability: 'derived', source: 'Conversation (LLM classification)', synthetic: 'no' },
]

export const SIGNALS: Signal[] = [
  // Calendar and time
  { id: 'dow', name: 'Day of week', theme: 'Calendar & time', grain: 'day', feeds: ['volume', 'out_of_hours', 'first_response'], availability: 'derived', source: 'CreatedDate', synthetic: 'yes' },
  { id: 'holiday_team', name: "Public holiday (team's country)", theme: 'Calendar & time', grain: 'market-day', feeds: ['active_staff', 'out_of_hours', 'backlog'], availability: 'external', source: 'Public holiday calendar', synthetic: 'yes' },
  { id: 'holiday_customer', name: "Public holiday (customer's country)", theme: 'Calendar & time', grain: 'market-day', feeds: ['volume'], availability: 'external', source: 'Public holiday calendar', synthetic: 'partial' },
  { id: 'closure', name: 'Company closure (Christmas, New Year)', theme: 'Calendar & time', grain: 'queue-day', feeds: ['active_staff', 'backlog'], availability: 'external', source: 'HR calendar', synthetic: 'yes' },
  { id: 'time_of_day', name: 'Time of day and time-zone gap', theme: 'Calendar & time', grain: 'case', feeds: ['out_of_hours', 'first_response', 'response_per_message', 'pending_customer'], availability: 'derived', source: 'CreatedDate + customer and team time zones', synthetic: 'yes' },
  // Seasonality and demand
  { id: 'festive', name: 'Festive seasons (Christmas, Lunar New Year, Valentine’s, Mother’s Day, Ramadan & Eid, Golden Week)', theme: 'Seasonality & demand', grain: 'market-day', feeds: ['volume', 'cases_per_employee'], availability: 'external', source: 'Marketing / retail calendar', synthetic: 'yes' },
  { id: 'brand_events', name: 'Brand events (Watches and Wonders, Cannes, Mille Miglia)', theme: 'Seasonality & demand', grain: 'day', feeds: ['volume'], availability: 'external', source: 'Marketing calendar', synthetic: 'yes' },
  { id: 'campaigns', name: 'Marketing campaigns and newsletters', theme: 'Seasonality & demand', grain: 'market-day', feeds: ['volume'], availability: 'external', source: 'CRM / marketing', synthetic: 'no' },
  { id: 'sales', name: 'Retail and e-commerce sales volume', theme: 'Seasonality & demand', grain: 'market-day', feeds: ['volume'], availability: 'external', source: 'Orders, POS', synthetic: 'partial' },
  { id: 'summer', name: 'Summer lull', theme: 'Seasonality & demand', grain: 'market-day', feeds: ['volume', 'active_staff'], availability: 'derived', source: 'Calendar', synthetic: 'yes' },
  // Product
  { id: 'launch', name: 'New product launch or limited edition', theme: 'Product', grain: 'market-day', feeds: ['volume', 'clarification', 'accuracy'], availability: 'external', source: 'Product master launch dates', synthetic: 'yes' },
  { id: 'price_revision', name: 'Price list revision', theme: 'Product', grain: 'market-day', feeds: ['accuracy'], availability: 'external', source: 'Price list versions', synthetic: 'yes' },
  { id: 'stockout', name: 'Stock-outs and allocation', theme: 'Product', grain: 'boutique-day', feeds: ['pending_internal', 'turns'], availability: 'external', source: 'Stock by boutique', synthetic: 'yes' },
  { id: 'discontinued', name: 'Discontinued references', theme: 'Product', grain: 'case', feeds: ['pending_internal', 'clarification'], availability: 'external', source: 'Product master', synthetic: 'yes' },
  // Retail network
  { id: 'store_open', name: 'New store opening', theme: 'Retail network', grain: 'boutique-day', feeds: ['volume', 'misroute'], availability: 'missing', source: 'Boutique accounts with open dates', synthetic: 'no' },
  { id: 'store_close', name: 'Store closure or temporary closure', theme: 'Retail network', grain: 'boutique-day', feeds: ['volume', 'misroute', 'pending_internal'], availability: 'missing', source: 'Boutique accounts with close dates', synthetic: 'no' },
  { id: 'boutique_staffing', name: 'Boutique staffing', theme: 'Retail network', grain: 'boutique-day', feeds: ['active_staff', 'first_response'], availability: 'missing', source: 'Retail rota', synthetic: 'no' },
  // Workforce
  { id: 'logged_in', name: 'Staff logged in or on shift', theme: 'Workforce', grain: 'employee-day', feeds: ['active_staff', 'cases_per_employee', 'backlog_per_employee'], availability: 'salesforce', source: 'Salesforce LoginHistory, Genesys presence', synthetic: 'partial' },
  { id: 'leave', name: 'Annual leave and sickness', theme: 'Workforce', grain: 'employee-day', feeds: ['active_staff'], availability: 'missing', source: 'HR', synthetic: 'partial' },
  { id: 'tenure', name: 'New joiners and tenure', theme: 'Workforce', grain: 'employee-day', feeds: ['first_response', 'accuracy'], availability: 'missing', source: 'HR', synthetic: 'no' },
  { id: 'languages_on_shift', name: 'Languages covered on shift', theme: 'Workforce', grain: 'queue-day', feeds: ['language_match', 'first_response'], availability: 'missing', source: 'HR skills + rota', synthetic: 'no' },
  { id: 'phone_load', name: 'Phone workload (not logged in Salesforce)', theme: 'Workforce', grain: 'employee-day', feeds: ['active_staff', 'first_response'], availability: 'external', source: 'Genesys', synthetic: 'no' },
  // Intake and channel
  { id: 'channel', name: 'Channel', theme: 'Intake & channel', grain: 'case', feeds: ['first_response', 'turns', 'response_per_message'], availability: 'case', source: 'CASE Origin', synthetic: 'yes' },
  { id: 'webform_change', name: 'Web form changes', theme: 'Intake & channel', grain: 'day', feeds: ['intake_quality', 'misroute', 'clarification'], availability: 'external', source: 'Release log', synthetic: 'yes' },
  { id: 'spam_wave', name: 'Spam waves', theme: 'Intake & channel', grain: 'day', feeds: ['spam_share', 'volume'], availability: 'case', source: 'CASE Status', synthetic: 'yes' },
  { id: 'incident', name: 'System incidents (Salesforce, sync)', theme: 'Intake & channel', grain: 'day', feeds: ['backlog', 'first_response'], availability: 'external', source: 'IT incident log', synthetic: 'yes' },
  // Case content
  { id: 'intent', name: 'Intent and multi-intent', theme: 'Case content', grain: 'case', feeds: ['pending_internal', 'turns', 'fcr'], availability: 'derived', source: 'Description (classification)', synthetic: 'yes' },
  { id: 'identifiers', name: 'Missing product ref / serial / order number', theme: 'Case content', grain: 'case', feeds: ['clarification', 'intake_quality', 'pending_customer'], availability: 'derived', source: 'CASE fields + text extraction', synthetic: 'yes' },
  { id: 'language', name: 'Customer language', theme: 'Case content', grain: 'case', feeds: ['language_match', 'first_response'], availability: 'case', source: 'PreferredLanguage__c (47% empty) + detection', synthetic: 'yes' },
  { id: 'market_group', name: 'Geneva catch-all market', theme: 'Case content', grain: 'case', feeds: ['cases_per_employee', 'first_response'], availability: 'derived', source: 'Country resolution', synthetic: 'yes' },
  { id: 'after_sales', name: 'After-sales dependency', theme: 'Case content', grain: 'case', feeds: ['pending_internal'], availability: 'derived', source: 'Intent', synthetic: 'yes' },
  { id: 'customer_history', name: 'Repeat contact and open cases per customer', theme: 'Case content', grain: 'customer', feeds: ['reopen', 'sentiment', 'backlog'], availability: 'case', source: 'ContactId (20% empty)', synthetic: 'yes' },
  { id: 'vip', name: 'Customer value (VIP, owner of pieces)', theme: 'Case content', grain: 'customer', feeds: ['sentiment', 'fcr'], availability: 'external', source: 'Account, orders, belongings', synthetic: 'partial' },
]

export const THEMES = [...new Set(SIGNALS.map((s) => s.theme))]

// ------------------------------------------------------------------ business surface (customer-provided facts)
export interface Persona {
  id: string
  group: 'Customer care team' | 'Customers'
  title: string
  scope: 'mvp' | 'future'
  text: string
  facts: { label: string; value: string | null }[] // null = for Chopard to complete
}

export const PERSONAS: Persona[] = [
  {
    id: 'geneva', group: 'Customer care team', title: 'Geneva Client Care (Sandrine)', scope: 'mvp',
    text: 'Today the Geneva Client Care team is one person, Sandrine. She resolves the cases for markets without a local team, by hand in Salesforce, using her answer templates. Almost half of her cases are product information questions, most of which need a trusted price or product fact.',
    facts: [
      { label: 'Team size', value: '1 person' },
      { label: 'Cases resolved per year', value: '~4,000' },
      { label: 'Product information share', value: '~45%' },
      { label: 'Product information sub-types', value: 'Price · availability · specifications (size, weight, carat…) · additional photos and customisation' },
      { label: 'Markets covered', value: null },
      { label: 'Languages handled', value: null },
    ],
  },
  {
    id: 'local', group: 'Customer care team', title: 'Local client service teams & boutique staff', scope: 'future',
    text: 'Teams in markets with local client service, and boutique staff who log in-person visits as cases.',
    facts: [{ label: 'Teams and people', value: null }, { label: 'Hand-off rules to Geneva / after-sales', value: null }],
  },
  {
    id: 'prospects', group: 'Customers', title: 'Prospective clients', scope: 'future',
    text: 'Pre-purchase questions on price, availability, specifications, photos and customisation. They benefit from the MVP through faster, accurate answers; serving them directly is a future step.',
    facts: [{ label: 'Most important channels', value: null }],
  },
  {
    id: 'owners', group: 'Customers', title: 'Owners', scope: 'future',
    text: 'After-sales, warranty, authenticity, order and return questions, which depend on workshops, logistics and other teams.',
    facts: [{ label: 'Teams involved', value: null }],
  },
]

// ------------------------------------------------------------------ Snowflake proposal
export const PROPOSALS = [
  {
    id: 'baseline', title: 'Capture baseline KPIs', when: 'Now',
    text: 'Measure time-to-resolution (median, P90, share within 48h and 24h) by case type and market from the Salesforce case data, and collect the existing NPS responses. Every later change is judged against this baseline.',
  },
  {
    id: 'csat', title: 'Explore an engineered CSAT score', when: 'Now, in parallel',
    text: 'Score the sentiment of each case conversation with Snowflake Cortex AI and validate it against the optional NPS answers where they exist. This gives satisfaction coverage for every case, not only those with a survey response.',
  },
  {
    id: 'mvp', title: 'MVP: Product Price Lookup agent', when: 'Short term · priority',
    text: 'An agent that finds the right product and its current price (and core product information) from trusted data, and drafts the answer in Sandrine’s template for her to review and send. It targets price lookup and product information cases, roughly 12% of all cases.',
  },
  {
    id: 'assessment', title: 'Case value assessment', when: 'In parallel with the MVP',
    text: 'Explore the case data to rank case types by the cumulative time saved if accelerated (volume × time per case) against the effort to solve them. The ranking decides which case types to accelerate next.',
  },
]

export const HORIZONS = [
  { id: 'short', label: 'Short term', title: 'Product lookup', text: 'Baseline KPIs, engineered CSAT exploration, and the Product Price Lookup agent for Sandrine.' },
  { id: 'medium', label: 'Medium term', title: 'Accelerate more case types', text: 'Extend assisted resolution to the next case types ranked by the case value assessment.' },
  { id: 'long', label: 'Long term', title: 'Understand and anticipate', text: 'A signals system that explains why the KPIs move, and why satisfaction rises or falls, unlocking more proactive service. The grain hierarchy is the starting idea list for this path.' },
]

/** Nodes connected to a node across the three tiers. */
export function related(id: string | null): Set<string> {
  if (!id) return new Set()
  const out = new Set([id])
  const kpi = KPIS.find((k) => k.id === id)
  const m = MEASURES.find((x) => x.id === id)
  const s = SIGNALS.find((x) => x.id === id)
  if (kpi) {
    MEASURES.filter((x) => x.feeds.includes(id)).forEach((x) => {
      out.add(x.id)
      SIGNALS.filter((y) => y.feeds.includes(x.id)).forEach((y) => out.add(y.id))
    })
  }
  if (m) {
    m.feeds.forEach((k) => out.add(k))
    SIGNALS.filter((y) => y.feeds.includes(m.id)).forEach((y) => out.add(y.id))
  }
  if (s) {
    s.feeds.forEach((mid) => {
      out.add(mid)
      MEASURES.find((x) => x.id === mid)?.feeds.forEach((k) => out.add(k))
    })
  }
  return out
}
