import { useState, type ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AXIS, GOLD, INK, num, pct } from '../../components/ui/format'
import { PerfTable, SpeedChart } from '../explore/components'
import { gold, PRIOR, SEGMENTS, segLabel, TEAM_KINDS, tip, withShare, wk, type BucketRow, type GoldPerf } from './data'
import '../PlaceholderPage.css'
import './performance.css'

const TEAM_COLORS = ['#010307', '#6c6d70', '#bcbdbf']
const { sla_hours: SLA, target_hours: TARGET } = gold.meta

/** Change vs the previous 30 days, worded so the direction is unambiguous (faster / slower, up / down). */
export function Delta({ now, before, unit, lowerIsBetter = true, asPct = false }: { now: number | null; before: number | null; unit?: string; lowerIsBetter?: boolean; asPct?: boolean }) {
  if (now == null || before == null) return null
  const d = now - before
  const flat = Math.abs(d) < (asPct ? 0.0005 : 0.05)
  const better = lowerIsBetter ? d < 0 : d > 0
  const prev = asPct ? pct(before, 1) : `${before}${unit ?? ''}`
  const txt = flat
    ? 'Unchanged'
    : asPct
      ? `${d > 0 ? 'Up' : 'Down'} ${Math.abs(d * 100).toFixed(1)} pts`
      : `${Math.abs(d).toFixed(1)}${unit ?? ''} ${d < 0 ? 'faster' : 'slower'}`
  return (
    <span className={`pf-delta${flat ? '' : better ? ' is-better' : ' is-worse'}`} title={`Previous 30 days (${PRIOR}): ${prev}`}>
      {txt} {flat ? 'vs' : asPct ? 'on' : 'than'} the previous 30 days ({prev})
    </span>
  )
}

export function Kpis({ items }: { items: { label: string; value: ReactNode; sub?: ReactNode }[] }) {
  return (
    <div className="ui-stats">
      {items.map((i) => (
        <div className="ui-stat" key={i.label}>
          <div className="ui-stat-value">{i.value}</div>
          <div className="ui-stat-label">{i.label}</div>
          {i.sub && <div className="ui-stat-sub">{i.sub}</div>}
        </div>
      ))}
    </div>
  )
}

/** Weekly median resolution (line) over resolved volume (bars), with 24h ambition and 48h SLA lines. */
export function MedianTrend({ height = 280 }: { height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={gold.weekly} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="#f2f2f3" vertical={false} />
        <XAxis dataKey="week" tickFormatter={wk} tick={AXIS} minTickGap={30} />
        <YAxis yAxisId="h" tick={AXIS} unit="h" domain={[0, 60]} />
        <YAxis yAxisId="n" orientation="right" tick={AXIS} tickFormatter={num} />
        <Tooltip {...tip} labelFormatter={(l) => `Closed week of ${wk(String(l))}`} />
        <Bar yAxisId="n" dataKey="resolved" name="Resolved cases" fill="#ececed" />
        <ReferenceLine yAxisId="h" y={SLA} stroke={GOLD} strokeDasharray="4 3" label={{ value: `${SLA}h SLA`, fontSize: 10, fill: '#6c6d70', position: 'insideTopRight' }} />
        <ReferenceLine yAxisId="h" y={TARGET} stroke="#a2a3a4" strokeDasharray="2 3" label={{ value: `${TARGET}h ambition`, fontSize: 10, fill: '#6c6d70', position: 'insideTopRight' }} />
        <Line yAxisId="h" dataKey="median_h" name="Median hours" stroke={INK} strokeWidth={2} dot={false} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

/** Weekly share resolved within 24h and within 48h. */
export function WithinTrend({ height = 240 }: { height?: number }) {
  const data = gold.weekly.map((w) => ({ week: w.week, within_48h: w.breach == null ? null : 1 - w.breach, within_24h: w.within_24h }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="#f2f2f3" vertical={false} />
        <XAxis dataKey="week" tickFormatter={wk} tick={AXIS} minTickGap={30} />
        <YAxis tick={AXIS} tickFormatter={(v) => pct(v)} domain={[0.4, 0.9]} />
        <Tooltip {...tip} formatter={(v) => pct(Number(v), 1)} labelFormatter={(l) => `Closed week of ${wk(String(l))}`} />
        <Line dataKey="within_48h" name={`Within ${SLA}h (SLA)`} stroke={INK} strokeWidth={2} dot={false} />
        <Line dataKey="within_24h" name={`Within ${TARGET}h (ambition)`} stroke={GOLD} strokeWidth={2} dot={false} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

/** Histogram of buckets stacked by team kind; buckets past the SLA are labelled in gold. */
export function BucketChart({ rows, breachFrom, height = 280 }: { rows: BucketRow[]; breachFrom: string; height?: number }) {
  const idx = rows.findIndex((r) => r.bucket === breachFrom)
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="#f2f2f3" vertical={false} />
        <XAxis dataKey="bucket" tick={({ x, y, payload, index }) => (
          <text x={x} y={Number(y) + 12} textAnchor="middle" fontSize={11} fill={idx >= 0 && index >= idx ? '#8a6a14' : '#6c6d70'}>{payload.value}</text>
        )} interval={0} />
        <YAxis tick={AXIS} tickFormatter={num} />
        <Tooltip {...tip} formatter={(v) => num(Number(v))} />
        {idx >= 0 && <ReferenceLine x={breachFrom} stroke={GOLD} strokeDasharray="4 3" />}
        {TEAM_KINDS.map((k, i) => (
          <Bar key={k} dataKey={k} stackId="t" fill={TEAM_COLORS[i]} />
        ))}
        <Legend wrapperStyle={{ fontSize: 11 }} />
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Daily open backlog split by age against target and SLA. */
export function BacklogChart({ height = 280 }: { height?: number }) {
  const data = gold.backlog.map((b) => ({
    day: b.day,
    [`Under ${TARGET}h`]: b.open_cases - b.open_over_target,
    [`${TARGET}–${SLA}h`]: b.open_over_target - b.open_overdue,
    [`Over ${SLA}h`]: b.open_overdue,
  }))
  const keys = [`Over ${SLA}h`, `${TARGET}–${SLA}h`, `Under ${TARGET}h`]
  const colors = [GOLD, '#6c6d70', INK]
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="#f2f2f3" vertical={false} />
        <XAxis dataKey="day" tickFormatter={wk} tick={AXIS} minTickGap={40} />
        <YAxis tick={AXIS} tickFormatter={num} />
        <Tooltip {...tip} formatter={(v) => num(Number(v))} labelFormatter={(l) => wk(String(l))} />
        {keys.map((k, i) => (
          <Area key={k} type="monotone" dataKey={k} stackId="1" stroke={colors[i]} fill={colors[i]} fillOpacity={0.85} />
        ))}
        <Legend wrapperStyle={{ fontSize: 11 }} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

/** Weekly breached cases (bars) and breach rate (line). */
export function BreachTrend({ height = 280 }: { height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={gold.weekly} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="#f2f2f3" vertical={false} />
        <XAxis dataKey="week" tickFormatter={wk} tick={AXIS} minTickGap={30} />
        <YAxis yAxisId="n" tick={AXIS} tickFormatter={num} />
        <YAxis yAxisId="r" orientation="right" tick={AXIS} tickFormatter={(v) => pct(v)} domain={[0, 0.5]} />
        <Tooltip {...tip} formatter={(v, n) => (n === 'Breach rate' ? pct(Number(v), 1) : num(Number(v)))} labelFormatter={(l) => `Closed week of ${wk(String(l))}`} />
        <Bar yAxisId="n" dataKey="breached" name={`Closed after ${SLA}h`} fill={GOLD} />
        <Line yAxisId="r" dataKey="breach" name="Breach rate" stroke={INK} strokeWidth={2} dot={false} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

/** First response vs resolution median per segment. */
export function ResponseVsResolution({ rows, height = 220 }: { rows: GoldPerf[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 0 }} barGap={2}>
        <CartesianGrid stroke="#f2f2f3" horizontal={false} />
        <XAxis type="number" tick={AXIS} unit="h" />
        <YAxis type="category" dataKey="label" tick={AXIS} width={140} />
        <Tooltip {...tip} formatter={(v) => `${v}h`} />
        <Bar dataKey="first_response_h" name="Median first response" fill="#bcbdbf" barSize={10} />
        <Bar dataKey="median_h" name="Median resolution" fill={INK} barSize={10} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Segment switcher: one dimension at a time, table + speed chart. */
export function SegmentExplorer({ mode }: { mode: 'speed' | 'breach' }) {
  const [seg, setSeg] = useState<(typeof SEGMENTS)[number]['id']>('team_kind')
  const rows = withShare(gold.segments[seg]).map((r) => ({ ...r, label: segLabel(r) }))
  const sorted = mode === 'breach' ? [...rows].sort((a, b) => (b.breach ?? 0) - (a.breach ?? 0)) : rows
  const label = SEGMENTS.find((s) => s.id === seg)!.label
  return (
    <>
      <div className="ex-toggle pf-tabs" role="group" aria-label="Dimension">
        {SEGMENTS.map((s) => (
          <button key={s.id} type="button" className={seg === s.id ? 'is-on' : ''} onClick={() => setSeg(s.id)}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="ui-grid-2">
        <div className="ui-card">
          <div className="ui-card-title">{mode === 'breach' ? `Breach rate by ${label.toLowerCase()}` : `Time-to-resolution by ${label.toLowerCase()}`}</div>
          <PerfTable rows={sorted} overall={gold.overall} label={label} />
          <div className="ui-card-note">Gold breach bars are worse than the overall rate (grey tick). All genuine cases in the period.</div>
        </div>
        <div className="ui-card">
          <div className="ui-card-title">Median vs P90</div>
          <SpeedChart rows={sorted.slice(0, 10)} sla={SLA} height={Math.max(220, sorted.slice(0, 10).length * 34)} />
        </div>
      </div>
    </>
  )
}

/** Shown instead of a detail page when the active target only has the case fact (no dimensions). */
export function NeedsStar({ title }: { title: string }) {
  return (
    <div className="page">
      <header className="page-header">
        <div className="ui-eyebrow">Performance</div>
        <h1 className="page-title">{title}</h1>
        <p className="page-subtitle">
          This page needs the full star schema (dimensions and the daily backlog). The current data comes from {gold.meta.target_label ?? gold.meta.target}, which only has the case fact table, so only the time-to-resolution KPI on the Customer Care Overview is available.
        </p>
      </header>
      <section className="placeholder-panel">
        <span className="placeholder-caption">Not available for this target</span>
      </section>
    </div>
  )
}
