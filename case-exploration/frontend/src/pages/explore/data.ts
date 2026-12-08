import raw from '../../data/explore-stats.json'

export interface Perf {
  label: string
  share?: number
  cases: number
  median_h: number | null
  p90_h: number | null
  breach: number | null
  within_24h: number | null
  open_share: number | null
}

export interface Matrix {
  rows: string[]
  cols: string[]
  values: (number | null)[][]
}

export type WeeklyRow = { week: string } & Record<string, number | string>

export interface Scope {
  overall: Perf
  channels: Perf[]
  channel_weekly: WeeklyRow[]
  countries: (Perf & { name: string })[]
  market_group: Perf[]
  status: { label: string; share: number }[]
}

export interface ExploreStats {
  scopes: Record<string, Scope>
  country_stats: (Perf & { name: string; region: string })[]
  meta: { source: string; excluded: string; cases_total: number; cases_analysed: number; sla_hours: number; period: [string, string] }
  overall: Perf
  channels: { breakdown: Perf[]; weekly: WeeklyRow[]; origin_map: { origin: string; channel: string; cases: number }[]; origin_distinct: number; status_by_channel: Matrix }
  regions: {
    breakdown: Perf[]
    weekly: WeeklyRow[]
    top_countries: Record<string, { label: string; cases: number }[]>
    countries: Perf[]
    market_group: Perf[]
    country_method: { label: string; share: number }[]
    channel_by_region: Matrix
    countries_resolved: number
  }
  products: {
    method: { label: string; share: number; cases: number }[]
    method_by_channel: Matrix
    category: Perf[]
    collection: Perf[]
    family: Perf[]
    refs: (Perf & { ref: string; family: string })[]
    weekly_collection: WeeklyRow[]
    collection_by_channel: Matrix
    type_by_category: Matrix
    launch_weekly: WeeklyRow[]
    launch_family: string | null
  }
}

export const explore = raw as unknown as ExploreStats
export const CHANNELS = ['Boutique Visit', 'Email', 'Web Form', 'WeChat', 'WhatsApp', 'Other Messaging']
