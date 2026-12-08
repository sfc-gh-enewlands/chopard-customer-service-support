import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { BarList, Card, Heatmap, Section } from '../../components/ui'
import { AXIS, GOLD, humanise, INK, num, pct } from '../../components/ui/format'
import { KpiStrip, PageHeader, PerfTable, Segments, SpeedChart, WeeklyStack } from './components'
import { explore } from './data'

const E = explore
const P = E.products
const method = (l: string) => P.method.find((m) => m.label === l)?.share ?? 0
const identified = 1 - method('Unresolved') - method('Collection only')
const watches = P.category.find((c) => c.label === 'watch')
const jewellery = P.category.find((c) => c.label === 'jewellery')
const topColl = P.collection[0]
const weekOf = (d: string) => P.weekly_collection.reduce((best, w) => (w.week <= d ? w.week : best), P.weekly_collection[0].week)
const wk = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const METHOD_COLORS = ['#010307', '#36383c', '#6c6d70', '#a2a3a4', '#e3b339', '#d7d8d9']
const methods = ['Ref field', 'Ref in text', 'Model code', 'Model name', 'Collection only', 'Unresolved']
const ordered = methods.map((m) => P.method.find((x) => x.label === m)).filter(Boolean) as typeof P.method
const catLabel = (c: string) => (c === 'Unresolved' ? 'Unresolved' : humanise(c))

export default function ProductsPage() {
  return (
    <div className="page su">
      <PageHeader
        eyebrow="Explore"
        title="Products"
        subtitle="Which pieces customers ask about, and how quickly those cases close. Products are identified from the CASE table: the reference field where present, otherwise extracted from the subject and message text and matched to the product master."
        chips={[`${num(E.meta.cases_analysed)} cases`, `${E.meta.period[0]} → ${E.meta.period[1]}`, 'Source: CASE table + product master', 'Synthetic universe']}
      />
      <KpiStrip perf={E.overall} sla={E.meta.sla_hours} />

      <Section
        id="identification"
        eyebrow="Identification"
        title="Finding the product in each case"
        intro={
          <>
            Only {pct(method('Ref field'))} of cases carry a usable <code>Product_Reference__c</code>. Reading the message text lifts identification to {pct(identified)} at model level,
            which is the join key to price, stock, specifications and photos.
          </>
        }
      >
        <div className="ui-grid-2">
          <Card title="How the product was identified" note="Exact refs come from the field or the text; model names are matched against the product master; a collection name alone ('my Happy Sport') is not enough to answer.">
            <Segments items={ordered} colors={METHOD_COLORS} />
            <div className="ex-callout" style={{ marginTop: 18 }}>
              Data gap: capture the reference at intake (web form, chat, boutique log) and validate it against the product master. The June web-form redesign shows the effect: the field fills more often for web cases.
            </div>
          </Card>
          <Card title="Identification method by channel (row %)">
            <Heatmap {...P.method_by_channel} />
          </Card>
        </div>
      </Section>

      <Section
        id="categories"
        eyebrow="Categories & collections"
        title="What customers ask about"
        intro={
          <>
            Watches account for {pct(watches?.share)} of cases and jewellery for {pct(jewellery?.share)}. {topColl.label} alone drives {pct(topColl.cases / E.meta.cases_analysed)} of all cases.
          </>
        }
      >
        <div className="ui-grid-2">
          <Card title="Performance by category">
            <PerfTable rows={P.category.map((c) => ({ ...c, label: catLabel(c.label) }))} overall={E.overall} label="Category" />
          </Card>
          <Card title="Cases by collection">
            <BarList items={P.collection.map((c) => ({ label: c.label, value: c.cases }))} format={(v) => num(v)} highlight={(l) => l === topColl.label} />
          </Card>
        </div>
        <Card title="Weekly cases by collection (top 6)" wide note="Happy Hearts spikes for Valentine's Day; Alpine Eagle jumps after the Watches and Wonders launch on 15 April.">
          <WeeklyStack data={P.weekly_collection} keys={Object.keys(P.weekly_collection[0]).filter((k) => k !== 'week')} marks={[{ week: weekOf('2026-02-09'), label: "Valentine's" }, { week: weekOf('2026-04-15'), label: 'W&W launch' }]} />
        </Card>
        <div className="ui-grid-2">
          <Card title={`New launch: ${P.launch_family ?? 'new references'}`} note="Cases about references launched on 15 April. A catalogue or price list that lags the launch leaves these unanswerable.">
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={P.launch_weekly} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid stroke="#f2f2f3" vertical={false} />
                <XAxis dataKey="week" tickFormatter={wk} tick={AXIS} minTickGap={30} />
                <YAxis tick={AXIS} />
                <Tooltip contentStyle={{ border: '1px solid #d7d8d9', borderRadius: 0, fontSize: 12 }} labelFormatter={(l) => `Week of ${wk(String(l))}`} />
                <ReferenceLine x={weekOf('2026-04-15')} stroke={GOLD} strokeDasharray="3 3" />
                <Area type="monotone" dataKey="new" name="Cases on new refs" stroke={GOLD} fill={GOLD} fillOpacity={0.35} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </Card>
          <Card title="Collection by channel (row %)">
            <Heatmap {...P.collection_by_channel} />
          </Card>
        </div>
      </Section>

      <Section id="models" eyebrow="Models & references" title="The pieces behind the volume">
        <div className="ui-grid-2">
          <Card title="Top models">
            <PerfTable rows={P.family} overall={E.overall} label="Model" />
          </Card>
          <Card title="Median vs P90 by top model">
            <SpeedChart rows={P.family.slice(0, 10)} sla={E.meta.sla_hours} height={340} />
          </Card>
        </div>
        <div className="ui-grid-2">
          <Card title="Most-asked references" note="Only cases where the exact reference was found (field or text).">
            <table className="ex-perf">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Model</th>
                  <th className="num">Cases</th>
                  <th className="num">Median</th>
                  <th className="num">Breach</th>
                </tr>
              </thead>
              <tbody>
                {P.refs.map((r) => (
                  <tr key={r.ref}>
                    <td><code>{r.ref}</code></td>
                    <td className="muted">{r.family}</td>
                    <td className="num">{num(r.cases)}</td>
                    <td className="num">{r.median_h}h</td>
                    <td className="num" style={{ color: (r.breach ?? 0) > (E.overall.breach ?? 0) ? '#8a6a14' : INK }}>{pct(r.breach)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="Salesforce Type by product category (row %)" note="Type is a weak label: most watch and jewellery questions are coded AS (after-sales) even though they are pre-purchase questions.">
            <Heatmap {...P.type_by_category} rowLabel={catLabel} />
          </Card>
        </div>
      </Section>
    </div>
  )
}
