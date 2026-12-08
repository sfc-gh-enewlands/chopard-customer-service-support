import raw from '../../data/gold-ttr.json'
import type { Matrix, Perf } from '../explore/data'

/** Perf plus the extra additive measures exported from GLD.FCT_CASE. */
export interface GoldPerf extends Perf {
  resolved: number
  open: number
  breached: number
  open_overdue: number
  /** open after-sales workshop repair records: outside the care SLA */
  open_no_sla?: number
  first_response_h: number | null
}

/** After Sales Services (workshop repair records) vs After Sales Enquiries vs every other case. */
export interface AfterSalesSplitRow {
  label: 'services' | 'enquiries' | 'other'
  resolved_30d: number
  median_h_30d: number | null
  within_48h_30d: number | null
  open: number
  open_overdue: number
  no_sla: boolean
}

export type WeekRow = GoldPerf & { week: string; created: number }
export type BucketRow = { bucket: string; total: number } & Record<string, number | string>

export interface GoldStats {
  meta: { target?: string; target_label?: string; account?: string; gold_model?: 'star' | 'fact_only'; source: string; sla_hours: number; target_hours: number; as_of: string; last_closed?: string; from_week: string; exported_at: string }
  overall: GoldPerf
  /** Cases closed in the 30 days up to meta.as_of, and the 30 days before. */
  last_30d: GoldPerf & { from_day: string; to_day: string }
  prior_30d: GoldPerf & { from_day: string; to_day: string }
  weekly: WeekRow[]
  distribution: BucketRow[]
  open_age: BucketRow[]
  backlog: { day: string; open_cases: number; open_over_target: number; open_overdue: number }[]
  segments: Record<'team_kind' | 'channel' | 'region' | 'market_group' | 'case_type' | 'category', GoldPerf[]>
  teams: (GoldPerf & { team_kind: string })[]
  countries: (GoldPerf & { region: string })[]
  breach_channel_region: Matrix
  breach_dow_team: Matrix
  after_sales_split?: AfterSalesSplitRow[]
  /** headline figures without the after-sales workshop repair records (Overview SR switch) */
  without_sr?: { overall: GoldPerf; last_30d: GoldPerf & { from_day: string; to_day: string }; prior_30d: GoldPerf & { from_day: string; to_day: string }; weekly: WeekRow[] }
}

export const gold = raw as unknown as GoldStats
export const TEAM_KINDS = ['Boutique', 'Local client service', 'Geneva Client Care']

/** Add share-of-cases so rows fit the shared PerfTable. */
export const withShare = <T extends GoldPerf>(rows: T[]): T[] => {
  const total = rows.reduce((s, r) => s + r.cases, 0) || 1
  return rows.map((r) => ({ ...r, share: r.cases / total }))
}

export const SEGMENTS: { id: keyof GoldStats['segments']; label: string }[] = [
  { id: 'team_kind', label: 'Team' },
  { id: 'channel', label: 'Channel' },
  { id: 'region', label: 'Region' },
  { id: 'market_group', label: 'Market group' },
  { id: 'case_type', label: 'Case type' },
  { id: 'category', label: 'Product category' },
]

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const segLabel = (r: Perf) => cap(r.label)

export const wk = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
export const wkY = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
/** Last day of the week starting on `d` (weeks start Monday). */
const weekEnd = (d: string) => new Date(new Date(d).getTime() + 6 * 864e5).toISOString().slice(0, 10)
/** Readable span of whole weeks, e.g. "12 Oct – 8 Nov 2026"; start year shown only when it differs. */
export const weeksLabel = (fromWeek: string, toWeek: string) => {
  const end = weekEnd(toWeek)
  return `${fromWeek.slice(0, 4) === end.slice(0, 4) ? wk(fromWeek) : wkY(fromWeek)} – ${wkY(end)}`
}
/** Span of days, e.g. "14 Oct – 13 Nov 2026"; start year shown only when it differs. */
export const daysLabel = (from: string, to: string) => `${from.slice(0, 4) === to.slice(0, 4) ? wk(from) : wkY(from)} – ${wkY(to)}`
/** Headline window (last 30 days to the latest date) and the 30 days it is compared with. */
export const HEADLINE = daysLabel(gold.last_30d.from_day, gold.last_30d.to_day)
export const PRIOR = daysLabel(gold.prior_30d.from_day, gold.prior_30d.to_day)
/** Below this many closures in the headline window, the medians are not meaningful. */
export const MIN_WINDOW_CASES = 30
/** Weekly trend span: complete weeks only, first week start to the end of the last complete week. */
export const TREND = weeksLabel(gold.weekly[0].week, gold.weekly[gold.weekly.length - 1].week)
export const tip = { contentStyle: { border: '1px solid #d7d8d9', borderRadius: 0, fontSize: 12 } }
