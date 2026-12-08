import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import {
  Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from 'recharts'
import { Formula } from '../../components/ui'
import SrToggle, { useIncludeSr } from '../../components/SrToggle'
import { AXIS, GOLD, num, pct } from '../../components/ui/format'
import { KPIS } from '../data-activation/model'
import { tip, wkY } from './data'
import '../PlaceholderPage.css'
import './TimeToResolutionPage.css'

/** within_48h is over cases with a care SLA; null for a group that has none (After Sales Services). */
interface Stats { cases: number; no_sla: number; total_h: number; median_h: number; mean_h: number; p90_h: number; within_48h: number | null }
interface TypeRow extends Stats { key: string; label: string | null }
interface MonthRow extends Stats { month: string; key: string }
type Dim = 'type' | 'channel'
interface Payload {
  target_label: string
  sla_hours: number
  dim: Dim
  dim_label: string
  dimensions: Record<Dim, string>
  overall: Stats & { from_month: string; last_closed: string; as_of: string }
  groups: TypeRow[]
  monthly: MonthRow[]
  months: string[]
  partial_month: string | null
  include_sr: boolean
  /** closed after-sales workshop repair records in the window, shown or not */
  sr_closed: number
}

const TTR = KPIS.find((k) => k.id === 'ttr')!
type Quad = 'common_long' | 'rare_long' | 'common_short' | 'rare_short'
const QUADS: Record<Quad, { label: string; note: string; color: string }> = {
  rare_long: { label: 'Rare · long', note: 'Few cases, each slow: look at the process for these', color: '#c9b27a' },
  common_long: { label: 'Common · long', note: 'Many cases, each slow: where most time goes', color: '#9b4a3f' },
  rare_short: { label: 'Rare · short', note: 'Few cases, quickly closed', color: '#a2a3a4' },
  common_short: { label: 'Common · short', note: 'Many cases, quickly closed: candidates for automation', color: '#2f6b3a' },
}
// Series colours avoid the SLA gold (#e3b339) so the dashed SLA line stays distinct.
const STACK = ['#010307', '#6c6d70', '#c9b27a', '#a2a3a4', '#6f8296', '#d7d8d9']
const TOP_N = 5

const hours = (h: number | null | undefined) => (h == null ? '–' : h < 72 ? `${h.toFixed(h < 10 ? 1 : 0)}h` : `${(h / 24).toFixed(h < 240 ? 1 : 0)} days`)
const caseDays = (h: number) => `${num(Math.round(h / 24))} case-days`
const typeName = (t: { key: string; label: string | null }) => (t.label ? `${t.key} · ${t.label}` : t.key)

/** Wording per split, so every heading names what the chart is split by. */
const NOUN: Record<Dim, { one: string; many: string }> = { type: { one: 'case type', many: 'case types' }, channel: { one: 'channel', many: 'channels' } }
const monthLabel = (m: string) => new Date(`${m}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })
// Readable ticks on the log axes, limited to the data range.
const VOLUME_TICKS = [10, 30, 100, 300, 1000, 3000, 10000, 30000, 100000]
const HOUR_TICKS = [6, 12, 24, 48, 96, 168, 336, 720, 1440, 2880]
const within = (ticks: number[], [lo, hi]: number[]) => ticks.filter((v) => v >= lo && v <= hi)
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

interface LabelProps { x?: number; y?: number; width?: number; height?: number; value?: string | number }
type Placed = Map<string, { x: number; y: number; w: number }>
interface Bounds { left: number; right: number; top: number; bottom: number }

const CHAR_W = 6.2 // approximate width of one 11px character
const QUAD_MARGIN = { top: 30, right: 28, bottom: 28, left: 12 }
const Y_AXIS_W = 64

/** Type code next to its bubble: above it when free, else right, left or below. A spot is only used when the
 *  text fits inside the plot and does not overlap another label. Positions are kept per label, so recharts
 *  drawing a label more than once does not make it collide with itself. */
function BubbleLabel({ x = 0, y = 0, width = 0, height = 0, value, placed, bounds }: LabelProps & { placed: Placed; bounds: Bounds }) {
  const text = String(value ?? '')
  const w = text.length * CHAR_W
  const cx = x + width / 2
  const r = Math.max(width, height) / 2
  const spots = [
    { x: cx, y: y - 6, anchor: 'middle' as const, left: cx - w / 2, right: cx + w / 2 },
    { x: cx + r + 6, y: y + height / 2 + 4, anchor: 'start' as const, left: cx + r + 6, right: cx + r + 6 + w },
    { x: cx - r - 6, y: y + height / 2 + 4, anchor: 'end' as const, left: cx - r - 6 - w, right: cx - r - 6 },
    { x: cx, y: y + height + 13, anchor: 'middle' as const, left: cx - w / 2, right: cx + w / 2 },
  ]
  const fits = (sp: (typeof spots)[number]) => sp.left >= bounds.left && sp.right <= bounds.right && sp.y - 10 >= bounds.top && sp.y <= bounds.bottom
  const clear = (sp: (typeof spots)[number]) =>
    [...placed].every(([k, q]) => k === text || sp.right < q.x - q.w / 2 - 4 || sp.left > q.x + q.w / 2 + 4 || Math.abs(q.y - sp.y) > 12)
  const free = spots.find((sp) => fits(sp) && clear(sp)) ?? spots.find(fits) ?? spots[0]
  placed.set(text, { x: (free.left + free.right) / 2, y: free.y, w })
  return <text x={free.x} y={free.y} textAnchor={free.anchor} fontSize={11} fill="#36383c">{text}</text>
}

/** Width of an element, kept up to date (the plot bounds for label placement depend on it). */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

/** Volume against time per case: bubble area is the type's total time to resolution. */
function QuadChart({ types, dim, sla }: { types: TypeRow[]; dim: Dim; sla: number }) {
  const pts = types.filter((t) => t.cases > 0 && t.mean_h > 0)
  const xSplit = median(pts.map((t) => t.cases))
  const ySplit = median(pts.map((t) => t.mean_h))
  const quad = (t: TypeRow): Quad => (t.cases >= xSplit ? (t.mean_h >= ySplit ? 'common_long' : 'common_short') : t.mean_h >= ySplit ? 'rare_long' : 'rare_short')
  const data = pts.map((t) => ({ ...t, x: t.cases, y: t.mean_h, z: t.total_h, quad: quad(t) }))
  const groups = (Object.keys(QUADS) as Quad[]).map((q) => ({ q, data: data.filter((d) => d.quad === q) }))
  const placed: Placed = new Map() // label positions already used in this render
  const [ref, chartW] = useWidth()
  const H = 440
  // Plot area inside the chart; the top strip is left to the quadrant tags.
  const bounds: Bounds = { left: QUAD_MARGIN.left + Y_AXIS_W, right: chartW - QUAD_MARGIN.right, top: QUAD_MARGIN.top + 4, bottom: H - QUAD_MARGIN.bottom - 30 }
  const xs = data.map((d) => d.x)
  const ys = data.map((d) => d.y)
  const xDom = [Math.min(...xs) / 1.6, Math.max(...xs) * 2]
  const yDom = [Math.min(...ys) / 1.6, Math.max(...ys) * 2.4] // headroom so the largest bubble clears the quadrant label
  return (
    <div className="ttr-quad">
      <div className="ttr-quad-chart" ref={ref}>
        <span className="ttr-quad-tag is-tl">{QUADS.rare_long.label}</span>
        <span className="ttr-quad-tag is-tr">{QUADS.common_long.label}</span>
        <span className="ttr-quad-tag is-bl">{QUADS.rare_short.label}</span>
        <span className="ttr-quad-tag is-br">{QUADS.common_short.label}</span>
        <ResponsiveContainer width="100%" height={H}>
          <ScatterChart margin={QUAD_MARGIN}>
            <CartesianGrid stroke="#f2f2f3" />
            <XAxis type="number" dataKey="x" scale="log" domain={xDom} allowDataOverflow ticks={within(VOLUME_TICKS, xDom)} tick={AXIS} tickFormatter={(v) => num(Math.round(v))}
              label={{ value: 'Case volume (cases closed, log scale)', position: 'bottom', offset: 10, fontSize: 11, fill: '#6c6d70' }} />
            <YAxis type="number" dataKey="y" scale="log" domain={yDom} allowDataOverflow ticks={within(HOUR_TICKS, yDom)} tick={AXIS} tickFormatter={(v) => hours(v)} width={Y_AXIS_W}
              label={{ value: 'Time per case (average, log scale)', angle: -90, position: 'insideLeft', offset: 4, fontSize: 11, fill: '#6c6d70', style: { textAnchor: 'middle' } }} />
            <ZAxis type="number" dataKey="z" range={[60, 2400]} />
            <ReferenceLine x={xSplit} stroke="#bcbdbf" strokeDasharray="4 3" />
            <ReferenceLine y={ySplit} stroke="#bcbdbf" strokeDasharray="4 3" />
            {sla >= yDom[0] && sla <= yDom[1] && (
              <ReferenceLine y={sla} stroke={GOLD} strokeDasharray="5 4" strokeWidth={1.4}
                label={{ value: `${sla}h SLA`, position: 'insideBottomLeft', fontSize: 10, fill: '#8a6a14' }} />
            )}
            <Tooltip
              {...tip}
              cursor={{ strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                const d = active && payload?.[0]?.payload
                if (!d) return null
                return (
                  <div className="ttr-tip">
                    <b>{typeName(d)}</b>
                    <span>{QUADS[d.quad as Quad].label}</span>
                    <span>{num(d.cases)} cases closed</span>
                    <span>{hours(d.mean_h)} average · {hours(d.median_h)} median</span>
                    <span>{caseDays(d.total_h)} in total</span>
                  </div>
                )
              }}
            />
            {groups.map((g) => (
              <Scatter key={g.q} data={g.data} fill={QUADS[g.q].color} fillOpacity={0.75} stroke={QUADS[g.q].color} isAnimationActive={false}>
                <LabelList dataKey="key" content={(p) => <BubbleLabel {...(p as LabelProps)} placed={placed} bounds={bounds} />} />
              </Scatter>
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <ul className="ttr-quad-legend">
        {(['common_long', 'rare_long', 'common_short', 'rare_short'] as Quad[]).map((q) => (
          <li key={q}>
            <i style={{ background: QUADS[q].color }} />
            <b>{QUADS[q].label}</b>
            <span>{QUADS[q].note}</span>
            <em>{groups.find((g) => g.q === q)!.data.map((d) => d.key).join(', ') || '–'}</em>
          </li>
        ))}
      </ul>
      <p className="ttr-caption">
        Quadrants split at the median {NOUN[dim].one}: {num(Math.round(xSplit))} cases and {hours(ySplit)} per case (grey dashed lines); the gold dashed line is the {sla}h SLA. Bubble area is the {NOUN[dim].one}&rsquo;s total time to resolution
        (cases × average time), so a small dot can still sit top right. Time is elapsed calendar time from creation to closure, not agent handling time.
      </p>
    </div>
  )
}

/** Types ranked by total time to resolution, with the running share (Pareto). */
function Ranking({ types, total, dimLabel }: { types: TypeRow[]; total: number; dimLabel: string }) {
  const max = Math.max(...types.map((t) => t.total_h))
  let running = 0
  return (
    <table className="ttr-rank">
      <thead>
        <tr>
          <th>{dimLabel}</th>
          <th className="is-bar">Total time to resolution (case-days)</th>
          <th>Share</th>
          <th>Cumulative</th>
          <th>Cases</th>
          <th>Average</th>
          <th>Median</th>
          <th>Within 48h</th>
        </tr>
      </thead>
      <tbody>
        {types.map((t) => {
          running += t.total_h
          return (
            <tr key={t.key}>
              <th>{typeName(t)}</th>
              <td className="is-bar">
                <div className="ttr-bar-cell">
                  <span className="ttr-bar"><i style={{ width: `${(t.total_h / max) * 100}%` }} /></span>
                  <span>{num(Math.round(t.total_h / 24))}</span>
                </div>
              </td>
              <td>{pct(t.total_h / total, t.total_h / total < 0.01 ? 1 : 0)}</td>
              <td className="is-muted">{pct(running / total)}</td>
              <td>{num(t.cases)}</td>
              <td>{hours(t.mean_h)}</td>
              <td>{hours(t.median_h)}</td>
              <td>{t.within_48h == null ? <span className="ttr-nosla" title="Workshop repair records: the 48h care SLA does not apply">No SLA</span> : pct(t.within_48h)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

type Metric = 'total' | 'cases' | 'mean'
const METRICS: { id: Metric; label: string }[] = [
  { id: 'total', label: 'Total time (case-days)' },
  { id: 'cases', label: 'Cases closed' },
  { id: 'mean', label: 'Average time per case' },
]

/** Month of closure by Salesforce Type: the largest types by total time, the rest grouped. */
function Monthly({ d }: { d: Payload }) {
  const [metric, setMetric] = useState<Metric>('total')
  const top = d.groups.slice(0, TOP_N).map((t) => t.key)
  const rest = `Other ${NOUN[d.dim].many}`
  const series = [...top, ...(d.groups.length > TOP_N ? [rest] : [])]
  const rows = useMemo(
    () =>
      d.months.map((m) => {
        const inMonth = d.monthly.filter((r) => r.month === m)
        const row: Record<string, string | number | null> = { month: m }
        for (const s of series) {
          const rs = s === rest ? inMonth.filter((r) => !top.includes(r.key)) : inMonth.filter((r) => r.key === s)
          const cases = rs.reduce((a, r) => a + r.cases, 0)
          const totalH = rs.reduce((a, r) => a + r.total_h, 0)
          row[s] = metric === 'total' ? Math.round(totalH / 24) : metric === 'cases' ? cases : cases ? +(totalH / cases).toFixed(1) : null
        }
        return row
      }),
    [d, metric],
  )
  const fmt = (v: number) => (metric === 'mean' ? hours(v) : num(v))
  // Log domain for the average view, always wide enough to show the SLA line.
  const means = rows.flatMap((r) => series.map((s) => r[s])).filter((v): v is number => typeof v === 'number' && v > 0)
  const meanDom = [Math.min(d.sla_hours, ...means) / 1.5, Math.max(d.sla_hours, ...means) * 1.5]
  return (
    <>
      <div className="ttr-toggle" role="tablist">
        {METRICS.map((m) => (
          <button key={m.id} type="button" role="tab" aria-selected={metric === m.id} className={metric === m.id ? 'is-on' : ''} onClick={() => setMetric(m.id)}>{m.label}</button>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={300}>
        {metric === 'mean' ? (
          <LineChart data={rows} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
            <CartesianGrid stroke="#f2f2f3" vertical={false} />
            <XAxis dataKey="month" tick={AXIS} tickFormatter={monthLabel} />
            <YAxis tick={AXIS} scale="log" domain={meanDom} allowDataOverflow ticks={within(HOUR_TICKS, meanDom)} tickFormatter={(v) => hours(v)} width={64}
              label={{ value: 'Average per case (log scale)', angle: -90, position: 'insideLeft', offset: 4, fontSize: 11, fill: '#6c6d70', style: { textAnchor: 'middle' } }} />
            <Tooltip {...tip} labelFormatter={(l) => monthLabel(String(l))} formatter={(v, n) => [v == null ? '–' : hours(Number(v)), n]} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <ReferenceLine y={d.sla_hours} stroke={GOLD} strokeDasharray="5 4" strokeWidth={1.4}
              label={{ value: `${d.sla_hours}h SLA`, position: 'insideTopRight', fontSize: 10, fill: '#8a6a14' }} />
            {series.map((s, i) => <Line key={s} dataKey={s} stroke={STACK[i]} strokeWidth={1.8} dot={false} connectNulls isAnimationActive={false} />)}
          </LineChart>
        ) : (
          <BarChart data={rows} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
            <CartesianGrid stroke="#f2f2f3" vertical={false} />
            <XAxis dataKey="month" tick={AXIS} tickFormatter={monthLabel} />
            <YAxis tick={AXIS} tickFormatter={(v) => fmt(Number(v))} width={64} />
            <Tooltip {...tip} labelFormatter={(l) => monthLabel(String(l))} formatter={(v, n) => [fmt(Number(v)), n]} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {series.map((s, i) => <Bar key={s} dataKey={s} stackId="t" fill={STACK[i]} isAnimationActive={false} maxBarSize={44} />)}
          </BarChart>
        )}
      </ResponsiveContainer>
      <p className="ttr-caption">
        By month the case was closed. The {TOP_N} {NOUN[d.dim].many} with the most total time are shown on their own; the rest are grouped.
        {d.partial_month && <> {monthLabel(d.partial_month)} is only covered up to the extract date.</>}
      </p>
    </>
  )
}

const DIMS: { id: Dim; label: string }[] = [
  { id: 'type', label: 'Salesforce Type' },
  { id: 'channel', label: 'Channel' },
]

/** Horizontal select bar: which dimension the whole page is split by, and whether workshop repairs are in. */
function SplitBar({ dim, onChange, sr, onSr, srClosed }: { dim: Dim; onChange: (d: Dim) => void; sr: boolean; onSr: (v: boolean) => void; srClosed?: number }) {
  return (
    <div className="ttr-split">
      <span role="presentation">Split by</span>
      <span className="ttr-split-tabs" role="tablist" aria-label="Split by">
        {DIMS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={dim === x.id} className={dim === x.id ? 'is-on' : ''} onClick={() => onChange(x.id)}>
            {x.label}
          </button>
        ))}
      </span>
      <SrToggle on={sr} onChange={onSr} count={srClosed} />
    </div>
  )
}

export default function TimeToResolutionPage() {
  const [params, setParams] = useSearchParams()
  const dim: Dim = params.get('by') === 'channel' ? 'channel' : 'type'
  const setDim = (x: Dim) => setParams(x === 'type' ? {} : { by: x }, { replace: true })
  // workshop repair records are off by default: they dominate the totals
  const [sr, setSr] = useIncludeSr()
  const [d, setD] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setD(null)
    setError(null)
    fetch(`/api/performance/ttr?by=${dim}&sr=${sr ? 1 : 0}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({ error: `HTTP ${r.status}` }))
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`)
        return body as Payload
      })
      .then(setD, (e: Error) => setError(e.message))
  }, [dim, sr])

  const o = d?.overall
  // Customer extracts can stop recording closures well before the extract date.
  const gapDays = o ? (new Date(o.as_of).getTime() - new Date(o.last_closed).getTime()) / 864e5 : 0
  const top = d?.groups[0]

  return (
    <div className="page ttr-page">
      <header className="page-header">
        <div className="ui-eyebrow">Performance</div>
        <h1 className="page-title">Time to Resolution</h1>
        <p className="page-subtitle">
          Which case types and channels take the most time to close in total, and whether that comes from how many cases there are or how long each one takes.
          {o && <> Genuine cases closed from {monthLabel(o.from_month)} to {wkY(o.last_closed.slice(0, 10))}, from {d!.target_label}.</>}
        </p>
        {TTR.formula && (
          <div className="ttr-formula">
            <Formula f={TTR.formula} block /> Closed cases only; cases closed as irrelevant (spam) are excluded.
            {d && d.sr_closed > 0 && (d.include_sr ? (
              <> Type AS is split: AS-SR · After Sales Services are {num(d.sr_closed)} boutique and WeChat repair intake records (subject SR-…) that close when the piece comes back from the workshop; AS · After Sales Enquiries are customers writing in. Both count in every figure, but the 48h SLA share is over cases with an SLA only.</>
            ) : (
              <> After Sales Services (SR) are hidden: {num(d.sr_closed)} boutique and WeChat repair intake records that close when the piece comes back from the workshop. Turn them on above to include them. AS is After Sales Enquiries.</>
            ))}
          </div>
        )}
      </header>

      <SplitBar dim={dim} onChange={setDim} sr={sr} onSr={setSr} srClosed={d?.sr_closed} />

      {error && <div className="ttr-error">Could not load time to resolution: {error}</div>}
      {!d && !error && <div className="ttr-loading"><Loader2 size={16} className="ttr-spin" /> Reading closed cases from Snowflake</div>}

      {d && o && (
        <>
          {gapDays > 14 && (
            <div className="ttr-warn">
              The latest Case Closed Date in this data is {wkY(o.last_closed.slice(0, 10))}, {Math.round(gapDays)} days before the extract ({wkY(o.as_of.slice(0, 10))}).
              Closures after that date are missing, so the last months are incomplete.
            </div>
          )}
          <div className="ttr-kpis">
            <div><span className="ttr-kpi-value">{num(o.cases)}</span><span className="ttr-kpi-label">Cases closed</span></div>
            <div><span className="ttr-kpi-value">{hours(o.median_h)}</span><span className="ttr-kpi-label">Median per case</span></div>
            <div><span className="ttr-kpi-value">{hours(o.mean_h)}</span><span className="ttr-kpi-label">Average per case</span></div>
            <div><span className="ttr-kpi-value">{pct(o.within_48h, 1)}</span><span className="ttr-kpi-label">Within {d.sla_hours}h{o.no_sla > 0 && <> · SLA cases</>}</span></div>
            {top && (
              <div className="is-lead">
                <span className="ttr-kpi-value">{top.key} <small>{pct(top.total_h / o.total_h)}</small></span>
                <span className="ttr-kpi-label">Largest share of total time</span>
              </div>
            )}
          </div>

          <section className="ttr-section">
            <div className="ui-eyebrow">Volume vs effort</div>
            <h2 className="ttr-h2">Where the time goes by {NOUN[d.dim].one}</h2>
            <QuadChart types={d.groups.filter((t) => t.key !== 'blank')} dim={d.dim} sla={d.sla_hours} />
          </section>

          <section className="ttr-section">
            <div className="ui-eyebrow">Cumulative</div>
            <h2 className="ttr-h2">{NOUN[d.dim].many[0].toUpperCase() + NOUN[d.dim].many.slice(1)} ranked by total time to resolution</h2>
            <Ranking types={d.groups} total={o.total_h} dimLabel={d.dim_label} />
          </section>

          <section className="ttr-section">
            <div className="ui-eyebrow">Last 12 months</div>
            <h2 className="ttr-h2">By month of closure</h2>
            <Monthly d={d} />
          </section>
        </>
      )}
    </div>
  )
}
