export const pct = (x: number | null | undefined, d = 0) => (x == null ? '–' : `${(x * 100).toFixed(d)}%`)
export const num = (x: number | null | undefined) => (x == null ? '–' : x.toLocaleString('en-GB'))
export const humanise = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())

// Chopard palette for charts: ink and greys with gold as the single accent.
export const INK = '#010307'
export const GOLD = '#e3b339'
export const SERIES = ['#010307', '#36383c', '#6c6d70', '#a2a3a4', '#c9b27a', '#e3b339']
export const AXIS = { fontSize: 11, fill: '#6c6d70' }

/** A metric formula: operands alternate with operators, e.g. ['Case Closed Date', 'minus', 'Case Created Date']. */
export interface MetricFormula {
  expr: string[]
  source?: string
}
export const formulaText = (f: MetricFormula) => `${f.expr.join(' ')}${f.source ? ` (${f.source})` : ''}`

export const sharesToBars = (s: { label: string; share: number }[], rename: (l: string) => string = (l) => l) => s.map((x) => ({ label: rename(x.label), value: x.share }))
