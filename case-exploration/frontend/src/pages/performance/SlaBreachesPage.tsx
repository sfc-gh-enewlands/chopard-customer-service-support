import { Link } from 'react-router-dom'
import { Card, Heatmap, Section } from '../../components/ui'
import { num, pct } from '../../components/ui/format'
import { PageHeader, PerfTable } from '../explore/components'
import { BacklogChart, BreachTrend, BucketChart, Delta, Kpis, NeedsStar, SegmentExplorer } from './components'
import { gold, HEADLINE, wk } from './data'

const G = gold
const L = G.last_30d
const P = G.prior_30d
const { sla_hours: SLA } = G.meta
const open = G.overall.open
const stale = G.open_age.find((b) => b.bucket === '> 30 days')?.total ?? 0
const backlogStart = G.backlog.find((b) => b.day.endsWith('-01'))
const peak = G.weekly.reduce((a, b) => ((b.breach ?? 0) > (a.breach ?? 0) ? b : a))
const named = (rows: typeof G.teams) => rows.map((r) => ({ ...r, label: r.label }))

export default function SlaBreachesPage() {
  if (G.meta.gold_model === 'fact_only') return <NeedsStar title="SLA Breaches" />
  return (
    <div className="page su">
      <PageHeader
        eyebrow="Performance"
        title="SLA Breaches"
        subtitle={`Cases closed after the ${SLA}h SLA, and open cases already past it. Headline figures cover cases closed in the last 30 days of data; the backlog is measured daily to the snapshot.`}
        chips={[`${num(G.overall.breached)} breaches in the period`, `Headline: closed ${HEADLINE}`, `As of ${G.meta.as_of.slice(0, 10)}`, 'Source: GLD.FCT_CASE + FCT_BACKLOG_DAILY']}
      />

      <Kpis
        items={[
          { label: `Breach rate (> ${SLA}h)`, value: pct(L.breach, 1), sub: <Delta now={L.breach} before={P.breach} asPct /> },
          { label: 'Breached cases', value: num(L.breached), sub: 'closed in the last 30 days' },
          { label: 'Open now', value: num(open), sub: `${pct(G.overall.open_share, 1)} of genuine cases` },
          { label: `Open past ${SLA}h`, value: num(G.overall.open_overdue), sub: 'already in breach' },
          { label: 'Open over 30 days', value: num(stale), sub: `${pct(stale / open)} of the backlog` },
        ]}
      />

      <Section id="trend" eyebrow="Trend" title="Closed after the SLA" intro={<>About {pct(L.breach)} of resolved cases miss the {SLA}h SLA, a rate that has held near 30% all year apart from a peak of {pct(peak.breach)} in the week of {wk(peak.week)}. The lever is the slow tail, not the median.</>}>
        <Card title="Weekly breaches" wide note="By closure week; only complete weeks are shown.">
          <BreachTrend />
        </Card>
      </Section>

      <Section
        id="backlog"
        eyebrow="Open backlog"
        title="The backlog only grows"
        intro={
          <>
            Open cases rise from {num(backlogStart?.open_cases)} on {backlogStart?.day} to {num(open)} at the snapshot, and {pct(stale / open)} of today&apos;s open cases are more than 30 days old. Cases this old are unlikely to still be in active work; if they were answered but never closed in Salesforce (to confirm with the team), they inflate the backlog and hide the cases genuinely waiting. A closure rule for long-pending cases would make the backlog actionable.
          </>
        }
      >
        <div className="ui-grid-2">
          <Card title="Open cases per day, by age" note={`Gold = already past the ${SLA}h SLA.`}>
            <BacklogChart />
          </Card>
          <Card title="Open cases at the snapshot, by age" note="Gold labels: past the SLA.">
            <BucketChart rows={G.open_age} breachFrom="2–5 days" />
          </Card>
        </div>
      </Section>

      <Section id="drivers" eyebrow="Drivers" title="Who breaches, and where" intro="Segments sorted by breach rate. Compare each to the overall rate (grey tick).">
        <SegmentExplorer mode="breach" />
        <Card title="Breach rate by channel and region" wide note="Resolved cases; darker = more breaches. Blank = fewer than 30 resolved cases (e.g. WeChat outside Greater China).">
          <Heatmap {...G.breach_channel_region} />
        </Card>
        <Card wide title="Breach rate by team and day the case arrived" note={`Client service cases created on a Friday or Saturday breach far more often: the ${SLA}h clock keeps running over the weekend.`}>
          <Heatmap {...G.breach_dow_team} />
        </Card>
      </Section>

      <Section id="hotspots" eyebrow="Hotspots" title="Most breaches by volume">
        <div className="ui-grid-2">
          <Card title="Client service teams" note="Boutiques excluded; teams with at least 100 resolved cases. Grey figure = breached cases; sorted by it.">
            <PerfTable rows={named(G.teams)} overall={G.overall} label="Team" showShare={false} renderLabel={(r) => <>{r.label} <span className="pf-count">{num((r as (typeof G.teams)[number]).breached)}</span></>} />
          </Card>
          <Card title="Countries" note="At least 150 resolved cases. Sorted by number of breaches.">
            <PerfTable rows={G.countries} overall={G.overall} label="Country" showShare={false} renderLabel={(r) => <>{r.label} <span className="pf-count">{num((r as (typeof G.countries)[number]).breached)}</span></>} />
          </Card>
        </div>
      </Section>

      <p className="pf-foot">
        A breach is a closed case whose time-to-resolution exceeds {SLA}h; an open case is overdue once its age passes {SLA}h. Spam (Closed-Irrelevant) is excluded. See <Link to="/time-to-resolution">Time to Resolution</Link> for the full distribution. Data: {G.meta.source}, exported {G.meta.exported_at.slice(0, 10)}.
      </p>
    </div>
  )
}
