import raw from '../../data/universe-stats.json'

export interface Share {
  label: string
  share: number
  count: number
}

export interface Weekly {
  week: string
  cases: number
  spam: number
  breach_rate: number | null
  breach_geneva: number | null
  breach_local: number | null
  median_resolution_h: number | null
  median_first_response_h: number | null
  ref_capture_rate: number | null
  webform_misfiled_rate: number | null
  still_open: number
  outdated_price_replies: number
  [channel: `ch_${string}`]: number
}

export interface UniverseEvent {
  id: string
  start: string
  end: string
  kind: 'demand' | 'operational' | 'data'
  title: string
  description: string
  tests: string
  amp: number
  regions: string[]
}

export interface NoiseItem {
  id: string
  label: string
  population: string
  tests: string
  count: number
  rate: number
}

export interface Breach {
  label: string
  breach: number
  count?: number
  median_h?: number
  median_first_response_h?: number
}

export interface Sample {
  case: Record<string, string | null>
  truth: Record<string, string | number | boolean | null>
  conversation: { who: string; at: string; body: string }[]
}

export interface UniverseStats {
  meta: { scale: number; gaps: string; seed: number; generated_at: string; period: [string, string]; snapshot: string; sla_hours: number; sla_target_hours: number }
  totals: Record<string, number>
  /** after-sales workshop repair records (generator make_workshop_service) */
  workshop?: { records: number; share_of_as: number; share_of_cases: number; open: number; median_close_days: number; p90_close_days: number }
  tables: Record<string, number>
  weekly: Weekly[]
  distributions: {
    status: Share[]
    type: Share[]
    intent_group: Share[]
    other_sub_intent: Share[]
    channel: Share[]
    origin_raw: Share[]
    origin_distinct: number
    region: Share[]
    market_group: Share[]
    language_true: Share[]
    language_field: Share[]
    country_top: Share[]
    secondary_intent_share: number
    type_by_intent: { rows: string[]; cols: string[]; values: number[][] }
    product_collection: Share[]
  }
  sla: {
    buckets: string[]
    histogram_by_intent: Record<string, number[]>
    breach_overall: number
    median_resolution_h: number
    median_first_response_h: number
    within_24h: number
    breach_by_intent: Breach[]
    breach_by_region: Breach[]
    breach_by_channel: Breach[]
    breach_by_market_group: Breach[]
    breach_by_team: Breach[]
    breach_by_weekday: Breach[]
    breach_reasons: Share[]
    spam_effect: { with_spam_breach: number; without_spam_breach: number }
  }
  owners: {
    distinct: number
    mean_cases: number
    top: { label: string; team: string; cases: number }[]
    by_team_kind: { label: string; owners: number; cases: number }[]
    top_10pct_share: number
  }
  noise: NoiseItem[]
  completeness: { column: string; synthetic_empty: number; profile_empty: number | null; delta_pp: number | null; note: string | null }[]
  fidelity: { profiled_columns: number; total_columns: number; mean_abs_dev_pp: number; max_abs_dev_pp: number; within_half_pp: number }
  events: UniverseEvent[]
  samples: Sample[]
  validation: { check: string; group: string; source: string; expected: string; actual: string; pass: boolean }[]
}

export const stats = raw as unknown as UniverseStats

export { AXIS, GOLD, INK, SERIES, humanise, num, pct, sharesToBars } from '../../components/ui/format'
