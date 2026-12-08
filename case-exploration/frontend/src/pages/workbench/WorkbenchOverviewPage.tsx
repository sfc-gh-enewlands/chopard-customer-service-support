import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronDown, Loader2 } from 'lucide-react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import SrToggle, { useIncludeSr } from '../../components/SrToggle'
import { num, pct } from '../../components/ui/format'
import { ALL_NAV_ITEMS, type NavItem } from '../../config/navigation'
import { tip, wkY } from '../performance/data'
import '../PlaceholderPage.css'
import './WorkbenchOverviewPage.css'

type Category = 'product_information' | 'after_sales' | 'after_sales_workshop' | 'order_information' | 'returns' | 'other' | 'uncategorised'
const TILE_ORDER: Category[] = ['product_information', 'order_information', 'after_sales', 'after_sales_workshop', 'returns', 'other', 'uncategorised']

interface CategoryStats {
  category: Category
  open: number
  /** after-sales workshop repair records: open but outside the care SLA */
  no_sla?: number
  awaiting_customer?: number
  over_sla?: number
  under_sla?: number
  new_7d?: number
  median_age_days?: number
  age_lt_2d?: number
  age_2_7d?: number
  age_7_30d?: number
  age_gt_30d?: number
  st_new?: number
  st_in_progress?: number
  st_pending_internal?: number
  st_pending_customer?: number
  top_channels?: { channel: string; n: number }[]
}

interface Overview {
  target: string
  target_label: string
  gold_model: 'star' | 'fact_only'
  as_of: string | null
  sla_hours: number
  total: { open: number; no_sla: number; awaiting_customer: number; over_sla: number; under_sla: number; new_7d: number }
  categories: CategoryStats[]
  product_information_queue: { needs_approval: number; could_not_answer: number } | null
  uncategorised_types: { type_code: string; n: number }[]
  spam_open: number
}

/** Each category, the Case Support tool that handles it (if any) and how it is identified. */
/** How a category is identified from the case fact and Salesforce Type alone (no web form or AI classification). */
const BASIS_FACT_ONLY: Record<Category, string> = {
  product_information: 'Salesforce Type PI',
  after_sales: 'Salesforce Type AS, except workshop repair records',
  after_sales_workshop: 'Salesforce Type AS with a service request subject (SR-…): boutique and WeChat repair intake. The 48h care SLA does not apply.',
  order_information: 'Salesforce Type OI',
  returns: 'Salesforce Type RO',
  other: 'Salesforce Type OT',
  uncategorised: 'Salesforce Type codes whose meaning is not confirmed yet',
}

const META: Record<Category, { label: string; tool?: string; basis: string }> = {
  product_information: { label: 'Product Information', tool: '/case-support/product-information', basis: 'Salesforce Type PI, or a product-information web form' },
  after_sales: { label: 'After Sales Enquiries', tool: '/case-support/after-sales', basis: 'Salesforce Type AS customer enquiries (web form, email), or an After Sales Service web form' },
  // workshop repair records are tracked here only; no Case Support tool handles them
  after_sales_workshop: { label: 'After Sales Services', basis: 'Boutique and WeChat repair intake records (Salesforce Type AS, subject SR-…). The 48h care SLA does not apply.' },
  order_information: { label: 'Order Information', tool: '/case-support/order-information', basis: 'Salesforce Type OI, or a web form question about an online order' },
  returns: { label: 'Returns', tool: '/case-support/returns', basis: 'Salesforce Type RO, or a web form return of an online order' },
  other: { label: 'Other (OT)', basis: 'Salesforce Type OT, or other web form subjects (appointments, privacy, press…)' },
  uncategorised: { label: 'Other Categories', basis: 'Salesforce Type codes whose meaning is not confirmed yet' },
}

const AGES = [
  { k: 'age_lt_2d', label: '< 2 days' },
  { k: 'age_2_7d', label: '2–7 days' },
  { k: 'age_7_30d', label: '7–30 days' },
  { k: 'age_gt_30d', label: '> 30 days' },
] as const

const STATUSES = [
  { k: 'st_new', label: 'New', color: '#010307' },
  { k: 'st_in_progress', label: 'In progress', color: '#a2a3a4' },
  { k: 'st_pending_internal', label: 'Pending internally', color: '#6c6d70' },
  // same steel blue as the Pending customer part of the card bar
  { k: 'st_pending_customer', label: 'Pending customer', color: '#8aa2ba' },
] as const

/** Open cases by Salesforce status; the hole shows the share still untouched (New). */
function StatusDonut({ c }: { c: CategoryStats }) {
  const data = STATUSES.map((s) => ({ name: s.label, value: c[s.k] ?? 0, color: s.color })).filter((d) => d.value > 0)
  return (
    <div className="wb-donut">
      <div className="wb-donut-chart">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="64%" outerRadius="100%" startAngle={90} endAngle={-270} stroke="none" isAnimationActive={false}>
              {data.map((d) => <Cell key={d.name} fill={d.color} />)}
            </Pie>
            <Tooltip {...tip} formatter={(v, n) => [num(Number(v)), n]} />
          </PieChart>
        </ResponsiveContainer>
        <span className="wb-donut-center">
          <b>{pct((c.st_new ?? 0) / Math.max(1, c.open))}</b>
          <small>new</small>
        </span>
      </div>
      <ul className="wb-donut-legend">
        {data.map((d) => (
          <li key={d.name}><i style={{ background: d.color }} /><span>{d.name}</span><b>{num(d.value)}</b></li>
        ))}
      </ul>
    </div>
  )
}

const days = (d?: number) => (d == null ? '–' : d < 2 ? `${Math.round(d * 24)}h` : `${Math.round(d)} days`)

/** Quick links to the Case Support tools; secondary to the stats, so they sit in one quiet row. */
function Shortcuts() {
  const tools = ALL_NAV_ITEMS.filter((i) => i.path.startsWith('/case-support/'))
  const entry = (i: NavItem) => {
    const Icon = i.icon
    const inner = (
      <>
        <Icon size={15} strokeWidth={1.5} />
        <span>{i.label}</span>
        {i.disabled ? <em>Coming soon</em> : <ArrowRight size={13} className="wb-go" />}
      </>
    )
    return i.disabled ? (
      <span key={i.path} className="wb-shortcut is-disabled" title={i.description} aria-disabled>{inner}</span>
    ) : (
      <Link key={i.path} to={i.path} className="wb-shortcut" title={i.description}>{inner}</Link>
    )
  }
  return (
    <nav className="wb-shortcuts" aria-label="Case Support tools">
      <span className="wb-shortcuts-label">Go to</span>
      {tools.map(entry)}
    </nav>
  )
}

/** Open cases the team has to act on, split at the SLA, then those waiting on the customer (not ours to act on).
 *  Workshop repair records have no care SLA: their tile shows them as one "No SLA" part. */
function SlaBar({ c, sla }: { c: CategoryStats; sla: number }) {
  const parts = c.category === 'after_sales_workshop'
    ? [{ cls: 'is-nosla', label: 'No SLA · workshop repair', n: c.no_sla ?? 0 }]
    : [
        { cls: 'is-under', label: `Under ${sla}h`, n: c.under_sla ?? 0 },
        { cls: 'is-over', label: `Over ${sla}h`, n: c.over_sla ?? 0 },
        { cls: 'is-waiting', label: 'Pending customer', n: c.awaiting_customer ?? 0 },
      ]
  const w = (n: number) => `${(n / Math.max(1, c.open)) * 100}%`
  return (
    <div className="wb-sla">
      <span className="wb-sla-bar" title={parts.map((p) => `${num(p.n)} ${p.label.toLowerCase()}`).join(', ')}>
        {parts.map((p) => <span key={p.cls} className={p.cls} style={{ width: w(p.n) }} />)}
      </span>
      <span className="wb-sla-legend">
        {parts.map((p) => (
          <span key={p.cls} className={p.cls}>
            <i />
            <span className="wb-sla-label">{p.label}</span>
            <b>{num(p.n)}</b>
          </span>
        ))}
      </span>
    </div>
  )
}

function CategoryCard({ c, data, tools, open, onToggle }: { c: CategoryStats; data: Overview; tools: Record<string, NavItem>; open: boolean; onToggle: () => void }) {
  const m = META[c.category]
  const tool = m.tool ? tools[m.tool] : undefined
  const maxAge = Math.max(1, ...AGES.map((a) => c[a.k] ?? 0))
  return (
    <section className={`wb-cat${c.category === 'product_information' ? ' is-live' : ''}${c.category === 'uncategorised' ? ' is-uncat' : ''}${open ? ' is-open' : ''}`}>
      <div className="wb-cat-head">
        <span className="wb-cat-name">{m.label}</span>
        {tool && (tool.disabled ? <span className="wb-tool is-soon">Coming soon</span> : <Link to={tool.path} className="wb-tool">Open <ArrowRight size={11} /></Link>)}
      </div>
      <div className="wb-cat-hero">
        <span className="wb-cat-value">{num(c.open)}<small>open</small></span>
        <span className="wb-cat-side">
          <span><b>{num(c.new_7d ?? 0)}</b> new in the last 7 days</span>
          <span><b>{days(c.median_age_days)}</b> median age</span>
        </span>
      </div>
      {c.open > 0 && <SlaBar c={c} sla={data.sla_hours} />}

      <button type="button" className="wb-expand" aria-expanded={open} aria-controls={`wb-detail-${c.category}`} onClick={onToggle}>
        {open ? 'Hide details' : 'Details'} <ChevronDown size={13} />
      </button>
      {open && (
        <div className="wb-detail" id={`wb-detail-${c.category}`}>
          {c.open > 0 && (
            <>
              <div className="wb-block">
                <div className="wb-mini-head">Case Age</div>
                <ul className="wb-bars wb-ages">
                  {AGES.map((a) => (
                    <li key={a.k}>
                      <span>{a.label}</span>
                      <i style={{ width: `${((c[a.k] ?? 0) / maxAge) * 100}%` }} />
                      <b>{num(c[a.k] ?? 0)}</b>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="wb-cat-grid">
                <div>
                  <div className="wb-mini-head">Status</div>
                  <StatusDonut c={c} />
                </div>
                <div>
                  <div className="wb-mini-head">Top channels</div>
                  <ul className="wb-bars wb-channels">
                    {(c.top_channels ?? []).map((ch) => (
                      <li key={ch.channel}>
                        <span title={ch.channel}>{ch.channel}</span>
                        <i style={{ width: `${(ch.n / Math.max(1, ...(c.top_channels ?? []).map((x) => x.n))) * 100}%` }} />
                        <b>{num(ch.n)}</b>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          )}

          {c.category === 'product_information' && data.product_information_queue && (
            <div className="wb-cat-note">
              In the Product Information tool now: <b>{num(data.product_information_queue.needs_approval)}</b> agent drafts awaiting approval,{' '}
              <b>{num(data.product_information_queue.could_not_answer)}</b> price requests the agent could not answer.
            </div>
          )}
          {c.category === 'uncategorised' && data.uncategorised_types.length > 0 && (
            <div className="wb-cat-note">
              By Salesforce Type: {data.uncategorised_types.map((t) => `${t.type_code} ${num(t.n)}`).join(' · ')}. These move into a category once the code's meaning is confirmed.
            </div>
          )}
          <div className="wb-cat-basis">{data.gold_model === 'star' ? m.basis : BASIS_FACT_ONLY[c.category]}</div>
        </div>
      )}
    </section>
  )
}

export default function WorkbenchOverviewPage() {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/workbench/overview')
      .then(async (r) => {
        const body = await r.json().catch(() => ({ error: `HTTP ${r.status}` }))
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`)
        return body as Overview
      })
      .then(setData, (e: Error) => setError(e.message))
  }, [])
  const tools = Object.fromEntries(ALL_NAV_ITEMS.map((i) => [i.path, i]))
  // Details are collapsed so all categories fit on one screen; open any card, or all at once.
  const [expanded, setExpanded] = useState<Set<Category>>(new Set())
  const toggle = (k: Category) => setExpanded((e) => { const n = new Set(e); n.has(k) ? n.delete(k) : n.add(k); return n })
  const allOpen = !!data && data.categories.every((c) => expanded.has(c.category))
  // Tiles (and the share bar) follow the Case Support menu order, then Other (OT), then Other Categories.
  // After Sales Services (workshop repair records) are off by default, the same setting as the other pages
  const [withSr, setWithSr] = useIncludeSr()
  const ws = data?.categories.find((c) => c.category === 'after_sales_workshop')
  const cats = data
    ? [...data.categories].filter((c) => withSr || c.category !== 'after_sales_workshop').sort((a, b) => TILE_ORDER.indexOf(a.category) - TILE_ORDER.indexOf(b.category))
    : []
  // workshop records sit only in open, no SLA and new: the other states already leave them out
  const t = data && (withSr || !ws ? data.total : { ...data.total, open: data.total.open - ws.open, no_sla: data.total.no_sla - (ws.no_sla ?? 0), new_7d: data.total.new_7d - (ws.new_7d ?? 0) })

  return (
    <div className="page wb-page">
      <header className="page-header wb-header">
        <div>
          <h1 className="page-title">Open cases</h1>
          <p className="page-subtitle">
            Every open case by category, and which Case Support tool handles it. Counts are genuine cases (spam excluded){data?.as_of && <> at the latest extract, {wkY(data.as_of.slice(0, 10))}</>}{data && <>, from {data.target_label}</>}.{data && data.spam_open > 0 && <> {num(data.spam_open)} open cases typed SP (spam) are left out.</>}{data && ws && ws.open > 0 && (withSr
              ? <> After Sales Services ({num(ws.open)} workshop repairs in progress) are counted in every total but have no 48h SLA.</>
              : <> After Sales Services ({num(ws.open)} workshop repairs in progress) are hidden.</>)}
          </p>
        </div>
        <Shortcuts />
      </header>

      {error && <div className="wb-error">Could not load open cases: {error}</div>}
      {!data && !error && <div className="wb-loading"><Loader2 size={16} className="wb-spin" /> Reading open cases from Snowflake</div>}

      {data && t && (
        <>
          {ws && ws.open > 0 && (
            <div className="wb-sr"><SrToggle on={withSr} onChange={setWithSr} count={ws.open} unit="open" /></div>
          )}
          <div className="wb-totals">
            <div><span className="wb-total-value">{num(t.open)}</span><span className="wb-total-label">Open</span></div>
            <div className="is-under"><span className="wb-total-value">{num(t.under_sla)} <small>{pct(t.under_sla / Math.max(1, t.open))}</small></span><span className="wb-total-label">Under {data.sla_hours}h</span></div>
            <div className="is-over"><span className="wb-total-value">{num(t.over_sla)} <small>{pct(t.over_sla / Math.max(1, t.open))}</small></span><span className="wb-total-label">Over {data.sla_hours}h</span></div>
            <div className="is-waiting" title="Pending Customer: waiting on the customer, not for the team to act on"><span className="wb-total-value">{num(t.awaiting_customer)} <small>{pct(t.awaiting_customer / Math.max(1, t.open))}</small></span><span className="wb-total-label">Pending customer</span></div>
            {t.no_sla > 0 && (
              <div className="is-nosla" title="After Sales Services: workshop repair records, outside the 48h care SLA"><span className="wb-total-value">{num(t.no_sla)} <small>{pct(t.no_sla / Math.max(1, t.open))}</small></span><span className="wb-total-label">No SLA</span></div>
            )}
            <div><span className="wb-total-value">{num(t.new_7d)}</span><span className="wb-total-label">New in the last 7 days</span></div>
            <div className="wb-total-mix" aria-label="Open cases by category">
              <span className="wb-mix">
                {cats.filter((c) => c.open > 0).map((c) => (
                  <span key={c.category} className={`is-${c.category}`} style={{ width: `${(c.open / t.open) * 100}%` }} title={`${META[c.category].label}: ${num(c.open)}`} />
                ))}
              </span>
              <ul className="wb-mix-legend">
                {cats.filter((c) => c.open > 0).map((c) => (
                  <li key={c.category} className={`is-${c.category}`} title={`${num(c.open)} open`}>
                    <i />{META[c.category].label} <b>{pct(c.open / t.open, c.open / t.open < 0.01 ? 1 : 0)}</b>
                  </li>
                ))}
              </ul>
              <span className="wb-total-label">Share by category</span>
            </div>
          </div>

          <div className="wb-cats-head">
            <span>By category</span>
            <button type="button" className="wb-expand-all" onClick={() => setExpanded(allOpen ? new Set() : new Set(data.categories.map((c) => c.category)))}>
              {allOpen ? 'Collapse all' : 'Expand all'}
            </button>
          </div>
          <div className="wb-cats">
            {cats.map((c) => (
              <CategoryCard key={c.category} c={c} data={data} tools={tools} open={expanded.has(c.category)} onToggle={() => toggle(c.category)} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
