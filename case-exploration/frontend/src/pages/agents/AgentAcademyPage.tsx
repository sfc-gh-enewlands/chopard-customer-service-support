import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Circle, GraduationCap, Loader2 } from 'lucide-react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AXIS, num, pct } from '../../components/ui/format'
import { tip, wkY } from '../performance/data'
import { REJECT_CODES } from '../case-support/api'
import { fetchAcademy, type Academy, type Agent, type AgentDetail, type OutcomeCounts, type Review, type SegmentKey, type Stage } from './api'
import '../PlaceholderPage.css'
import './AgentAcademyPage.css'

const STAGES: { id: Stage; label: string; note: string }[] = [
  { id: 'planned', label: 'Planned', note: 'Not built yet' },
  { id: 'human_review', label: 'Human review', note: 'Every draft is approved, edited or rejected by the team' },
  { id: 'auto_send', label: 'Auto-send', note: 'Replies go to the customer directly; the team spot-checks' },
]

const OUTCOMES = [
  { id: 'approved_unedited', label: 'Approved unchanged', cls: 'is-unedited' },
  { id: 'approved_edited', label: 'Approved after edits', cls: 'is-edited' },
  { id: 'rejected', label: 'Rejected', cls: 'is-rejected' },
] as const

const REJECT_LABEL: Record<string, string> = {
  ...Object.fromEntries(REJECT_CODES.map((c) => [c.code, c.label])),
  unspecified: 'No reason given',
}

/** Why the agent did not draft at all: the coverage gaps to work on. */
const DECLINED_LABEL: Record<string, string> = {
  no_product: 'No product identified in the case',
  not_in_catalogue: 'Product not in the catalogue',
  ambiguous_variant: 'Several variants, customer did not say which',
  no_market: "Customer's market unknown",
  no_price: 'No retail price in that market',
  placeholder_price: 'Placeholder price in the list',
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' })
const langName = (code: string) => {
  try {
    return code === 'Unknown' ? code : languageNames.of(code.replace('_', '-')) ?? code
  } catch {
    return code
  }
}
const SEGMENTS: { id: SegmentKey; label: string; name: (k: string) => string }[] = [
  { id: 'lang', label: 'Reply language', name: langName },
  { id: 'channel', label: 'Channel', name: (k) => k },
  { id: 'country', label: 'Country', name: (k) => k },
]

const share = (n: number, c: OutcomeCounts) => (c.reviewed ? n / c.reviewed : null)
const seconds = (s: number | null) => (s == null ? '–' : s < 90 ? `${Math.round(s)}s` : `${Math.round(s / 60)} min`)
const when = (iso: string) => `${wkY(iso.slice(0, 10))} ${iso.slice(11, 16)}`

/** Vertical elevation ladder: the agent climbs from Planned (bottom) to Auto-send (top). */
function StageTrack({ stage }: { stage: Stage }) {
  const at = STAGES.findIndex((s) => s.id === stage)
  return (
    <ol className="aa-stages" aria-label={`Stage: ${STAGES[at]?.label}`}>
      {[...STAGES].reverse().map((s) => {
        const i = STAGES.indexOf(s)
        return (
          <li key={s.id} className={`${i <= at ? 'is-reached' : ''}${i === at ? ' is-current' : ''}${i < at ? ' is-below' : ''}`} title={s.note}>
            <span className="aa-stage-dot" />
            {s.label}
          </li>
        )
      })}
    </ol>
  )
}

/** Reviewed drafts split by outcome; pending drafts are counted separately, not in the bar. */
function OutcomeMeter({ c }: { c: OutcomeCounts }) {
  return (
    <>
      <span className="aa-meter">
        {c.reviewed > 0 && OUTCOMES.map((o) => <span key={o.id} className={o.cls} style={{ width: `${(c[o.id] / c.reviewed) * 100}%` }} />)}
      </span>
      <span className="aa-meter-legend">
        {OUTCOMES.map((o) => (
          <span key={o.id}>
            <i className={o.cls} />
            {o.label} {num(c[o.id])}
            {c.reviewed > 0 && <em>{pct(share(c[o.id], c))}</em>}
          </span>
        ))}
      </span>
    </>
  )
}

function Criterion({ label, value, target, met, progress }: { label: string; value: string; target: string; met: boolean; progress: number }) {
  return (
    <div className={`aa-crit${met ? ' is-met' : ''}`}>
      <span className="aa-crit-icon">{met ? <Check size={12} strokeWidth={2.5} /> : <Circle size={12} />}</span>
      <span className="aa-crit-label">{label}</span>
      <span className="aa-crit-track"><span style={{ width: `${Math.min(1, Math.max(0, progress)) * 100}%` }} /></span>
      <span className="aa-crit-value">{value} <small>/ {target}</small></span>
    </div>
  )
}

function Promotion({ a }: { a: Agent }) {
  const p = a.promotion
  const enough = p.reviewed >= a.min_reviews
  // Rates are only judged once there are enough reviews to trust them.
  const unedited = p.unedited_rate ?? 0
  const rejected = p.reject_rate ?? 0
  return (
    <div className="aa-promo">
      <div className="aa-promo-head">
        <span>Ready to reply to customers directly?</span>
        <span className={`aa-promo-verdict${p.ready ? ' is-ready' : ''}`}>{p.ready ? 'Ready for auto-send' : 'Not yet'}</span>
      </div>
      <Criterion label={`Drafts reviewed, last ${a.window_days} days`} value={num(p.reviewed)} target={num(a.min_reviews)} met={enough} progress={p.reviewed / a.min_reviews} />
      <Criterion label="Approved unchanged" value={pct(p.unedited_rate)} target={`≥ ${pct(a.min_unedited_rate)}`} met={enough && unedited >= a.min_unedited_rate} progress={unedited / a.min_unedited_rate} />
      <Criterion label="Rejected" value={pct(p.reject_rate)} target={`≤ ${pct(a.max_reject_rate)}`} met={enough && rejected <= a.max_reject_rate} progress={!p.reviewed ? 0 : rejected <= a.max_reject_rate ? 1 : a.max_reject_rate / rejected} />
      <p className="aa-promo-note">
        Proposed thresholds, to be agreed with the team. An unchanged approval is what auto-send would have sent, so this rate is the share of replies the agent could already send on its own.
      </p>
    </div>
  )
}

function DailyChart({ d }: { d: AgentDetail }) {
  if (!d.daily.length) return <div className="aa-empty-chart">Daily outcomes appear once drafts are reviewed</div>
  return (
    <ResponsiveContainer width="100%" height={150}>
      <BarChart data={d.daily} margin={{ top: 6, right: 4, left: -18, bottom: 0 }}>
        <XAxis dataKey="day" tick={AXIS} tickFormatter={(v) => wkY(String(v))} axisLine={false} tickLine={false} minTickGap={24} />
        <YAxis tick={AXIS} allowDecimals={false} axisLine={false} tickLine={false} />
        <Tooltip {...tip} labelFormatter={(l) => wkY(String(l))} />
        <Bar dataKey="approved_unedited" name="Approved unchanged" stackId="o" fill="#2f6b3a" isAnimationActive={false} maxBarSize={28} />
        <Bar dataKey="approved_edited" name="Approved after edits" stackId="o" fill="#c9b27a" isAnimationActive={false} maxBarSize={28} />
        <Bar dataKey="rejected" name="Rejected" stackId="o" fill="#c99a92" isAnimationActive={false} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Lanes of the lineup, top to bottom in the order an agent climbs them. */
const LANES: { id: Stage; title: string; empty: string }[] = [
  { id: 'auto_send', title: 'Auto-send', empty: 'No agent has graduated yet. An agent moves up here once it meets the promotion criteria.' },
  { id: 'human_review', title: 'Active', empty: 'No agent is drafting for review.' },
  { id: 'planned', title: 'Planned', empty: 'No agents planned.' },
]

/** Compact human decisions: outcome bar plus counts, pending drafts listed apart. */
function Decisions({ m }: { m: OutcomeCounts }) {
  if (!m.drafts) return <span className="aa-cell-none">–</span>
  return (
    <span className="aa-dec">
      <span className="aa-meter">
        {m.reviewed > 0 && OUTCOMES.map((o) => <span key={o.id} className={o.cls} style={{ width: `${(m[o.id] / m.reviewed) * 100}%` }} />)}
      </span>
      <span className="aa-dec-counts">
        {OUTCOMES.map((o) => (
          <span key={o.id} title={o.label}><i className={o.cls} />{num(m[o.id])}</span>
        ))}
        <span className="aa-dec-pending">{num(m.pending)} awaiting review</span>
      </span>
    </span>
  )
}

function AgentRow({ a, d, open, onToggle }: { a: Agent; d?: AgentDetail; open: boolean; onToggle: () => void }) {
  const m = a.metrics
  const planned = a.stage === 'planned'
  return (
    <section className={`aa-row${open ? ' is-open' : ''}${planned ? ' is-planned' : ''}`}>
      <button type="button" className="aa-row-head" onClick={onToggle} aria-expanded={open}>
        <span className="aa-row-chev">{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
        <span className="aa-row-name">
          <span className="aa-role">{a.workbench}</span>
          <span className="aa-row-title"><GraduationCap size={16} strokeWidth={1.3} />{a.agent_name}{a.agent_version && <span className="aa-version">v{a.agent_version}</span>}</span>
        </span>
        <span className="aa-cell">
          <span className="aa-cell-value">{m.drafts ? num(m.drafts) : '–'}</span>
          <span className="aa-cell-label">Drafts created</span>
        </span>
        <span className="aa-cell" title={`${num(m.drafted)} of ${num(m.routed)} open ${a.topic} cases have a draft`}>
          <span className="aa-cell-value">{pct(m.coverage)} <small>{num(m.drafted)} / {num(m.routed)}</small></span>
          <span className="aa-cell-label">Case coverage</span>
        </span>
        <span className="aa-cell is-wide">
          <Decisions m={m} />
          <span className="aa-cell-label">Human decisions</span>
        </span>
      </button>
      {open && <div className="aa-row-body">{planned ? <PlannedDetail a={a} /> : <AgentDetailBody a={a} d={d} />}</div>}
    </section>
  )
}

function PlannedDetail({ a }: { a: Agent }) {
  return (
    <div className="aa-agent-top">
      <div>
        <p className="aa-agent-def">{a.description}</p>
        <p className="aa-none">{num(a.metrics.routed)} open {a.topic} cases would be routed to it. It starts in human review once it is built.</p>
      </div>
      <StageTrack stage={a.stage} />
    </div>
  )
}

function AgentDetailBody({ a, d }: { a: Agent; d?: AgentDetail }) {
  const m = a.metrics
  const reviewed = m.reviewed > 0
  return (
    <>
      <div className="aa-agent-top">
        <p className="aa-agent-def">{a.description}</p>
        <StageTrack stage={a.stage} />
      </div>

      <div className="aa-hero">
        <span className="aa-hero-value">
          {reviewed ? <>{pct(m.unedited_rate)}<small>approved unchanged</small></> : <>—<small>approved unchanged</small></>}
        </span>
        <span className="aa-hero-indicator">
          <OutcomeMeter c={m} />
          {!reviewed && (
            <span className="aa-warn">
              No drafts reviewed yet. Rates start as soon as the team approves, edits or rejects a draft in the{' '}
              <Link to="/case-support/product-information">Workbench <ArrowRight size={11} /></Link>
            </span>
          )}
        </span>
      </div>

      <div className="aa-slots">
        <div>
          <span className="aa-slot-value">{num(m.pending)} <small>drafts</small></span>
          <span className="aa-slot-label">Awaiting review</span>
        </div>
        <div>
          <span className="aa-slot-value">{num(m.reviewed)} <small>drafts</small></span>
          <span className="aa-slot-label">Reviewed</span>
        </div>
        <div title="Median edit size of approved-after-edit drafts, as a share of the draft">
          <span className="aa-slot-value">{pct(m.median_edit_ratio)}</span>
          <span className="aa-slot-label">Median edit size</span>
        </div>
        <div title="Median time from opening the case to the decision">
          <span className="aa-slot-value">{seconds(m.median_review_seconds)}</span>
          <span className="aa-slot-label">Median review time</span>
        </div>
      </div>

      <Promotion a={a} />

      {d && (
        <>
          <div className="aa-trend">
            <DailyChart d={d} />
            <span className="aa-caption">Reviewed drafts per day, by outcome</span>
          </div>
          <div className="aa-panels">
            <SegmentTable d={d} />
            <Reasons d={d} />
            <Recent d={d} />
          </div>
        </>
      )}
    </>
  )
}

function SegmentTable({ d }: { d: AgentDetail }) {
  const [seg, setSeg] = useState<SegmentKey>('lang')
  const s = SEGMENTS.find((x) => x.id === seg)!
  return (
    <div className="aa-panel">
      <div className="aa-panel-head">
        <span>Where it does well and where it struggles</span>
        <span className="aa-tabs" role="tablist">
          {SEGMENTS.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={seg === x.id} className={seg === x.id ? 'is-on' : ''} onClick={() => setSeg(x.id)}>{x.label}</button>
          ))}
        </span>
      </div>
      <table className="aa-table">
        <thead>
          <tr>
            <th>{s.label}</th>
            <th>Drafts</th>
            <th>Reviewed</th>
            <th>Unchanged</th>
            <th>Edited</th>
            <th>Rejected</th>
          </tr>
        </thead>
        <tbody>
          {d.segments[seg].map((r) => (
            <tr key={r.key}>
              <th>{s.name(r.key)}</th>
              <td>{num(r.drafts)}</td>
              <td>{num(r.reviewed)}</td>
              <td className="is-unedited">{r.reviewed ? pct(share(r.approved_unedited, r)) : '–'}</td>
              <td className="is-edited">{r.reviewed ? pct(share(r.approved_edited, r)) : '–'}</td>
              <td className="is-rejected">{r.reviewed ? pct(share(r.rejected, r)) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="aa-caption">Rates are over reviewed drafts. Top 12 by drafts.</p>
    </div>
  )
}

function Reasons({ d }: { d: AgentDetail }) {
  const declinedTotal = d.declined.reduce((t, r) => t + r.n, 0)
  const rejectedTotal = d.reject_codes.reduce((t, r) => t + r.n, 0)
  return (
    <div className="aa-panel">
      <div className="aa-panel-head"><span>Why drafts are rejected</span></div>
      {rejectedTotal ? (
        <ul className="aa-reasons">
          {d.reject_codes.map((r) => (
            <li key={r.code}>
              <span>{REJECT_LABEL[r.code] ?? r.code}</span>
              <i style={{ width: `${(r.n / rejectedTotal) * 100}%` }} className="is-rejected" />
              <b>{num(r.n)}</b>
            </li>
          ))}
        </ul>
      ) : (
        <p className="aa-none">No rejections yet. Reviewers choose a reason when they reject, so this list shows what to fix first.</p>
      )}

      <div className="aa-panel-head is-sub"><span>Why it did not draft</span><small>{num(declinedTotal)} open cases</small></div>
      <ul className="aa-reasons">
        {d.declined.map((r) => (
          <li key={r.code}>
            <span>{DECLINED_LABEL[r.code] ?? r.code}</span>
            <i style={{ width: `${(r.n / Math.max(1, declinedTotal)) * 100}%` }} />
            <b>{num(r.n)}</b>
          </li>
        ))}
      </ul>
      <p className="aa-caption">These cases go to the team without a draft: the coverage gaps for the next version.</p>
    </div>
  )
}

/** Word-level diff of the draft against the reply that was sent (LCS on tokens, whitespace kept). */
function diffWords(a: string, b: string) {
  const x = a.split(/(\s+)/)
  const y = b.split(/(\s+)/)
  if (x.length * y.length > 400_000) return [{ op: 'same' as const, text: b }]
  const L = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1))
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: { op: 'same' | 'del' | 'add'; text: string }[] = []
  const push = (op: 'same' | 'del' | 'add', text: string) => (out.length && out[out.length - 1].op === op ? (out[out.length - 1].text += text) : out.push({ op, text }))
  let i = 0
  let j = 0
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) push('same', x[i++]), j++
    else if (L[i + 1][j] >= L[i][j + 1]) push('del', x[i++])
    else push('add', y[j++])
  }
  while (i < x.length) push('del', x[i++])
  while (j < y.length) push('add', y[j++])
  return out
}

function ReviewRow({ r }: { r: Review }) {
  const [open, setOpen] = useState(false)
  const o = OUTCOMES.find((x) => x.id === r.outcome)!
  const diff = useMemo(() => (open && r.outcome === 'approved_edited' && r.draft_body && r.reply_body ? diffWords(r.draft_body, r.reply_body) : null), [open, r])
  return (
    <li className="aa-review">
      <button type="button" className="aa-review-row" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`aa-outcome ${o.cls}`}>{o.label}</span>
        <span className="aa-review-case">{r.case_number}</span>
        <span className="aa-review-meta">
          {[r.country_name_en, r.channel, r.lang && langName(r.lang)].filter(Boolean).join(' · ')}
        </span>
        <span className="aa-review-detail">
          {r.outcome === 'approved_edited' && <>{num(r.edit_distance)} characters changed ({pct(r.edit_ratio)}){r.price_kept === false && <b> · price changed</b>}</>}
          {r.outcome === 'rejected' && <>{REJECT_LABEL[r.reject_code ?? 'unspecified']}{r.reject_reason && `: ${r.reject_reason}`}</>}
        </span>
        <span className="aa-review-when">{when(r.decided_at)} · {seconds(r.review_seconds)}</span>
      </button>
      {open && (
        <div className="aa-review-body">
          {diff ? (
            <p className="aa-diff">
              {diff.map((p, k) => (p.op === 'same' ? <span key={k}>{p.text}</span> : p.op === 'del' ? <del key={k}>{p.text}</del> : <ins key={k}>{p.text}</ins>))}
            </p>
          ) : (
            <p className="aa-diff">{r.draft_body}</p>
          )}
          <span className="aa-caption">
            {r.outcome === 'approved_edited' ? 'Draft with the reviewer’s changes: struck-through text was removed, highlighted text added.' : 'The draft as the agent wrote it.'}
            {r.reviewer && ` Reviewed by ${r.reviewer}.`}
          </span>
        </div>
      )}
    </li>
  )
}

function Recent({ d }: { d: AgentDetail }) {
  return (
    <div className="aa-panel is-wide">
      <div className="aa-panel-head"><span>Latest reviews</span><small>open one to see what the reviewer changed</small></div>
      {d.recent.length ? (
        <ul className="aa-reviews">{d.recent.map((r) => <ReviewRow key={r.case_number + r.decided_at} r={r} />)}</ul>
      ) : (
        <p className="aa-none">Nothing reviewed yet.</p>
      )}
    </div>
  )
}

export default function AgentAcademyPage() {
  const [data, setData] = useState<Academy | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetchAcademy().then(setData, (e: Error) => setError(e.message))
  }, [])

  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) => setOpen((o) => {
    const n = new Set(o)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  })
  const all = data?.agents ?? []
  const allOpen = all.length > 0 && all.every((a) => open.has(a.agent_id))

  return (
    <div className="page aa-page">
      <header className="page-header">
        <h1 className="page-title">Agent Academy</h1>
        <p className="page-subtitle">
          Each Workbench agent drafts replies that the customer care team approves, edits or rejects. An agent graduates to replying to customers directly once the team consistently approves its drafts unchanged. Edits and rejections show what to improve next.
        </p>
      </header>

      {error && <div className="aa-error">Could not load the agent reviews: {error}</div>}
      {!data && !error && (
        <div className="aa-loading"><Loader2 size={16} className="aa-spin" /> Reading agent reviews from Snowflake</div>
      )}

      {data && (
        <>
          <div className="aa-toolbar">
            <span className="aa-eyebrow">Class lineup · {all.length} agents</span>
            <button type="button" className="aa-tool" onClick={() => setOpen(allOpen ? new Set() : new Set(all.map((a) => a.agent_id)))}>
              {allOpen ? <ChevronsDownUp size={13} /> : <ChevronsUpDown size={13} />}
              {allOpen ? 'Collapse all' : 'Expand all'}
            </button>
          </div>
          <div className="aa-lanes">
            {LANES.map((l) => {
              const agents = all.filter((a) => a.stage === l.id)
              const note = STAGES.find((s) => s.id === l.id)!.note
              return (
                <div key={l.id} className={`aa-lane is-${l.id}`}>
                  <div className="aa-lane-head">
                    <span className="aa-lane-title">{l.title}</span>
                    <span className="aa-lane-count">{agents.length}</span>
                    <span className="aa-lane-note">{note}</span>
                  </div>
                  <div className="aa-lane-body">
                    {agents.length ? agents.map((a) => (
                      <AgentRow key={a.agent_id} a={a} d={data.detail[a.agent_id]} open={open.has(a.agent_id)} onToggle={() => toggle(a.agent_id)} />
                    )) : <div className="aa-lane-empty">{l.empty}</div>}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
