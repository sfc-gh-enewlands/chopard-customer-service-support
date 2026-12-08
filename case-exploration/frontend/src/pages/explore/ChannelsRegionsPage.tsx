import { useSearchParams } from 'react-router-dom'
import { Card, Heatmap, Section } from '../../components/ui'
import { num, pct } from '../../components/ui/format'
import { ChannelIcon, ChannelLabel } from './ChannelIcon'
import { KpiStrip, PageHeader, PerfTable, Segments, SpeedChart, WeeklyStack } from './components'
import { CHANNELS, explore, type Perf } from './data'
import WorldMap from './WorldMap'

const E = explore
const ch = E.channels
const rg = E.regions
const regions = rg.breakdown
const locales = ch.origin_map.filter((o) => o.channel === 'Web Form')
const named = ch.origin_map.filter((o) => o.channel !== 'Web Form')
const fieldShare = rg.country_method.find((m) => m.label === 'Case_Country__c')?.share ?? 0
const unresolved = rg.country_method.find((m) => m.label === 'Unresolved')?.share ?? 0
const maxRegion = Math.max(...regions.map((r) => r.cases))

function ChannelCards({ rows, overall }: { rows: Perf[]; overall: Perf }) {
  return (
    <div className="ex-channels">
      {rows.map((r) => {
        const worse = (r.breach ?? 0) > (overall.breach ?? 0)
        return (
          <div className="ex-ch" key={r.label}>
            <div className="ex-ch-head">
              <ChannelIcon name={r.label} />
              {r.label}
            </div>
            <div className="ex-ch-value">{num(r.cases)}</div>
            <div className="ex-ch-sub">{pct(r.share, 1)} of cases</div>
            <div className="ex-ch-row">
              <span>Median <b>{r.median_h}h</b></span>
              <span className={worse ? 'is-gold' : ''}>Breach <b>{pct(r.breach)}</b></span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default function ChannelsRegionsPage() {
  const [params, setParams] = useSearchParams()
  const region = params.get('region')
  const selected = region && E.scopes[region] ? region : null
  const scope = E.scopes[selected ?? 'All']
  const select = (r: string | null) => setParams(r ? { region: r } : {}, { replace: false })
  const geneva = scope.market_group.find((m) => m.label === 'Geneva-served')
  const local = scope.market_group.find((m) => m.label === 'Local team')
  const topChannel = [...scope.channels].sort((a, b) => b.cases - a.cases)[0]
  const slowChannel = [...scope.channels].filter((c) => c.cases > 30).sort((a, b) => (b.breach ?? 0) - (a.breach ?? 0))[0]

  return (
    <div className="page su">
      <PageHeader
        eyebrow="Explore"
        title="Channels & Regions"
        subtitle="Where customers reach Chopard from, and how quickly each channel and region gets an answer. Click a country or region to focus the page; spam (Closed-Irrelevant) is excluded."
        chips={[`${num(E.meta.cases_analysed)} cases`, `${E.meta.period[0]} → ${E.meta.period[1]}`, 'Source: CASE table + reference dimensions', 'Synthetic universe']}
      />

      <div className="ex-map-card">
        <WorldMap stats={E.country_stats} selected={selected} onSelect={select} />
        <div className="ex-regions">
          <div className="ex-regions-title">Regions</div>
          {regions.map((r) => {
            const worse = (r.breach ?? 0) > (E.overall.breach ?? 0)
            return (
              <button type="button" key={r.label} className={`ex-region${selected === r.label ? ' is-on' : ''}`} onClick={() => select(selected === r.label ? null : r.label)}>
                <span className="ex-region-name">{r.label}</span>
                <span className="ex-region-cases">{num(r.cases)}</span>
                <span className="ex-region-meta">
                  <span>median {r.median_h}h</span>
                  <span className={worse ? 'is-gold' : ''}>breach {pct(r.breach)}</span>
                </span>
                <span className="ex-region-bar"><span style={{ width: `${(r.cases / maxRegion) * 100}%` }} /></span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="ex-scope">
        <span className="ex-scope-name">{selected ?? 'All regions'}</span>
        {selected && (
          <button type="button" onClick={() => select(null)}>
            Show all regions
          </button>
        )}
      </div>
      <KpiStrip perf={scope.overall} sla={E.meta.sla_hours} />

      <Section
        id="channels"
        eyebrow="Channels"
        title="How customers get in touch"
        intro={
          <>
            {topChannel.label} is the largest channel{selected ? ` in ${selected}` : ''} ({pct(topChannel.share)}). {slowChannel.label} breaches most often ({pct(slowChannel.breach)}).
            {geneva && local && geneva.cases > 0 && local.cases > 0 && <> Markets served from Geneva breach at {pct(geneva.breach)} against {pct(local.breach)} for markets with a local team.</>}
          </>
        }
      >
        <ChannelCards rows={scope.channels} overall={E.overall} />
        <Card title="Weekly cases by channel" wide note="Switch to Share to see the mix shift through the year.">
          <WeeklyStack data={scope.channel_weekly} keys={CHANNELS} height={260} />
        </Card>
        <div className="ui-grid-2">
          <Card title="Performance by channel" note="Gold breach bars are worse than the overall rate (grey tick).">
            <PerfTable rows={scope.channels} overall={E.overall} label="Channel" renderLabel={(r) => <ChannelLabel name={r.label} />} />
          </Card>
          <Card title="Median vs P90 time-to-resolution">
            <SpeedChart rows={scope.channels} sla={E.meta.sla_hours} />
          </Card>
        </div>
      </Section>

      <Section id="countries" eyebrow="Countries" title={selected ? `Countries in ${selected}` : 'Top countries'}>
        <div className="ui-grid-2">
          <Card title={selected ? `${scope.countries.length} countries` : `Top 12 of ${rg.countries_resolved} countries`}>
            <PerfTable rows={scope.countries.slice(0, 12).map((c) => ({ ...c, label: c.name }))} overall={E.overall} label="Country" />
          </Card>
          <Card title="Geneva catch-all vs local teams" note="Geneva-served = every market without a local client service team.">
            <PerfTable rows={scope.market_group.filter((m) => m.cases > 0)} overall={E.overall} label="Market group" />
          </Card>
        </div>
      </Section>

      {!selected && (
        <Section id="data" eyebrow="Data quality" title="How channel and country are derived">
          <div className="ui-grid-2">
            <Card title={`Decoding Origin (${ch.origin_distinct} raw values)`} note="Salesforce Origin mixes channels with chopard.com locale codes; locale codes are web-form submissions.">
              <div className="ex-origin-group">
                <div className="ex-origin">
                  {named.map((o) => (
                    <div key={o.origin}>
                      <code><ChannelIcon name={o.origin} size={13} />{o.origin}</code>
                      <span>{num(o.cases)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="ex-origin-group">
                <h4><ChannelIcon name="Web Form" size={13} /> {locales.length} locale codes → Web Form <b>· top: {locales.slice(0, 6).map((l) => l.origin).join(', ')}</b></h4>
              </div>
            </Card>
            <Card title="How the country was resolved" note={`Case_Country__c covers only ${pct(fieldShare)} of cases; chaining boutique account, web locale and subsidiary leaves ${pct(unresolved, 1)} unresolved.`}>
              <Segments items={rg.country_method} />
            </Card>
          </div>
          <Card title="Channel mix by region (row %)" wide>
            <Heatmap {...rg.channel_by_region} />
          </Card>
        </Section>
      )}
    </div>
  )
}
