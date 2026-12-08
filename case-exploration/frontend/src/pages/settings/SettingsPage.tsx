import { CheckCircle2, CircleAlert, Database, Loader2, Plug, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { gold } from '../performance/data'
import '../PlaceholderPage.css'
import './SettingsPage.css'

interface TargetInfo {
  name: string
  label: string
  description: string
  account: string | null
  user: string | null
  configured: boolean
  role: string | null
  warehouse: string
  database: string
  create_schemas: string[]
  allow_build: boolean
  layers: Record<string, string>
  sources: Record<string, string>
}

interface TestResult {
  ok: boolean
  error?: string
  session?: { account: string; user: string; role: string; warehouse: string; database: string }
  sources?: Record<string, boolean>
  gold?: Record<string, boolean>
  ready?: boolean
}

const LAYER_LABEL: Record<string, string> = { slv: 'Silver', gld: 'Gold' }

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  const body = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
  return body as T
}

function Check({ ok }: { ok: boolean | undefined }) {
  if (ok == null) return <span className="st-dot" />
  return ok ? <CheckCircle2 size={13} className="st-ok" /> : <CircleAlert size={13} className="st-bad" />
}

function TargetCard({ t, active, onUse, busy }: { t: TargetInfo; active: boolean; onUse: () => void; busy: boolean }) {
  const [test, setTest] = useState<TestResult | null>(null)
  const [testing, setTesting] = useState(false)
  const run = async () => {
    setTesting(true)
    try {
      setTest(await api<TestResult>(`/targets/${t.name}/test`, { method: 'POST' }))
    } catch (e) {
      setTest({ ok: false, error: (e as Error).message })
    } finally {
      setTesting(false)
    }
  }
  const params: [string, string][] = [
    ['Account', t.account ?? 'not configured'],
    ['User', t.user ?? '–'],
    ['Role', t.role ?? 'connection default'],
    ['Warehouse', t.warehouse],
    ['Database', t.database],
    ['Creates schemas', t.create_schemas.length ? t.create_schemas.join(', ') : 'none'],
    ['Build allowed', t.allow_build ? 'yes' : 'no'],
  ]
  return (
    <section className={`st-target${active ? ' is-active' : ''}`}>
      <div className="st-head">
        <div>
          <div className="st-name">
            <Database size={16} strokeWidth={1.4} /> {t.label}
          </div>
          <code className="st-conn">{t.name}</code>
        </div>
        {active ? (
          <span className="st-badge">Active</span>
        ) : (
          <button type="button" className="st-btn is-primary" onClick={onUse} disabled={busy || !t.configured}>
            Use this target
          </button>
        )}
      </div>
      <p className="st-desc">{t.description}</p>

      <dl className="st-params">
        {params.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>

      <div className="st-grid">
        <div>
          <div className="st-sub">Layers</div>
          <ul className="st-list">
            {Object.entries(t.layers).map(([k, v]) => (
              <li key={k}>
                <span>{LAYER_LABEL[k] ?? k}</span>
                <code>{v}…</code>
                {test?.gold && k === 'gld' && <Check ok={test.ready} />}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <div className="st-sub">Sources</div>
          <ul className="st-list">
            {Object.entries(t.sources).map(([k, v]) => (
              <li key={k}>
                <span>{k.replace('_', ' ')}</span>
                <code>{v}</code>
                {test?.sources && <Check ok={test.sources[k]} />}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="st-actions">
        <button type="button" className="st-btn" onClick={run} disabled={testing || !t.configured}>
          {testing ? <Loader2 size={13} className="st-spin" /> : <Plug size={13} />} Test connection
        </button>
        {test && (
          <span className={`st-result${test.ok ? '' : ' is-error'}`}>
            {test.ok && test.session
              ? `Connected as ${test.session.user} · ${test.session.role} · ${test.session.warehouse}. ${test.ready ? 'Gold layer built.' : 'Gold layer not built.'}`
              : test.error}
          </span>
        )}
      </div>
    </section>
  )
}

export default function SettingsPage() {
  const [targets, setTargets] = useState<TargetInfo[] | null>(null)
  const [active, setActive] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ active: string; targets: TargetInfo[] }>('/targets')
      setTargets(r.targets)
      setActive(r.active)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const use = async (name: string) => {
    setBusy(true)
    try {
      const r = await api<{ active: string }>('/targets/active', { method: 'PUT', body: JSON.stringify({ name }) })
      setActive(r.active)
      setRefresh(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const exportData = async () => {
    setBusy(true)
    setRefresh(null)
    try {
      const r = await api<{ meta: { target: string; exported_at: string } }>('/export', { method: 'POST' })
      setRefresh({ ok: true, text: `Refreshed from ${r.meta.target} at ${r.meta.exported_at.slice(11, 16)} UTC. Pages reload automatically in dev; rebuild for a static deploy.` })
    } catch (e) {
      setRefresh({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const shown = gold.meta
  return (
    <div className="page">
      <header className="page-header">
        <h1 className="page-title">Settings</h1>
        <p className="page-subtitle">
          Choose which Snowflake environment the app reads from. Targets and their differences (role, warehouse, database, where each layer and source lives) are defined in <code>backend/targets.toml</code>; only <code>chopard*</code> connections are allowed and credentials stay in your Snowflake connection config.
        </p>
      </header>

      <section className="st-current">
        <div>
          <div className="st-sub">App data currently shown</div>
          <div className="st-current-value">
            {shown.target_label ?? shown.target ?? 'unknown'} <code>{shown.source}</code>
          </div>
          <div className="st-current-meta">Exported {shown.exported_at.replace('T', ' ').slice(0, 16)} UTC · data as of {shown.as_of.slice(0, 10)}</div>
        </div>
        <div className="st-current-actions">
          <button type="button" className="st-btn is-primary" onClick={exportData} disabled={busy || !targets}>
            {busy ? <Loader2 size={13} className="st-spin" /> : <RefreshCw size={13} />} Refresh from {active || 'active target'}
          </button>
          {refresh && <span className={`st-result${refresh.ok ? '' : ' is-error'}`}>{refresh.text}</span>}
        </div>
      </section>

      {error && !targets && (
        <div className="st-offline">
          <CircleAlert size={16} />
          <div>
            Backend API not reachable ({error}). Start it with <code>npm run api</code> (or <code>python3 backend/server.py</code>) alongside the dev server.
          </div>
        </div>
      )}
      {error && targets && <div className="st-offline"><CircleAlert size={16} /> {error}</div>}

      <div className="st-targets">
        {targets?.map((t) => (
          <TargetCard key={t.name} t={t} active={t.name === active} onUse={() => use(t.name)} busy={busy} />
        ))}
      </div>
    </div>
  )
}
