import { Clock, Smile } from 'lucide-react'
import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Formula } from '../../components/ui'
import SrToggle, { useIncludeSr } from '../../components/SrToggle'
import { GOLD, INK, num, pct } from '../../components/ui/format'
import { KPIS } from '../data-activation/model'
import { Delta } from '../performance/components'
import { gold, HEADLINE, MIN_WINDOW_CASES, tip, TREND, wkY } from '../performance/data'
import '../PlaceholderPage.css'
import './OverviewPage.css'

const ICON = { ttr: Clock, csat: Smile } as Record<string, typeof Clock>
const ROLE = { ttr: 'Objective · minimise', csat: 'Guardrail · no reduction' } as Record<string, string>
const { sla_hours: SLA, target_hours: TARGET } = gold.meta
const AS_OF = wkY(gold.meta.as_of.slice(0, 10))

/** Headline figures with or without the after-sales workshop repair records (the SR switch). */
function headline(withSr: boolean) {
  const v = !withSr && gold.without_sr ? gold.without_sr : gold
  const L = v.last_30d
  const noSla = v.overall.open_no_sla ?? 0
  return {
    L, P: v.prior_30d, weekly: v.weekly,
    within48: L.breach == null ? null : 1 - L.breach,
    /** Active (open, genuine) cases at the extract date, and how many are already past the SLA. */
    active: { open: v.overall.open, overdue: v.overall.open_overdue, noSla, under: v.overall.open - v.overall.open_overdue - noSla },
  }
}
type Headline = ReturnType<typeof headline>

/** Live slots for TTR (last 30 days, from the gold case fact); CSAT stays a placeholder. */
const slots = ({ L, within48 }: Headline) => ({
  ttr: [
    { label: 'P90', value: `${L.p90_h}`, unit: 'h' },
    { label: `Within ${SLA}h SLA`, value: pct(within48, 1), unit: '' },
    { label: `Within ${TARGET}h`, value: pct(L.within_24h, 1), unit: '' },
    { label: 'Resolved', value: num(L.resolved), unit: 'cases' },
  ],
  csat: [
    { label: 'Engineered CSAT', unit: '/ 100' },
    { label: 'NPS', unit: 'pts' },
    { label: 'NPS response rate', unit: '%' },
    { label: 'vs baseline', unit: 'pts' },
  ],
}) as Record<string, { label: string; unit: string; value?: string }[]>

function TtrTrend({ weekly }: { weekly: Headline['weekly'] }) {
  // Scale to the data (never below the SLA); drop the 24h label when it would collide with the SLA label.
  const top = Math.max(60, ...weekly.map((w) => w.median_h ?? 0)) * 1.05
  const crowded = (SLA - TARGET) / top < 0.12
  return (
    <div className="ov-kpi-chart">
      <ResponsiveContainer width="100%" height={110}>
        <LineChart data={weekly} margin={{ top: 8, right: 52, left: 4, bottom: 0 }}>
          <XAxis dataKey="week" hide />
          <YAxis hide domain={[0, top]} />
          <Tooltip {...tip} formatter={(v) => [`${v}h`, 'Median']} labelFormatter={(l) => `Week of ${wkY(String(l))}`} />
          <ReferenceLine y={SLA} stroke={GOLD} strokeDasharray="4 3" label={{ value: `${SLA}h SLA`, fontSize: 10, fill: '#6c6d70', position: 'right' }} />
          <ReferenceLine y={TARGET} stroke="#a2a3a4" strokeDasharray="2 3" label={crowded ? undefined : { value: `${TARGET}h`, fontSize: 10, fill: '#6c6d70', position: 'right' }} />
          <Line dataKey="median_h" name="Median" stroke={INK} strokeWidth={1.8} dot={false} />
        </LineChart>
      </ResponsiveContainer>
      <span className="ov-kpi-chart-label">Weekly median of cases closed, complete weeks · {TREND}</span>
    </div>
  )
}

export default function OverviewPage() {
  const [withSr, setWithSr] = useIncludeSr()
  const h = headline(withSr)
  const { L, P, within48, active: ACTIVE } = h
  const SLOTS = slots(h)
  return (
    <div className="page">
      <header className="page-header">
        <h1 className="page-title">Customer Care Overview</h1>
        <p className="page-subtitle">
          Resolve cases faster without any reduction in case satisfaction. The two KPIs below are the headline of this app; every other page explains what moves them.
        </p>
      </header>

      <div className="ov-kpis">
        {KPIS.map((k) => {
          const Icon = ICON[k.id]
          const live = k.id === 'ttr'
          return (
            <section className={`ov-kpi${k.id === 'csat' ? ' is-guardrail' : ''}${live ? ' is-live' : ''}`} key={k.id}>
              <div className="ov-kpi-head">
                <span className="ov-kpi-role">{ROLE[k.id]}</span>
                <span className="ov-kpi-status">{live ? `Cases closed ${HEADLINE}` : 'Placeholder'}</span>
              </div>
              {live && gold.without_sr && (
                <div className="ov-kpi-sr">
                  <SrToggle on={withSr} onChange={setWithSr} count={gold.overall.open_no_sla} unit="open" />
                  {!withSr && <span>Workshop repair records are left out of every figure on this card.</span>}
                </div>
              )}
              <div className="ov-kpi-name">
                <Icon size={20} strokeWidth={1.3} />
                {k.name}
              </div>
              <p className="ov-kpi-def">{k.formula ? <><Formula f={k.formula} block />{k.scope}</> : k.definition}</p>

              <div className="ov-kpi-hero">
                <span className="ov-kpi-value">
                  {live ? <>{L.median_h}<small>h median</small></> : '—'}
                </span>
                <span className="ov-kpi-indicator">
                  {live ? (
                    <>
                      <span className="ov-kpi-meter" title={`${pct(L.within_24h, 1)} within ${TARGET}h, ${pct(within48, 1)} within ${SLA}h, ${pct(L.breach, 1)} over ${SLA}h`}>
                        <span className="ov-kpi-meter-24" style={{ width: `${(L.within_24h ?? 0) * 100}%` }} />
                        <span className="ov-kpi-meter-48" style={{ width: `${((within48 ?? 0) - (L.within_24h ?? 0)) * 100}%` }} />
                        <span className="ov-kpi-meter-over" style={{ width: `${(L.breach ?? 0) * 100}%` }} />
                      </span>
                      <span className="ov-kpi-meter-legend">
                        <span><i className="ov-kpi-meter-24" />≤ {TARGET}h {pct(L.within_24h)}</span>
                        <span><i className="ov-kpi-meter-48" />{TARGET}–{SLA}h {pct((within48 ?? 0) - (L.within_24h ?? 0))}</span>
                        <span><i className="ov-kpi-meter-over" />&gt; {SLA}h {pct(L.breach)}</span>
                      </span>
                    </>
                  ) : (
                    <span className="ov-kpi-indicator-bar" />
                  )}
                  <span className="ov-kpi-indicator-label">{k.target}</span>
                  {live && L.resolved >= MIN_WINDOW_CASES && <Delta now={L.median_h} before={P.median_h} unit="h" />}
                  {live && L.resolved < MIN_WINDOW_CASES && (
                    <span className="ov-kpi-warn">
                      Only {L.resolved} case{L.resolved === 1 ? '' : 's'} closed in the last 30 days, too few for a reliable median.
                      {gold.meta.last_closed && <> The latest Case Closed Date in this data is {wkY(gold.meta.last_closed.slice(0, 10))}.</>}
                    </span>
                  )}
                </span>
              </div>

              <div className="ov-kpi-slots">
                {SLOTS[k.id].map((s) => (
                  <div className="ov-kpi-slot" key={s.label}>
                    <span className="ov-kpi-slot-value">{s.value ?? '—'} <small>{s.unit}</small></span>
                    <span className="ov-kpi-slot-label">{s.label}</span>
                  </div>
                ))}
              </div>

              {live && (
                <div className="ov-kpi-active">
                  <div className="ov-kpi-active-head">Active now · {AS_OF}</div>
                  <div className="ov-kpi-active-row">
                    <div>
                      <span className="ov-kpi-slot-value">{num(ACTIVE.open)} <small>cases</small></span>
                      <span className="ov-kpi-slot-label">Open</span>
                    </div>
                    <div className="is-under">
                      <span className="ov-kpi-slot-value">{num(ACTIVE.under)} <small>{pct(ACTIVE.under / ACTIVE.open)}</small></span>
                      <span className="ov-kpi-slot-label">Open under {SLA}h</span>
                    </div>
                    <div className="is-over">
                      <span className="ov-kpi-slot-value">{num(ACTIVE.overdue)} <small>{pct(ACTIVE.overdue / ACTIVE.open)}</small></span>
                      <span className="ov-kpi-slot-label">Open over {SLA}h</span>
                    </div>
                    {ACTIVE.noSla > 0 && (
                      <div className="is-nosla" title="After Sales Services: workshop repair records, outside the 48h care SLA">
                        <span className="ov-kpi-slot-value">{num(ACTIVE.noSla)} <small>{pct(ACTIVE.noSla / ACTIVE.open)}</small></span>
                        <span className="ov-kpi-slot-label">Open, no SLA</span>
                      </div>
                    )}
                  </div>
                </div>
              )}


              {live ? (
                <TtrTrend weekly={h.weekly} />
              ) : (
                <div className="ov-kpi-trend">
                  <span>Weekly trend</span>
                </div>
              )}

              <div className="ov-kpi-foot">
                {live ? (
                  <>Detail pages (Time to Resolution, SLA Breaches) are coming soon.</>
                ) : (
                  'Not tracked today; only an optional end-of-interaction NPS. Proposed: engineered CSAT from conversation sentiment, validated against NPS.'
                )}

              </div>
            </section>
          )
        })}
      </div>

      <section className="placeholder-panel ov-rest">
        <span className="placeholder-caption">Customer themes · coming soon</span>
      </section>
    </div>
  )
}
