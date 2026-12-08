import { useState } from 'react'
import { ArrowRight, Gem, Headset, MessageSquareText, Search, Send, Smile, Tags, UserRound, Users } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Formula, Section } from '../../components/ui'
import { pct } from '../../components/ui/format'
import { explore } from '../explore/data'
import { AVAILABILITY, GRAINS, HORIZONS, KPIS, MEASURES, PERSONAS, PROPOSALS, related, SIGNALS, THEMES, type Availability, type Synthetic } from './model'
import './DataActivationPage.css'

const PERSONA_ICON: Record<string, LucideIcon> = { geneva: Headset, local: Users, prospects: Gem, owners: UserRound }
const FLOW = [
  { icon: MessageSquareText, label: 'Customer asks', sub: 'boutique, email, web, WeChat, WhatsApp' },
  { icon: Tags, label: 'Case logged & triaged', sub: 'intent, product, language, market' },
  { icon: Search, label: 'Research', sub: 'price, stock, specs, policy, other teams' },
  { icon: Send, label: 'Reply', sub: 'template, language, accuracy' },
  { icon: Smile, label: 'Resolved & satisfied', sub: 'time-to-resolution · CSAT' },
]
const AV_ORDER: Availability[] = ['case', 'derived', 'salesforce', 'external', 'missing']
const SYN: Record<Synthetic, string> = { yes: 'Modelled', partial: 'Partly modelled', no: 'Not modelled yet' }

function Av({ a }: { a: Availability }) {
  return <span className={`da-av is-${a}`} title={AVAILABILITY[a].hint}>{AVAILABILITY[a].label}</span>
}

export default function DataActivationPage() {
  const [focus, setFocus] = useState<string | null>(null)
  const [filter, setFilter] = useState<Availability | null>(null)
  const lit = related(focus)
  const state = (id: string) => (focus ? (lit.has(id) ? ' is-lit' : ' is-dim') : '')
  const toggle = (id: string) => setFocus(focus === id ? null : id)
  const rows = [...MEASURES.map((m) => ({ ...m, tier: 'Measure' })), ...SIGNALS.map((s) => ({ ...s, tier: 'Signal' }))].filter((r) => !filter || r.availability === filter)
  const asks = [...MEASURES, ...SIGNALS].filter((x) => x.availability === 'missing' || x.availability === 'salesforce')
  const o = explore.overall

  return (
    <div className="page su da">
      <header className="page-header">
        <div className="ui-eyebrow">Docs</div>
        <h1 className="page-title">Data Activation</h1>
        <p className="page-subtitle">
          What we are solving for and how data moves it: the business surface (personas and process), the two KPIs, and the grain hierarchy that links each data signal, through intermediate measures,
          to those KPIs.
        </p>
      </header>

      <Section id="surface" eyebrow="Business surface" title="Personas and process">
        <div className="da-mission">
          Improve the customer experience by <strong>empowering the customer care team to resolve cases faster</strong>, <em>without any reduction in case satisfaction</em>.
        </div>
        {(['mvp', 'future'] as const).map((scope) => (
          <div key={scope} className={`da-scope is-${scope}`}>
            <div className="da-scope-head">
              <span className="da-scope-tag">{scope === 'mvp' ? 'Priority persona · MVP' : 'In scope for future customer care advancements'}</span>
            </div>
            <div className={`da-personas${scope === 'mvp' ? ' is-mvp' : ''}`}>
              {PERSONAS.filter((p) => p.scope === scope).map((p) => {
                const Icon = PERSONA_ICON[p.id]
                return (
                  <div className={`da-persona${scope === 'mvp' ? ' is-mvp' : ''}`} key={p.id}>
                    <div className="da-persona-group">{p.group}</div>
                    <div className="da-persona-title"><Icon size={18} strokeWidth={1.4} />{p.title}</div>
                    <p>{p.text}</p>
                    <dl className="da-facts">
                      {p.facts.map((f) => (
                        <div key={f.label}>
                          <dt>{f.label}</dt>
                          <dd className={f.value ? '' : 'is-tbc'}>{f.value ?? 'to confirm'}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
        <div className="da-flow">
          {FLOW.map((f, i) => (
            <div className="da-flow-step" key={f.label}>
              <f.icon size={20} strokeWidth={1.3} />
              <div className="da-flow-label">{f.label}</div>
              <div className="da-flow-sub">{f.sub}</div>
              {i < FLOW.length - 1 && <ArrowRight className="da-flow-arrow" size={16} strokeWidth={1.2} />}
            </div>
          ))}
        </div>
      </Section>

      <Section id="kpis" eyebrow="KPIs" title="What success is measured by" intro="Time-to-resolution is the objective; satisfaction is the guardrail. A faster answer that is wrong or impersonal does not count.">
        <div className="da-kpis">
          {KPIS.map((k) => (
            <div className={`da-kpi${k.id === 'csat' ? ' is-guardrail' : ''}`} key={k.id}>
              <div className="da-kpi-role">{k.id === 'ttr' ? 'Objective · minimise' : 'Guardrail · no reduction'}</div>
              <div className="da-kpi-name">{k.name}</div>
              <p>{k.formula ? <><Formula f={k.formula} block />{k.scope}</> : k.definition}</p>
              <div className="da-kpi-measures">{k.measures.map((m) => <span key={m}>{m}</span>)}</div>
              <div className="da-kpi-foot">
                <span>Target: {k.target}</span>
                <Av a={k.availability} />
              </div>
              {k.id === 'ttr' ? (
                <div className="da-kpi-now">Synthetic baseline: median {o.median_h}h · P90 {o.p90_h}h · {pct(o.breach)} over 48h · {pct(o.within_24h)} within 24h</div>
              ) : (
                <div className="da-kpi-now">Today: not tracked. Only an optional NPS survey at the end of an interaction. Proposal: engineer a CSAT score from conversation sentiment, validated against NPS, and set its baseline before changing the process.</div>
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section id="proposal" eyebrow="Snowflake proposal" title="Start small: product lookup first" intro="The MVP is the priority. The case value assessment decides what comes next, and the signal-level work is a longer-term path.">
        <div className="da-horizons">
          {HORIZONS.map((h) => (
            <div className={`da-horizon is-${h.id}`} key={h.id}>
              <div className="da-horizon-label">{h.label}</div>
              <div className="da-horizon-title">{h.title}</div>
              <p>{h.text}</p>
            </div>
          ))}
        </div>
        <div className="da-proposals">
          {PROPOSALS.map((p, i) => (
            <div className={`da-proposal${p.id === 'mvp' ? ' is-mvp' : ''}`} key={p.id}>
              <div className="da-proposal-n">{i + 1}</div>
              <div>
                <div className="da-proposal-title">{p.title} <span>{p.when}</span></div>
                <p>{p.text}</p>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section
        id="hierarchy"
        eyebrow="Long-term path · grain hierarchy"
        title="How data signals move the KPIs"
        intro="Not part of the MVP. If we later want a system that explains why the KPIs change and why satisfaction rises or falls, this is the idea list to explore and prioritise. Click any node to trace its path; click again to clear."
      >
        <div className="da-tree">
          <div className="da-col">
            <div className="da-col-head">Signals <b>{SIGNALS.length}</b></div>
            {THEMES.map((t) => (
              <div className="da-theme" key={t}>
                <div className="da-theme-name">{t}</div>
                {SIGNALS.filter((s) => s.theme === t).map((s) => (
                  <button type="button" key={s.id} className={`da-node is-signal${state(s.id)}${focus === s.id ? ' is-focus' : ''}`} onClick={() => toggle(s.id)}>
                    <span>{s.name}</span>
                    <i className={`da-dot is-${s.availability}`} />
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="da-col">
            <div className="da-col-head">Intermediate measures <b>{MEASURES.length}</b></div>
            {MEASURES.map((m) => (
              <button type="button" key={m.id} className={`da-node is-measure${state(m.id)}${focus === m.id ? ' is-focus' : ''}`} onClick={() => toggle(m.id)}>
                <span>
                  {m.name}
                  <small>{m.stats} · {GRAINS.find((g) => g.id === m.grain)?.label}</small>
                </span>
                <i className={`da-dot is-${m.availability}`} />
              </button>
            ))}
          </div>
          <div className="da-col is-kpi">
            <div className="da-col-head">KPIs</div>
            {KPIS.map((k) => (
              <button type="button" key={k.id} className={`da-node is-kpi${state(k.id)}${focus === k.id ? ' is-focus' : ''}`} onClick={() => toggle(k.id)}>
                <span>
                  {k.name}
                  <small>{k.id === 'ttr' ? 'objective' : 'guardrail'} · {MEASURES.filter((m) => m.feeds.includes(k.id)).length} measures</small>
                </span>
              </button>
            ))}
            <div className="da-legend">
              {AV_ORDER.map((a) => (
                <span key={a}><i className={`da-dot is-${a}`} />{AVAILABILITY[a].label}</span>
              ))}
            </div>
            {focus && (
              <div className="da-focus">
                {(() => {
                  const n = [...KPIS, ...MEASURES, ...SIGNALS].find((x) => x.id === focus)!
                  const src = 'source' in n ? n.source : ''
                  return (
                    <>
                      <div className="da-focus-name">{n.name}</div>
                      {'definition' in n && <p>{n.definition}</p>}
                      <p className="muted">Grain: {GRAINS.find((g) => g.id === n.grain)?.label}{src && ` · Source: ${src}`}</p>
                      <Av a={n.availability} /> <span className="da-syn">{SYN[n.synthetic]} in the synthetic universe</span>
                    </>
                  )
                })()}
              </div>
            )}
          </div>
        </div>
      </Section>

      <Section id="grains" eyebrow="Grains" title="The grain ladder" intro="Each measure lives at one grain and rolls up. The join key at each grain is what the data platform must provide.">
        <div className="da-ladder">
          {GRAINS.map((g, i) => {
            const ms = MEASURES.filter((m) => m.grain === g.id)
            const ss = SIGNALS.filter((s) => s.grain === g.id)
            return (
              <div className="da-rung" key={g.id}>
                <div className="da-rung-n">{i + 1}</div>
                <div>
                  <div className="da-rung-name">{g.label}</div>
                  <div className="da-rung-key">Key: {g.key}</div>
                </div>
                <div className="da-rung-ex">{g.examples}</div>
                <div className="da-rung-count">{ms.length} measures · {ss.length} signals</div>
              </div>
            )
          })}
        </div>
      </Section>

      <Section id="readiness" eyebrow="Readiness" title="What data we have, and what we need">
        <div className="da-filters">
          <button type="button" className={!filter ? 'is-on' : ''} onClick={() => setFilter(null)}>All</button>
          {AV_ORDER.map((a) => (
            <button type="button" key={a} className={filter === a ? 'is-on' : ''} onClick={() => setFilter(filter === a ? null : a)}>
              <i className={`da-dot is-${a}`} />{AVAILABILITY[a].label} <b>{[...MEASURES, ...SIGNALS].filter((x) => x.availability === a).length}</b>
            </button>
          ))}
        </div>
        <table className="ui-table da-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Tier</th>
              <th>Grain</th>
              <th>Moves</th>
              <th>Source</th>
              <th>Availability</th>
              <th>Synthetic</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td className="muted">{r.tier}</td>
                <td className="muted">{GRAINS.find((g) => g.id === r.grain)?.label}</td>
                <td className="muted">{r.feeds.map((f) => [...KPIS, ...MEASURES].find((x) => x.id === f)?.name ?? f).join(', ')}</td>
                <td className="muted">{r.source}</td>
                <td><Av a={r.availability} /></td>
                <td className="muted">{SYN[r.synthetic]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="da-asks">
          <div className="ui-card-title">Data asks for Chopard</div>
          <ol>
            <li><strong>Satisfaction:</strong> access to the existing optional NPS responses (where stored, response rate, link to the case), to validate an engineered CSAT score.</li>
            <li><strong>Workforce presence:</strong> Salesforce LoginHistory, Genesys presence or the team rota, to measure active staff and cases per employee per day.</li>
            <li><strong>Conversation and case history:</strong> EmailMessage, messaging, CaseComment and CaseHistory, with the Case Id in the CASE export so they can be joined.</li>
            <li><strong>Retail network:</strong> boutique open and close dates, temporary closures and staffing.</li>
            <li><strong>Calendars:</strong> marketing campaigns, launches, price list versions and team holiday calendars.</li>
          </ol>
          <p className="muted">{asks.length} measures and signals depend on data that is in Salesforce but not ingested, or not captured yet.</p>
        </div>
      </Section>
    </div>
  )
}
