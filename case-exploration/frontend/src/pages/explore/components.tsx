import { useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AXIS, GOLD, INK, num, pct, SERIES } from '../../components/ui/format'
import type { Perf, WeeklyRow } from './data'
import './explore.css'

const wk = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const tip = { contentStyle: { border: '1px solid #d7d8d9', borderRadius: 0, fontSize: 12 } }

export function PageHeader({ eyebrow, title, subtitle, chips }: { eyebrow: string; title: string; subtitle: string; chips: string[] }) {
  return (
    <header className="page-header">
      <div className="ui-eyebrow">{eyebrow}</div>
      <h1 className="page-title">{title}</h1>
      <p className="page-subtitle">{subtitle}</p>
      <div className="ui-chips">
        {chips.map((c) => (
          <span className="ui-chip" key={c}>{c}</span>
        ))}
      </div>
    </header>
  )
}

export function KpiStrip({ perf, sla }: { perf: Perf; sla: number }) {
  const items = [
    ['Cases analysed', num(perf.cases), 'spam excluded'],
    ['Median time-to-resolution', `${perf.median_h}h`, 'closed cases'],
    ['P90 time-to-resolution', `${perf.p90_h}h`, 'the slow tail'],
    [`Breached ${sla}h SLA`, pct(perf.breach, 1), 'closed cases'],
    ['Resolved within 24h', pct(perf.within_24h, 1), 'the ambition'],
    ['Still open', pct(perf.open_share, 1), 'at snapshot'],
  ]
  return (
    <div className="ui-stats">
      {items.map(([l, v, s]) => (
        <div className="ui-stat" key={l}>
          <div className="ui-stat-value">{v}</div>
          <div className="ui-stat-label">{l}</div>
          <div className="ui-stat-sub">{s}</div>
        </div>
      ))}
    </div>
  )
}

/** Weekly stacked area with a count / share toggle. */
export function WeeklyStack({ data, keys, height = 300, marks = [] }: { data: WeeklyRow[]; keys: string[]; height?: number; marks?: { week: string; label: string }[] }) {
  const [mode, setMode] = useState<'count' | 'share'>('count')
  const palette = keys.length > SERIES.length ? [...SERIES, '#d7d8d9', '#8a6a14', '#bcbdbf', '#4a4c50'] : SERIES
  return (
    <>
      <div className="ex-toggle" role="group" aria-label="Scale">
        {(['count', 'share'] as const).map((m) => (
          <button key={m} type="button" className={mode === m ? 'is-on' : ''} onClick={() => setMode(m)}>
            {m === 'count' ? 'Cases' : 'Share'}
          </button>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={data} stackOffset={mode === 'share' ? 'expand' : 'none'} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#f2f2f3" vertical={false} />
          <XAxis dataKey="week" tickFormatter={wk} tick={AXIS} minTickGap={30} />
          <YAxis tick={AXIS} tickFormatter={(v) => (mode === 'share' ? pct(v) : num(v))} />
          <Tooltip {...tip} labelFormatter={(l) => `Week of ${wk(String(l))}`} />
          {marks.map((m) => (
            <ReferenceLine key={m.label} x={m.week} stroke={GOLD} strokeDasharray="3 3" label={{ value: m.label, fontSize: 10, fill: '#6c6d70', position: 'insideTopLeft' }} />
          ))}
          {keys.map((k, i) => (
            <Area key={k} type="monotone" dataKey={k} stackId="1" stroke={palette[i % palette.length]} fill={palette[i % palette.length]} fillOpacity={0.88} />
          ))}
          <Legend wrapperStyle={{ fontSize: 11 }} />
        </AreaChart>
      </ResponsiveContainer>
    </>
  )
}

/** Median vs P90 resolution hours per segment, with the SLA line. */
export function SpeedChart({ rows, sla, height = 260 }: { rows: Perf[]; sla: number; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 0 }} barGap={2}>
        <CartesianGrid stroke="#f2f2f3" horizontal={false} />
        <XAxis type="number" tick={AXIS} unit="h" />
        <YAxis type="category" dataKey="label" tick={AXIS} width={120} />
        <Tooltip {...tip} formatter={(v) => `${v}h`} />
        <ReferenceLine x={sla} stroke={GOLD} strokeDasharray="4 3" label={{ value: `${sla}h SLA`, fontSize: 10, fill: '#6c6d70', position: 'top' }} />
        <Bar dataKey="median_h" name="Median" fill={INK} barSize={9} />
        <Bar dataKey="p90_h" name="P90" fill="#bcbdbf" barSize={9} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Segment table: volume share bar, speed, breach bar (gold when worse than overall). */
export function PerfTable({ rows, overall, label = 'Segment', showShare = true, renderLabel = (r) => r.label }: { rows: Perf[]; overall: Perf; label?: string; showShare?: boolean; renderLabel?: (r: Perf) => React.ReactNode }) {
  const maxShare = Math.max(...rows.map((r) => r.share ?? 0), 0.0001)
  return (
    <table className="ex-perf">
      <thead>
        <tr>
          <th>{label}</th>
          {showShare && <th className="ex-col-bar">Share of cases</th>}
          <th className="num">Median</th>
          <th className="num">P90</th>
          <th className="ex-col-bar">48h breach</th>
          <th className="num">≤24h</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <td>{renderLabel(r)}</td>
            {showShare && (
              <td className="ex-col-bar">
                <span className="ex-inline">
                  <span className="ex-inline-track"><span className="ex-inline-fill" style={{ width: `${((r.share ?? 0) / maxShare) * 100}%` }} /></span>
                  <span className="ex-inline-val">{pct(r.share, 1)}</span>
                </span>
              </td>
            )}
            <td className="num">{r.median_h ?? '–'}h</td>
            <td className="num muted">{r.p90_h ?? '–'}h</td>
            <td className="ex-col-bar">
              <span className="ex-inline">
                <span className="ex-inline-track">
                  <span className={`ex-inline-fill${(r.breach ?? 0) > (overall.breach ?? 0) ? ' is-gold' : ''}`} style={{ width: `${(r.breach ?? 0) * 100}%` }} />
                  <span className="ex-inline-mark" style={{ left: `${(overall.breach ?? 0) * 100}%` }} />
                </span>
                <span className="ex-inline-val">{pct(r.breach, 1)}</span>
              </span>
            </td>
            <td className="num">{pct(r.within_24h)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** 100% segmented bar with legend, e.g. how a field was resolved. */
export function Segments({ items, colors = SERIES }: { items: { label: string; share: number }[]; colors?: string[] }) {
  return (
    <div className="ex-seg">
      <div className="ex-seg-bar">
        {items.map((s, i) => (
          <span key={s.label} style={{ width: `${s.share * 100}%`, background: colors[i % colors.length] }} title={`${s.label}: ${pct(s.share, 1)}`} />
        ))}
      </div>
      <div className="ex-seg-legend">
        {items.map((s, i) => (
          <span key={s.label}>
            <i style={{ background: colors[i % colors.length] }} />
            {s.label} <b>{pct(s.share, 1)}</b>
          </span>
        ))}
      </div>
    </div>
  )
}

export function Tiles({ rows, overall, extra }: { rows: Perf[]; overall: Perf; extra?: (r: Perf) => React.ReactNode }) {
  return (
    <div className="ex-tiles">
      {rows.map((r) => {
        const worse = (r.breach ?? 0) > (overall.breach ?? 0)
        return (
          <div className={`ex-tile${r.label === 'Unknown' ? ' is-muted' : ''}`} key={r.label}>
            <div className="ex-tile-name">{r.label}</div>
            <div className="ex-tile-value">{num(r.cases)}</div>
            <div className="ex-tile-sub">{pct(r.share, 1)} of cases</div>
            <div className="ex-tile-row">
              <span>Median <b>{r.median_h}h</b></span>
              <span className={worse ? 'is-gold' : ''}>Breach <b>{pct(r.breach)}</b></span>
            </div>
            <div className="ex-tile-meter"><span className={worse ? 'is-gold' : ''} style={{ width: `${(r.breach ?? 0) * 100}%` }} /></div>
            {extra?.(r)}
          </div>
        )
      })}
    </div>
  )
}
