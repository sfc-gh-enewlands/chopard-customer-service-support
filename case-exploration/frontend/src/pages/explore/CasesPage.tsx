import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AXIS, num, pct } from '../../components/ui/format'
import { tip, wkY } from '../performance/data'
import '../PlaceholderPage.css'
import './CasesPage.css'

/** GET /api/explore/cases (backend/support.py cases_received). */
interface TypeRow { key: string; label: string | null; n: number }
interface Payload {
  target_label: string
  extent: { first: string; last: string; n: number }
  from: string | null
  to: string | null
  total: number
  types: TypeRow[]
  weekly: { week: string; key: string; n: number }[]
}

// The largest types get their own colour in the weekly chart; the rest are grouped. Same colours in the split above.
const TOP_N = 6
const PALETTE = ['#010307', '#6f8296', '#a2a3a4', '#8a7c6c', '#4e6274', '#c6b9a8']
const REST = { key: 'rest', color: '#e1e2e3', name: 'Other types' }

const typeName = (t: { key: string; label: string | null }) => (t.label ? `${t.key} · ${t.label}` : t.key)
const share = (n: number, total: number) => {
  const x = n / Math.max(1, total)
  return x > 0 && x < 0.001 ? '<0.1%' : pct(x, x < 0.01 ? 1 : 0)
}
const iso = (d: Date) => d.toISOString().slice(0, 10)
const shift = (d: string, days: number) => iso(new Date(new Date(`${d}T00:00:00Z`).getTime() + days * 864e5))
const weekStart = (d: string) => {
  const x = new Date(`${d}T00:00:00Z`)
  return shift(d, -((x.getUTCDay() + 6) % 7))
}
const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** Quick ranges, relative to the latest case in the data (not today: extracts lag). */
const PRESETS: { id: string; label: string; range: (last: string) => [string | null, string | null] }[] = [
  { id: 'all', label: 'All time', range: () => [null, null] },
  { id: '12m', label: 'Last 12 months', range: (l) => [shift(l, -364), l] },
  { id: '3m', label: 'Last 3 months', range: (l) => [shift(l, -90), l] },
  { id: '4w', label: 'Last 4 weeks', range: (l) => [shift(l, -27), l] },
]

function DateFilter({ d, from, to, onChange }: { d: Payload | null; from: string | null; to: string | null; onChange: (f: string | null, t: string | null) => void }) {
  const last = d?.extent.last
  const active = last ? PRESETS.find((p) => { const [f, t] = p.range(last); return f === from && t === to })?.id : undefined
  return (
    <div className="cs-filter" role="group" aria-label="Date range">
      <span className="cs-filter-label">Received</span>
      {PRESETS.map((p) => (
        <button key={p.id} type="button" className={active === p.id ? 'is-on' : ''} disabled={!last} onClick={() => last && onChange(...p.range(last))}>
          {p.label}
        </button>
      ))}
      <span className="cs-filter-dates">
        <label>
          From
          <input type="date" value={from ?? ''} min={d?.extent.first} max={to ?? last} onChange={(e) => onChange(e.target.value || null, to)} />
        </label>
        <label>
          To
          <input type="date" value={to ?? ''} min={from ?? d?.extent.first} max={last} onChange={(e) => onChange(from, e.target.value || null)} />
        </label>
      </span>
    </div>
  )
}

function Split({ types, total, colorOf }: { types: TypeRow[]; total: number; colorOf: (k: string) => string }) {
  const max = Math.max(1, ...types.map((t) => t.n))
  return (
    <table className="cs-split">
      <thead>
        <tr>
          <th>Salesforce Type</th>
          <th className="is-bar">Cases received</th>
          <th>Share</th>
        </tr>
      </thead>
      <tbody>
        {types.map((t) => (
          <tr key={t.key}>
            <th><i style={{ background: colorOf(t.key) }} />{typeName(t)}</th>
            <td className="is-bar">
              <div className="cs-bar-cell">
                <span className="cs-bar"><i style={{ width: `${(t.n / max) * 100}%`, background: colorOf(t.key) }} /></span>
                <span>{num(t.n)}</span>
              </div>
            </td>
            <td>{share(t.n, total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Weekly({ d, top, colorOf }: { d: Payload; top: string[]; colorOf: (k: string) => string }) {
  const rows = useMemo(() => {
    if (!d.weekly.length) return []
    // every week in the range, including weeks with no cases
    const first = d.weekly[0].week
    const lastWeek = d.weekly[d.weekly.length - 1].week
    const by = new Map<string, Record<string, number | string>>()
    for (let w = first; w <= lastWeek; w = shift(w, 7)) by.set(w, { week: w })
    for (const r of d.weekly) {
      const row = by.get(r.week)!
      const k = top.includes(r.key) ? r.key : REST.key
      row[k] = ((row[k] as number) ?? 0) + r.n
    }
    return [...by.values()]
  }, [d, top])
  const hasRest = d.types.length > top.length
  const from = d.from ?? d.extent.first
  const to = d.to ?? d.extent.last
  const partial = [weekStart(from) !== from && 'first', shift(weekStart(to), 6) !== to && 'last'].filter(Boolean)
  return (
    <div className="cs-chart">
      <ResponsiveContainer width="100%" height={170}>
        <BarChart data={rows} margin={{ top: 4, right: 0, left: -8, bottom: 0 }} barCategoryGap={rows.length > 40 ? 1 : '18%'}>
          <CartesianGrid vertical={false} stroke="#eeeeef" />
          <XAxis dataKey="week" tick={AXIS} tickFormatter={(v) => shortDay(String(v))} axisLine={false} tickLine={false} minTickGap={28} />
          <YAxis tick={AXIS} axisLine={false} tickLine={false} width={48} tickFormatter={(v) => num(Number(v))} />
          <Tooltip {...tip} labelFormatter={(l) => `Week of ${wkY(String(l))}`} formatter={(v, n) => [num(Number(v)), n]} cursor={{ fill: 'rgba(1,3,7,0.04)' }} />
          {top.map((k) => {
            const t = d.types.find((x) => x.key === k)!
            return <Bar key={k} dataKey={k} name={typeName(t)} stackId="t" fill={colorOf(k)} isAnimationActive={false} />
          })}
          {hasRest && <Bar dataKey={REST.key} name={`${REST.name} (${d.types.length - top.length})`} stackId="t" fill={REST.color} isAnimationActive={false} />}
        </BarChart>
      </ResponsiveContainer>
      <ul className="cs-legend">
        {top.map((k) => (
          <li key={k}><i style={{ background: colorOf(k) }} />{typeName(d.types.find((x) => x.key === k)!)}</li>
        ))}
        {hasRest && <li><i style={{ background: REST.color }} />{REST.name}: {d.types.filter((t) => !top.includes(t.key)).map((t) => t.key).join(', ')}</li>}
      </ul>
      <p className="cs-caption">
        Cases by week of Case Created Date (weeks start Monday), stacked by Salesforce Type. The {TOP_N} largest types are shown on their own, the rest together.
        {partial.length > 0 && <> The {partial.join(' and ')} week {partial.length > 1 ? 'are' : 'is'} only partly inside the range.</>}
      </p>
    </div>
  )
}

export default function CasesPage() {
  const [params, setParams] = useSearchParams()
  const from = params.get('from')
  const to = params.get('to')
  const setRange = (f: string | null, t: string | null) => {
    const next: Record<string, string> = {}
    if (f) next.from = f
    if (t) next.to = t
    setParams(next, { replace: true })
  }
  const [d, setD] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    setError(null)
    setLoading(true)
    const q = new URLSearchParams()
    if (from) q.set('from', from)
    if (to) q.set('to', to)
    fetch(`/api/explore/cases?${q}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({ error: `HTTP ${r.status}` }))
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`)
        return body as Payload
      })
      .then(setD, (e: Error) => setError(e.message))
      .finally(() => setLoading(false))
  }, [from, to])

  const top = useMemo(() => (d?.types ?? []).filter((t) => t.key !== 'blank').slice(0, TOP_N).map((t) => t.key), [d])
  const colorOf = (k: string) => {
    const i = top.indexOf(k)
    return i >= 0 ? PALETTE[i] : REST.color
  }
  // average over the days in the range (partial weeks at either end would understate a per-week count)
  const days = d ? (new Date(`${d.to ?? d.extent.last}T00:00:00Z`).getTime() - new Date(`${d.from ?? d.extent.first}T00:00:00Z`).getTime()) / 864e5 + 1 : 0
  const spam = d?.types.find((t) => t.key === 'SP')?.n ?? 0
  const lead = d?.types[0]

  return (
    <div className="page cs-page">
      <header className="page-header">
        <div className="ui-eyebrow">Explore</div>
        <h1 className="page-title">Cases</h1>
        <p className="page-subtitle">
          Every case received, split by Salesforce Type. Spam is included: this is everything that came in. Type AS is split into AS-SR · After Sales Services (boutique and WeChat repair intake records, subject SR-…) and AS · After Sales Enquiries (customers writing in).
          {d && <> Cases created from {wkY(d.extent.first)} to {wkY(d.extent.last)}, from {d.target_label}.</>}
        </p>
      </header>

      <DateFilter d={d} from={from} to={to} onChange={setRange} />

      {error && <div className="cs-error">Could not load cases: {error}</div>}
      {!d && !error && <div className="cs-loading"><Loader2 size={16} className="cs-spin" /> Reading cases from Snowflake</div>}

      {d && (
        <div className={loading ? 'cs-body is-loading' : 'cs-body'}>
          {/* the weekly chart sits under the headline figures and takes their width */}
          <div className="cs-lead">
            <div className="cs-kpis">
              <div><span className="cs-kpi-value">{num(d.total)}</span><span className="cs-kpi-label">Cases received</span></div>
              <div><span className="cs-kpi-value">{days > 0 ? num(Math.round((d.total / days) * 7)) : '–'}</span><span className="cs-kpi-label">Per week, on average</span></div>
              <div><span className="cs-kpi-value">{num(d.types.length)}</span><span className="cs-kpi-label">Salesforce Types</span></div>
              {lead && (
                <div><span className="cs-kpi-value">{lead.key} <small>{pct(lead.n / Math.max(1, d.total))}</small></span><span className="cs-kpi-label">Largest type</span></div>
              )}
              <div><span className="cs-kpi-value">{num(spam)} <small>{pct(spam / Math.max(1, d.total))}</small></span><span className="cs-kpi-label">Spam (SP)</span></div>
            </div>
            {d.total > 0 && (
              <div className="cs-weekly">
                <div className="cs-weekly-label">Cases received per week, by type</div>
                <Weekly d={d} top={top} colorOf={colorOf} />
              </div>
            )}
          </div>

          {d.total === 0 ? (
            <div className="cs-empty">No cases were received in this range.</div>
          ) : (
            <>
              <section className="cs-section">
                <div className="ui-eyebrow">Split</div>
                <h2 className="cs-h2">Cases received by Salesforce Type</h2>
                <Split types={d.types} total={d.total} colorOf={colorOf} />
              </section>
            </>
          )}
        </div>
      )}
    </div>
  )
}
