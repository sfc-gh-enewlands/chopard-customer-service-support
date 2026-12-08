import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AXIS, GOLD, humanise, INK, num, pct, SERIES, sharesToBars, stats } from './data'
import { BarList, Card, Chip, Heatmap, Section, Stat } from '../../components/ui'
import './SyntheticUniversePage.css'

const S = stats
const T = S.totals
const CHANNELS = ['Boutique Visit', 'Email', 'Web Form', 'WeChat', 'WhatsApp', 'Other Messaging']
const TEAM = { geneva: 'Geneva Client Care (catch-all)', local: 'Local client service teams', boutique: 'Boutique staff' } as Record<string, string>
const wk = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const demand = S.events.filter((e) => e.kind === 'demand' && e.amp > 0)
const marked = S.events.filter((e) => ['webform-redesign', 'geneva-summer-cover', 'price-revision', 'sync-incident', 'spam-wave-1', 'spam-wave-2', 'holiday-closure'].includes(e.id))
const weekOf = (d: string) => S.weekly.reduce((best, w) => (w.week <= d ? w.week : best), S.weekly[0].week)
const gv = S.sla.breach_by_market_group.find((x) => x.label === 'Geneva-served')?.breach
const lc = S.sla.breach_by_market_group.find((x) => x.label === 'Local team')?.breach
const passCount = S.validation.filter((v) => v.pass).length
const groups = [...S.validation.reduce((m, v) => m.set(v.group, [...(m.get(v.group) ?? []), v]), new Map<string, typeof S.validation>())]
// Per-column empty-rate checks are already charted above; show them as one summary line.
const emptyChecks = S.validation.filter((v) => v.check.startsWith('Empty '))
const checkGroups = groups.map(([g, checks]) => {
  if (g !== 'Field completeness') return [g, checks] as const
  const summary = { ...emptyChecks[0], check: 'Empty-field rates match profile', expected: `${emptyChecks.length} columns within ±0.5pp`, actual: `${emptyChecks.filter((c) => c.pass).length}/${emptyChecks.length}`, pass: emptyChecks.every((c) => c.pass) }
  return [g, [summary, ...checks.filter((c) => !c.check.startsWith('Empty '))]] as const
})
const completeness = [
  ...S.completeness.filter((c) => c.profile_empty != null).sort((a, b) => (b.profile_empty ?? 0) - (a.profile_empty ?? 0)),
  ...S.completeness.filter((c) => c.profile_empty == null),
]
const teams = Object.fromEntries(S.owners.by_team_kind.map((t) => [t.label, t]))
const tooltipStyle = { contentStyle: { border: '1px solid #d7d8d9', borderRadius: 0, fontSize: 12 }, labelFormatter: (l: unknown) => `Week of ${wk(String(l))}` }

const NAV = [
  ['why', 'Purpose'], ['figures', 'Key figures'], ['scenario', 'Scenario'], ['timeline', 'Timeline'], ['trends', 'Trends'],
  ['distributions', 'Distributions'], ['sla', 'Resolution & SLA'], ['noise', 'Noise'], ['fidelity', 'Fidelity'], ['samples', 'Sample cases'], ['tables', 'Tables'],
]

/** Salesforce Type picklist as observed in the real extract; meaning only where Chopard confirmed it. */
const TAXONOMY: { code: string; share: string; meaning?: string; category?: string }[] = [
  { code: 'AS', share: '49.2%', meaning: 'After-sales: workshop repair records (SR- subject) and customer enquiries', category: 'After Sales Services · After Sales Enquiries' },
  { code: 'SP', share: '19.2%', meaning: 'Spam', category: 'Excluded (spam)' },
  { code: 'BA', share: '10.4%' },
  { code: 'PI', share: '8.6%', meaning: 'Product information', category: 'Product Information' },
  { code: 'OT', share: '5.6%', meaning: 'Other', category: 'Other' },
  { code: 'RYI', share: '2.0%' },
  { code: 'OI', share: '1.7%', meaning: 'Order information', category: 'Order Information' },
  { code: 'PR', share: '1.0%' },
  { code: 'BS', share: '0.9%' },
  { code: 'RO', share: '0.8%', meaning: 'Return order', category: 'Returns' },
  { code: 'CA', share: '0.4%' },
  { code: 'CP', share: '0.06%' },
  { code: 'PS', share: '0.05%' },
  { code: 'PY', share: '0.04%' },
  { code: 'CM', share: '0.03%' },
  { code: 'CMB', share: '0.01%' },
]

export default function SyntheticUniversePage() {
  return (
    <div className="page su">
      <header className="page-header su-header">
        <div className="ui-eyebrow">Docs</div>
        <h1 className="page-title">The Synthetic Universe</h1>
        <p className="page-subtitle">
          A complete, assumed world of Chopard customer care: one year of Salesforce cases, conversations, products, prices, stock and the
          people who answer them. It is synthetic, so nothing here is real Chopard data, but it is shaped by the real 2026 case profile,
          by Chopard&rsquo;s own intent analysis and by what the customer care team told us. Its imperfections are deliberate.
        </p>
        <div className="ui-chips">
          <Chip kind="gold">Synthetic · assumed world</Chip>
          <Chip>{S.meta.period[0]} → {S.meta.period[1]}</Chip>
          <Chip>Seed {S.meta.seed}</Chip>
          <Chip>Scale {S.meta.scale}×</Chip>
          <Chip>Field gaps: {S.meta.gaps}</Chip>
          <Chip kind={passCount === S.validation.length ? 'ok' : 'warn'}>{passCount}/{S.validation.length} fidelity checks pass</Chip>
          <Chip>Generated {new Date(S.meta.generated_at).toLocaleString('en-GB')}</Chip>
        </div>
        <nav className="ui-toc">
          {NAV.map(([id, label]) => (
            <a key={id} href={`#${id}`}>{label}</a>
          ))}
        </nav>
      </header>

      <Section id="why" eyebrow="Purpose" title="Why build a world, not a sample">
        <div className="ui-grid-3">
          <Card title="Test the analysis">
            Every chart in this app can be built and checked before real Salesforce data reaches Snowflake. The world carries real signal (seasonality,
            regional overload, SLA drivers) so analysis has something true to find.
          </Card>
          <Card title="Test the agentic workflows">
            Intent classification, product-reference extraction, spam filtering, template selection and draft prefill all need realistic, messy
            inputs. Customers forget references, mix languages, write on WeChat with emoji, and quote prices that changed.
          </Card>
          <Card title="Score against ground truth">
            Every case has a hidden answer key: true intent, product, language, spam flag, ideal template and breach reason. Each injected
            imperfection is flagged, so a workflow&rsquo;s accuracy can be measured, not guessed.
          </Card>
        </div>
      </Section>

      <Section id="figures" eyebrow="At a glance" title="The world in numbers">
        <div className="ui-stats">
          <Stat label="Cases" value={num(T.cases)} sub="one year, about 140 a day" />
          <Stat label="Genuine customer cases" value={num(T.real)} sub={`${num(T.spam)} spam (${pct(T.spam / T.cases)})`} />
          <Stat label="Open at snapshot" value={num(T.open)} sub={pct(T.open / T.cases, 1)} />
          <Stat label="Case owners" value={num(T.owners)} sub={`${teams.geneva?.owners} Geneva · ${teams.local?.owners} local · ${teams.boutique?.owners} boutique`} />
          <Stat label="Countries" value={num(T.countries)} sub={`${T.languages_in_field} preferred-language codes`} />
          <Stat label="Boutiques" value={num(T.boutiques)} />
          <Stat label="Product references" value={num(T.products)} sub="watches, jewellery, accessories" />
          <Stat label="Customers" value={num(T.customers)} sub="fictitious person accounts" />
          <Stat label="Messages" value={num(T.emails + T.messaging_entries)} sub={`${num(T.emails)} emails · ${num(T.messaging_entries)} chat turns`} />
          <Stat label="48h SLA breached" value={pct(S.sla.breach_overall)} sub={`median ${S.sla.median_resolution_h}h · ${pct(S.sla.within_24h)} within 24h`} />
          <Stat label="Total rows" value={num(T.total_rows)} sub={`${Object.keys(S.tables).length} tables`} />
        </div>
      </Section>

      <Section id="scenario" eyebrow="The scenario" title="What this world describes">
        <div className="ui-prose">
          <h3>The Maison and the year</h3>
          <p>
            Chopard, the Geneva watch and jewellery maison, receives customer questions through its boutiques, email, the chopard.com contact form,
            WeChat, WhatsApp and other messaging apps. The year runs from November 2025 to November 2026, ending the week the real profile was taken.
            Volumes follow the luxury calendar: festive gifting, Lunar New Year, Valentine&rsquo;s Day, Ramadan and Eid, Watches and Wonders, Cannes and Golden Week.
          </p>
          <h3>Who answers</h3>
          <p>
            Boutique staff log in-person visits and own most of those cases. Thirteen local client service teams handle their own markets.
            Every market without a local team, including the Middle East, the Russian-speaking markets, India, Pakistan, Africa and much of Latin America, falls
            to a small <strong>Geneva catch-all team</strong>. One person there carries about {num(S.owners.top[0]?.cases)} cases a year, and the
            busiest 10% of owners hold {pct(S.owners.top_10pct_share)} of all cases.
          </p>
          <h3>What customers ask</h3>
          <p>
            Most questions are pre-purchase: price ({pct(S.distributions.intent_group.find((x) => x.label === 'price')?.share)}), availability, specifications,
            more photos and customisation. After-sales, orders, returns and authenticity form a small but slow tail. About {pct(S.distributions.secondary_intent_share)} of
            messages ask two things at once. Salesforce&rsquo;s <code>Type</code> code does not tell you this: it labels about half of all cases <code>AS</code> regardless
            of what the customer actually wants.
          </p>
          <h3>Workshop repairs are logged as cases too</h3>
          <p>
            When a boutique takes a piece in for repair it opens a case with a service request number as the subject (<code>SR-…</code>), a short staff note and no
            customer conversation. In the real extract these are 92% of all <code>AS</code> cases; here {num(S.workshop?.records)} records ({pct(S.workshop?.share_of_as)} of AS), from
            Boutique Visit and WeChat, closed when the piece comes back after a median {S.workshop?.median_close_days ?? '–'} days. The app shows them as <strong>After Sales
            Services</strong>, next to <strong>After Sales Enquiries</strong> (customers writing in), and counts them everywhere, but outside the 48h care SLA.
          </p>
          <h3>Why the 48h SLA slips</h3>
          <p>
            Breaches are not random. They come from the way work flows: the Geneva team is overloaded ({pct(gv)} breach against {pct(lc)} for local teams), after-sales waits on
            other teams, availability and customisation wait on boutiques and workshops, customers forget the reference so agents must ask, web forms are filed under the wrong
            topic, and weekends and holidays stop the clock for people but not for the SLA.
          </p>
          <p className="ui-source">
            Sources: volumes, status, Type, Origin, owners and field completeness come from the real 2026 profile. Intent shares come from Chopard&rsquo;s own analysis. Geneva coverage and pain points
            come from the account handover. Everything else, including timings, events, the catalogue and prices, is an assumption of this world.
          </p>
        </div>
        <div className="ui-grid-2">
          <Card title="Breach reasons (closed cases over 48h)">
            <BarList items={sharesToBars(S.sla.breach_reasons, humanise)} />
          </Card>
          <Card title="Who owns the cases">
            <BarList items={S.owners.by_team_kind.map((t) => ({ label: `${TEAM[t.label] ?? t.label} (${t.owners})`, value: t.cases / T.cases }))} highlight={(l) => l.startsWith('Geneva')} />
          </Card>
        </div>
      </Section>

      <Section id="timeline" eyebrow="Timeline" title="A year of events" intro="Demand events shape volume, operational events change how work is done, and data events break things on purpose.">
        <Card title="Weekly cases by channel, spam overlaid" wide note="Shaded bands mark demand events. The spam waves in March and September stand out as anomalies. The 6 October sync incident only shows at daily grain.">
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart data={S.weekly} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#f2f2f3" vertical={false} />
              <XAxis dataKey="week" tickFormatter={wk} tick={AXIS} minTickGap={30} />
              <YAxis tick={AXIS} />
              <Tooltip {...tooltipStyle} />
              {demand.map((e) => (
                <ReferenceArea key={e.id} x1={weekOf(e.start)} x2={weekOf(e.end)} fill={GOLD} fillOpacity={0.08} />
              ))}
              {CHANNELS.map((c, i) => (
                <Area key={c} type="monotone" dataKey={`ch_${c}`} name={c} stackId="1" stroke={SERIES[i]} fill={SERIES[i]} fillOpacity={0.85} />
              ))}
              <Area type="monotone" dataKey="spam" name="of which spam" stroke={GOLD} fill="none" strokeWidth={2} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </AreaChart>
          </ResponsiveContainer>
        </Card>
        <div className="su-events">
          {S.events.map((e) => (
            <div className="su-event" key={e.id}>
              <div className="su-event-date">
                {wk(e.start)}
                {e.end !== e.start && ` – ${wk(e.end)}`}
              </div>
              <div>
                <div className="su-event-title">
                  {e.title} <Chip kind={e.kind}>{e.kind}</Chip>
                </div>
                <div className="su-event-desc">{e.description}</div>
                <div className="su-event-tests">Tests: {e.tests}</div>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section id="trends" eyebrow="Trends" title="How the world moves over time">
        <div className="ui-grid-2">
          <Card title="48h breach rate by market group" note="Geneva-served markets breach more all year; the August cover (shaded) and the festive peak push them higher. The last weeks dip because slow cases from those weeks are still open (right-censoring), a trap for naive trend analysis.">
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={S.weekly} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid stroke="#f2f2f3" vertical={false} />
                <XAxis dataKey="week" tickFormatter={wk} tick={AXIS} minTickGap={30} />
                <YAxis tick={AXIS} tickFormatter={(v) => pct(v)} domain={[0, 'auto']} />
                <Tooltip {...tooltipStyle} formatter={(v) => pct(Number(v), 1)} />
                {marked.filter((e) => e.id === 'geneva-summer-cover').map((e) => (
                  <ReferenceArea key={e.id} x1={weekOf(e.start)} x2={weekOf(e.end)} fill={GOLD} fillOpacity={0.12} />
                ))}
                <Line dataKey="breach_geneva" name="Geneva-served" stroke={GOLD} strokeWidth={2} dot={false} />
                <Line dataKey="breach_local" name="Local team" stroke={INK} strokeWidth={1.5} dot={false} />
                <Line dataKey="breach_rate" name="All" stroke="#a2a3a4" strokeDasharray="4 3" dot={false} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </LineChart>
            </ResponsiveContainer>
          </Card>
          <Card title="Median first response and resolution (hours)" note={`The SLA line is ${S.meta.sla_hours}h, with a ${S.meta.sla_target_hours}h ambition. The Christmas closure shows as a spike.`}>
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={S.weekly} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid stroke="#f2f2f3" vertical={false} />
                <XAxis dataKey="week" tickFormatter={wk} tick={AXIS} minTickGap={30} />
                <YAxis tick={AXIS} domain={[0, 60]} />
                <Tooltip {...tooltipStyle} />
                <ReferenceLine y={S.meta.sla_hours} stroke={GOLD} strokeDasharray="4 3" label={{ value: '48h SLA', fontSize: 10, fill: '#6c6d70', position: 'insideTopRight' }} />
                <ReferenceLine y={S.meta.sla_target_hours} stroke="#d7d8d9" strokeDasharray="2 3" />
                <Line dataKey="median_resolution_h" name="Median resolution" stroke={INK} strokeWidth={2} dot={false} />
                <Line dataKey="median_first_response_h" name="Median first response" stroke="#a2a3a4" strokeWidth={1.5} dot={false} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </LineChart>
            </ResponsiveContainer>
          </Card>
          <Card title="Drift: web form redesign on 1 June" note="Product-reference capture jumps and web-form misfiling falls: a before/after test for impact analysis.">
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={S.weekly} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid stroke="#f2f2f3" vertical={false} />
                <XAxis dataKey="week" tickFormatter={wk} tick={AXIS} minTickGap={30} />
                <YAxis tick={AXIS} tickFormatter={(v) => pct(v)} />
                <Tooltip {...tooltipStyle} formatter={(v) => pct(Number(v), 1)} />
                <ReferenceLine x={weekOf('2026-06-01')} stroke={GOLD} label={{ value: 'Redesign', fontSize: 10, fill: '#6c6d70', position: 'insideTopLeft' }} />
                <Line dataKey="ref_capture_rate" name="Product_Reference__c filled" stroke={INK} strokeWidth={2} dot={false} />
                <Line dataKey="webform_misfiled_rate" name="Web forms misfiled" stroke={GOLD} strokeWidth={1.5} dot={false} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </LineChart>
            </ResponsiveContainer>
          </Card>
          <Card title="Still open at snapshot, by week created" note="Recent weeks are naturally open. The long tail behind them is the 'New' backlog that nobody answered.">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={S.weekly} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid stroke="#f2f2f3" vertical={false} />
                <XAxis dataKey="week" tickFormatter={wk} tick={AXIS} minTickGap={30} />
                <YAxis tick={AXIS} />
                <Tooltip {...tooltipStyle} />
                <Bar dataKey="still_open" name="Open cases" fill={INK} />
              </BarChart>
            </ResponsiveContainer>
          </Card>
        </div>
      </Section>

      <Section id="distributions" eyebrow="Distributions" title="What the cases look like">
        <div className="ui-grid-3">
          <Card title="Status">
            <BarList items={sharesToBars(S.distributions.status)} />
          </Card>
          <Card title="Channel">
            <BarList items={sharesToBars(S.distributions.channel)} />
          </Card>
          <Card title="True intent (genuine cases)">
            <BarList items={sharesToBars(S.distributions.intent_group, humanise)} />
          </Card>
          <Card title="Salesforce Type code" note="The 16 codes of the real Salesforce extract, at its relative frequencies. AS, PI, OT, OI, RO and SP (spam: 95% of SP cases are closed as irrelevant) have a confirmed meaning.">
            <BarList items={sharesToBars(S.distributions.type)} />
          </Card>
          <Card title="Region (genuine cases)">
            <BarList items={sharesToBars(S.distributions.region)} />
          </Card>
          <Card title="Market group" note="Geneva-served = every market without a local team.">
            <BarList items={sharesToBars(S.distributions.market_group)} highlight={(l) => l === 'Geneva-served'} />
          </Card>
          <Card title="Message language (truth)">
            <BarList items={sharesToBars(S.distributions.language_true)} />
          </Card>
          <Card title="Product collection asked about">
            <BarList items={sharesToBars(S.distributions.product_collection)} />
          </Card>
          <Card title="Other: sub-intents">
            <BarList items={sharesToBars(S.distributions.other_sub_intent, humanise)} />
          </Card>
        </div>
        <Card title="Case taxonomy: Type codes and workbench categories" wide note="Codes and their real case counts come from the Salesforce extract (DEV_DB.AI_CUSTOMER_SERVICE.CASE). Meanings are added to SLV.CASE_TYPE_MAP as Chopard confirms them; until then a code's cases show as Not yet categorised in the Workbench.">
          <table className="ui-table compact">
            <thead>
              <tr><th>Type code</th><th>Meaning</th><th>Real share</th><th>Workbench category</th></tr>
            </thead>
            <tbody>
              {TAXONOMY.map((r) => (
                <tr key={r.code}>
                  <td><code>{r.code}</code></td>
                  <td>{r.meaning ?? <span className="su-muted">Not confirmed</span>}</td>
                  <td>{r.share}</td>
                  <td>{r.category ?? <span className="su-muted">Not yet categorised</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="ui-card-note">
            The Type code alone is a weak label, so the workbench category is decided in this order: workshop repair records (Type AS with an SR- subject) → After Sales Services first, then the Product Information classification, then the web form subject the customer chose (online order question → Order Information, return of an online order → Returns, After Sales Service → After Sales Enquiries), then the confirmed Type meaning, then Other for remaining web forms.
          </p>
        </Card>
        <Card title="Type code by true intent (row %)" wide note="The 'AS' paradox: AS (after-sales) labels about half of all price, availability and specification questions. Type is a weak label; the workflows must read the text.">
          <Heatmap {...S.distributions.type_by_intent} rowLabel={humanise} />
        </Card>
        <Card title={`Raw Origin values (${S.distributions.origin_distinct} distinct)`} wide note="As in the real export, Origin mixes channels with chopard.com locale codes such as 'en-us' and 'ja-jp' (web-form cases).">
          <BarList items={sharesToBars(S.distributions.origin_raw)} />
        </Card>
      </Section>

      <Section id="sla" eyebrow="Resolution & SLA" title="Where time goes">
        <div className="ui-stats">
          <Stat label="Breached 48h" value={pct(S.sla.breach_overall)} sub="closed, genuine cases" />
          <Stat label="Resolved within 24h" value={pct(S.sla.within_24h)} sub="the ambition" />
          <Stat label="Median resolution" value={`${S.sla.median_resolution_h}h`} />
          <Stat label="Median first response" value={`${S.sla.median_first_response_h}h`} />
          <Stat label="Breach incl. spam" value={pct(S.sla.spam_effect.with_spam_breach)} sub="why spam should be excluded" />
        </div>
        <Card title="Resolution-time distribution by intent" wide>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={S.sla.buckets.map((b, i) => ({ bucket: b, ...Object.fromEntries(Object.entries(S.sla.histogram_by_intent).map(([k, v]) => [k, v[i]])) }))} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid stroke="#f2f2f3" vertical={false} />
              <XAxis dataKey="bucket" tick={AXIS} />
              <YAxis tick={AXIS} tickFormatter={(v) => pct(v)} />
              <Tooltip formatter={(v) => pct(Number(v), 1)} contentStyle={tooltipStyle.contentStyle} />
              <ReferenceLine x="48-72h" stroke={GOLD} strokeDasharray="4 3" />
              {Object.keys(S.sla.histogram_by_intent).map((k, i) => (
                <Bar key={k} dataKey={k} name={humanise(k)} fill={SERIES[i % SERIES.length]} />
              ))}
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <div className="ui-grid-3">
          <Card title="Breach by detailed intent">
            <BarList items={[...S.sla.breach_by_intent].sort((a, b) => b.breach - a.breach).map((x) => ({ label: humanise(x.label), value: x.breach }))} max={1} />
          </Card>
          <Card title="Breach by region">
            <BarList items={[...S.sla.breach_by_region].sort((a, b) => b.breach - a.breach).map((x) => ({ label: x.label, value: x.breach }))} max={1} highlight={(l) => l === 'Middle East'} />
          </Card>
          <Card title="Breach by channel">
            <BarList items={[...S.sla.breach_by_channel].sort((a, b) => b.breach - a.breach).map((x) => ({ label: x.label, value: x.breach }))} max={1} />
          </Card>
          <Card title="Breach by owning team">
            <BarList items={S.sla.breach_by_team.map((x) => ({ label: TEAM[x.label] ?? x.label, value: x.breach }))} max={1} highlight={(l) => l.startsWith('Geneva')} />
          </Card>
          <Card title="Breach by day created" note="Friday and weekend arrivals wait for Monday.">
            <BarList items={S.sla.breach_by_weekday.map((x) => ({ label: x.label, value: x.breach }))} max={1} />
          </Card>
          <Card title="First response vs resolution by channel (median h)">
            <BarList items={S.sla.breach_by_channel.map((x) => ({ label: `${x.label} · first ${x.median_first_response_h}h`, value: x.median_h ?? 0 }))} format={(v) => `${v.toFixed(1)}h`} />
          </Card>
        </div>
      </Section>

      <Section id="noise" eyebrow="Imperfection by design" title="The noise catalogue" intro="Each imperfection is injected deliberately and flagged in the ground truth, so a workflow can be scored on exactly the cases that are meant to trip it up.">
        <table className="ui-table">
          <thead>
            <tr>
              <th>Imperfection</th>
              <th>Population</th>
              <th className="num">Rate</th>
              <th className="num">Cases</th>
              <th>What it tests</th>
            </tr>
          </thead>
          <tbody>
            {S.noise.map((n) => (
              <tr key={n.id}>
                <td>{n.label}</td>
                <td className="muted">{n.population}</td>
                <td className="num">{pct(n.rate, 1)}</td>
                <td className="num">{num(n.count)}</td>
                <td className="muted">{n.tests}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        id="fidelity"
        eyebrow="Fidelity"
        title="How closely it matches the real profile"
        intro="The Salesforce-shaped CASE table reproduces the measured 2026 profile: the same 23 text columns, date and ID formats, value mixes and empty-field rates. Noise sits on top of this baseline; it does not distort it."
      >
        <div className="ui-stats">
          <Stat label="Checks passing" value={`${passCount}/${S.validation.length}`} sub={`${groups.length} groups`} />
          <Stat label="Columns profiled" value={`${S.fidelity.profiled_columns}/${S.fidelity.total_columns}`} sub="3 not reported in the profile" />
          <Stat label="Mean deviation" value={`${S.fidelity.mean_abs_dev_pp.toFixed(2)}pp`} sub="empty-field rate vs profile" />
          <Stat label="Largest deviation" value={`${S.fidelity.max_abs_dev_pp.toFixed(2)}pp`} sub={`${S.fidelity.within_half_pp}/${S.fidelity.profiled_columns} within ±0.5pp`} />
        </div>

        <Card title="Empty-field rate by column: synthetic vs real profile" wide note="Bars show the synthetic empty rate; the gold tick marks the real profile. Profiled columns are sorted by emptiness; unprofiled columns follow.">
          <div className="su-comp">
            <div className="su-comp-row is-head">
              <span>Column</span>
              <span />
              <span className="num">Synthetic</span>
              <span className="num">Profile</span>
              <span className="num">Δ</span>
            </div>
            {completeness.map((c) => (
              <div className={`su-comp-row${c.profile_empty == null ? ' is-unprofiled' : ''}`} key={c.column}>
                <code>{c.column}</code>
                <span className="su-comp-track">
                  <span className="su-comp-fill" style={{ width: `${c.synthetic_empty * 100}%` }} />
                  {c.profile_empty != null && <span className="su-comp-mark" style={{ left: `${c.profile_empty * 100}%` }} />}
                </span>
                <span className="num">{pct(c.synthetic_empty, 1)}</span>
                <span className="num muted">{c.profile_empty == null ? c.note : pct(c.profile_empty, 1)}</span>
                <span className="num muted">{c.delta_pp == null ? '' : `${c.delta_pp >= 0 ? '+' : ''}${c.delta_pp.toFixed(2)}pp`}</span>
              </div>
            ))}
          </div>
        </Card>

        <div className="su-checks">
          {checkGroups.map(([group, checks]) => (
            <div className="su-check-group" key={group}>
              <div className="su-check-head">
                <span className="ui-card-title">{group}</span>
                <Chip kind={checks.every((c) => c.pass) ? 'ok' : 'warn'}>{checks.every((c) => c.pass) ? 'all pass' : 'review'}</Chip>
              </div>
              <div className="su-check-source">Source: {checks[0].source}</div>
              {checks.map((v) => (
                <div className="su-check" key={v.check}>
                  <span className={`ui-dot ${v.pass ? 'ok' : 'fail'}`} />
                  <span className="su-check-name">
                    {v.check}
                    <span className="su-check-target">target {v.expected}</span>
                  </span>
                  <span className="su-check-actual">{v.actual}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </Section>

      <Section id="samples" eyebrow="Sample cases" title="What a record actually looks like" intro="Raw records as a pipeline would see them, next to the hidden ground truth.">
        <div className="su-samples">
          {S.samples.map((s) => (
            <div className="su-sample" key={s.case.CaseNumber}>
              <div className="su-sample-head">
                <strong>#{s.case.CaseNumber}</strong>
                <Chip>{s.case.Origin}</Chip>
                <Chip>{s.case.Type}</Chip>
                <Chip kind={s.case.Status === 'Closed' ? 'ok' : 'warn'}>{s.case.Status}</Chip>
              </div>
              {s.case.Subject && <div className="su-sample-subject">{s.case.Subject}</div>}
              <pre className="su-sample-body">{s.case.Description}</pre>
              {s.conversation.slice(1).map((m, i) => (
                <div key={i} className={`su-msg ${m.who === 'Agent' ? 'agent' : 'customer'}`}>
                  <span className="su-msg-who">{m.who}</span>
                  <pre>{m.body}</pre>
                </div>
              ))}
              <div className="su-truth">
                {Object.entries(s.truth).filter(([, v]) => v != null).map(([k, v]) => (
                  <span key={k}><em>{humanise(k.replace('true_', ''))}</em> {String(v)}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section id="tables" eyebrow="Tables" title="What the universe contains" intro={<>Generated by <code>universe-generator/generate.py</code> and loaded to Snowflake with <code>universe-generator/load.sh</code> (BRZ / REF / GROUND_TRUTH schemas).</>}>
        <div className="ui-grid-3">
          {(['bronze', 'reference', 'ground_truth'] as const).map((layer) => (
            <Card key={layer} title={{ bronze: 'Bronze: Salesforce-shaped', reference: 'Reference: knowledge sources', ground_truth: 'Ground truth: hidden answer key' }[layer]}>
              <BarList items={Object.entries(S.tables).filter(([k]) => k.startsWith(layer)).map(([k, v]) => ({ label: k.split('.')[1], value: v }))} format={(v) => num(v)} />
            </Card>
          ))}
        </div>
      </Section>
    </div>
  )
}
