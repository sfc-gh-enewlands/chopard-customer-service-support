/** Agent Academy API: GET /api/academy (backend/support.py academy()), read live from the gold layer. */

export type Stage = 'planned' | 'human_review' | 'auto_send'
export type Outcome = 'approved_unedited' | 'approved_edited' | 'rejected' | 'pending'

export interface OutcomeCounts {
  drafts: number
  reviewed: number
  approved_unedited: number
  approved_edited: number
  rejected: number
  pending: number
}

export interface Agent {
  agent_id: string
  agent_name: string
  workbench: string
  topic: string
  agent_version: string | null
  stage: Stage
  description: string
  min_reviews: number
  min_unedited_rate: number
  max_reject_rate: number
  window_days: number
  metrics: OutcomeCounts & {
    price_changed: number
    median_edit_ratio: number | null
    median_review_seconds: number | null
    first_review: string | null
    last_review: string | null
    unedited_rate: number | null
    edited_rate: number | null
    reject_rate: number | null
    routed: number
    drafted: number
    coverage: number | null
  }
  promotion: { reviewed: number; unedited_rate: number | null; reject_rate: number | null; ready: boolean }
}

export interface Review {
  case_number: string
  outcome: Exclude<Outcome, 'pending'>
  lang: string | null
  channel: string | null
  country_name_en: string | null
  edit_distance: number | null
  edit_ratio: number | null
  price_kept: boolean | null
  reject_code: string | null
  reject_reason: string | null
  review_seconds: number | null
  reviewer: string | null
  decided_at: string
  draft_body: string | null
  reply_body: string | null
}

export type SegmentKey = 'lang' | 'channel' | 'country'

export interface AgentDetail {
  daily: { day: string; approved_unedited: number; approved_edited: number; rejected: number }[]
  segments: Record<SegmentKey, (OutcomeCounts & { key: string })[]>
  reject_codes: { code: string; n: number }[]
  declined: { code: string; n: number }[]
  recent: Review[]
}

export interface Academy {
  agents: Agent[]
  detail: Record<string, AgentDetail>
  reject_codes: string[]
}

export async function fetchAcademy(): Promise<Academy> {
  const res = await fetch('/api/academy')
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
  return body as Academy
}
