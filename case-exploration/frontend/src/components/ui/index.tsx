import type { ReactNode } from 'react'
import { pct, type MetricFormula } from './format'
import './ui.css'


export function Section({ id, eyebrow, title, intro, children }: { id: string; eyebrow: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="ui-section">
      <div className="ui-eyebrow">{eyebrow}</div>
      <h2 className="ui-h2">{title}</h2>
      {intro && <div className="ui-intro">{intro}</div>}
      {children}
    </section>
  )
}

export function Card({ title, note, children, wide }: { title: string; note?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`ui-card${wide ? ' is-wide' : ''}`}>
      <div className="ui-card-title">{title}</div>
      {children}
      {note && <div className="ui-card-note">{note}</div>}
    </div>
  )
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="ui-stat">
      <div className="ui-stat-value">{value}</div>
      <div className="ui-stat-label">{label}</div>
      {sub && <div className="ui-stat-sub">{sub}</div>}
    </div>
  )
}

export function BarList({ items, max, format = (x) => pct(x, 1), highlight }: { items: { label: string; value: number }[]; max?: number; format?: (x: number) => string; highlight?: (label: string) => boolean }) {
  const top = max ?? Math.max(...items.map((i) => i.value), 0.0001)
  return (
    <div className="ui-bars">
      {items.map((i) => (
        <div className="ui-bar-row" key={i.label}>
          <span className="ui-bar-label" title={i.label}>{i.label}</span>
          <span className="ui-bar-track">
            <span className={`ui-bar-fill${highlight?.(i.label) ? ' is-gold' : ''}`} style={{ width: `${(i.value / top) * 100}%` }} />
          </span>
          <span className="ui-bar-value">{format(i.value)}</span>
        </div>
      ))}
    </div>
  )
}

export function Heatmap({ rows, cols, values, rowLabel = (r) => r }: { rows: string[]; cols: string[]; values: (number | null)[][]; rowLabel?: (r: string) => string }) {
  return (
    <table className="ui-heat">
      <thead>
        <tr>
          <th />
          {cols.map((c) => (
            <th key={c}>{c}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r}>
            <th>{rowLabel(r)}</th>
            {values[i].map((v, j) =>
              v == null ? (
                <td key={j} className="is-empty" />
              ) : (
                <td key={j} style={{ background: `rgba(1, 3, 7, ${0.06 + v * 0.9})`, color: v > 0.35 ? '#fefefe' : '#36383c' }}>
                  {pct(v)}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Chip({ kind, children }: { kind?: string; children: ReactNode }) {
  return <span className={`ui-chip${kind ? ` is-${kind}` : ''}`}>{children}</span>
}

/** Metric formula in a muted card: operands as fields, operators muted, source as a tag.
 *  Inline by default; `block` puts it on its own line (e.g. above a definition). */
export function Formula({ f, block }: { f: MetricFormula; block?: boolean }) {
  return (
    <span className={`ui-formula${block ? ' is-block' : ''}`} title={f.expr.join(' ') + (f.source ? ` (${f.source})` : '')}>
      {f.expr.map((part, i) => (
        <span key={i} className={i % 2 ? 'ui-formula-op' : 'ui-formula-term'}>{part}</span>
      ))}
      {f.source && <span className="ui-formula-src">{f.source}</span>}
    </span>
  )
}
