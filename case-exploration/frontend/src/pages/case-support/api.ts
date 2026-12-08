// Case Support API client (backend/support.py via the Vite /api proxy).

export const TOPICS = ['price', 'availability', 'specifications', 'photos', 'customization', 'other'] as const
export type Topic = (typeof TOPICS)[number]
export type Pool = 'answered' | 'could_not_answer'
/** Display language for customer text: the original, or the stored English / French translation. */
export type ViewLang = 'orig' | 'en' | 'fr'

/** Pick the translation for the view language, falling back to the original. */
export const inLang = (lang: ViewLang, orig: string | null, en: string | null, fr: string | null) =>
  (lang === 'en' ? en : lang === 'fr' ? fr : null) ?? orig
/** Country names follow the view language; the original view uses English. */
export const countryName = (lang: ViewLang, iso: string | null, en: string | null, fr: string | null) => (lang === 'fr' ? fr : en) ?? iso

export interface QueueCase {
  case_number: string
  title: string
  title_en: string | null
  title_fr: string | null
  topic: Topic
  /** every subcategory tag on the case (a JSON array from Snowflake); `topic` is the one the agent answers */
  labels: string | string[] | null
  pool: Pool
  reason: string | null
  created_ts: string
  channel: string
  country_iso: string | null
  country_name_en: string | null
  country_name_fr: string | null
  lang: string | null
  product_ref: string | null
  price_list: string | null
  last_action: string | null
}

/** Left-panel filters; topic is the AI_CLASSIFY subcategory. */
export interface QueueFilters {
  topic: Topic
  lang?: string
  channel?: string
  country?: string
}
export type FacetKey = keyof QueueFilters
export interface Facet { value: string | null; n: number; name_en?: string | null; name_fr?: string | null }

export interface Queue {
  target: string
  cases: QueueCase[]
  counts: { pool: Pool; topic: Topic; n: number }[]
  facets: Record<FacetKey, Facet[]>
  filters: Partial<QueueFilters>
  limit: number
  /** False when the account has no stored English / French translations (customer account). */
  translations?: boolean
}

export interface Message {
  kind: string
  author: 'customer' | 'agent'
  sender: string | null
  subject: string | null
  body: string | null
  /** Stored AI_TRANSLATE translations; customer messages only. */
  body_en: string | null
  body_fr: string | null
  body_truncated: boolean
  at: string | null
}

export interface PriceRow {
  price_id: number
  price_list: string
  currency: string
  price_type: string
  price: number
  is_placeholder: boolean
  valid_from: string | null
  in_history_extract: boolean
}

export interface CaseDetail {
  target: string
  header: {
    case_number: string
    subject: string | null
    status: string
    origin: string
    channel: string
    country_iso: string | null
    country_name_en: string | null
    country_name_fr: string | null
    subject_en: string | null
    subject_fr: string | null
    country_method: string
    product_ref: string | null
    product_method: string
    created_ts: string
    contact_name: string | null
    contact_email: string | null
    contact_language: string | null
    preferred_language: string | null
    owner_name: string | null
    owner_team: string | null
  }
  thread: Message[]
  draft: {
    topic: Topic
    pool: Pool
    reason_code: string | null
    reason: string | null
    draft_body: string | null
    lang: string | null
    named_currency: string | null
    generated_at: string
  }
  grounding: {
    request_excerpt: string | null
    product_method: string
    country_method: string
    sku_found: boolean | null
    product: {
      product_ref: string
      name: string
      collection: string
      category: string
      material: string | null
      colour: string | null
      case_size_mm: number | null
      movement: string | null
      product_model_id: string | null
      lifecycle_code: string | null
      lifecycle_name: string | null
      inventory_status_code: string | null
      is_high_jewellery: boolean | null
      first_production_date: string | null
      image_url: string | null
      had_duplicate_id: boolean | null
    } | null
    price: { price_id: number | null; price_list: string | null; price_list_rule: string | null; currency: string | null; price: number | null; is_placeholder: boolean | null; valid_from: string | null; is_fallback?: boolean | null }
    prices: PriceRow[]
    history: { price_id: number; price: number; start_date: string | null; end_date: string | null; is_current: boolean }[]
    market_lists: { price_list: string; priority: number; rule: string }[]
    variants: { product_ref: string; colour: string | null; material: string | null; price: number | null; is_placeholder: boolean | null }[]
    /** Customer account: a website model reference (@ + SKU) and the price range of the model's variants. */
    model?: { is_model_head: boolean | null; n_variants: number | null; n_prices: number | null; min_price: number | null; max_price: number | null; selected_sku: string | null }
    template: { template_id: string | null; template_name: string | null; template_body: string | null; template_fallback_en: boolean | null; is_placeholder?: boolean | null }
    /** What the case itself says about product and market (SLV.CASE price signals). */
    signals: {
      pi_source: string | null
      pi_labels: string | string[] | null
      site_locale: string | null
      locale_language: string | null
      locale_country_iso: string | null
      locale_is_international: boolean | null
      product_ref_field: string | null
      product_ref_field_valid: boolean | null
      subject_ref: string | null
      form_reference: string | null
      form_country: string | null
      named_currency: string | null
      market_iso: string | null
    }
  }
  actions: { action: string; reply_body: string | null; was_edited: boolean | null; reject_reason: string | null; new_status: string | null; acted_by: string; acted_at: string }[]
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/support${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
  return body as T
}

/** Topics the agent answers today; the queue is limited to these. */
export const IN_SCOPE: Topic[] = ['price']

export const fetchQueue = (filters: QueueFilters) => {
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][])
  return call<Queue>(`/queue?${qs}`)
}
export const fetchCase = (n: string) => call<CaseDetail>(`/cases/${encodeURIComponent(n)}`)
/** Structured reasons for discarding a draft: what the Agent Academy groups rejections by. */
export const REJECT_CODES = [
  { code: 'wrong_product', label: 'Wrong product' },
  { code: 'wrong_price', label: 'Wrong price or market' },
  { code: 'wrong_variant', label: 'Variant unclear' },
  { code: 'not_price_question', label: 'Not a price question' },
  { code: 'tone_template', label: 'Tone or template' },
  { code: 'other', label: 'Other' },
] as const
export type RejectCode = (typeof REJECT_CODES)[number]['code']

export const postAction = (
  n: string,
  action: 'approved' | 'rejected' | 'replied',
  payload: { body?: string; reason?: string; reject_code?: RejectCode; review_seconds?: number },
) => call<{ ok: boolean; new_status: string | null }>(`/cases/${encodeURIComponent(n)}/action`, { method: 'POST', body: JSON.stringify({ action, ...payload }) })
