import { Check, ChevronDown, ChevronRight, FileText, Languages, Loader2, PanelRightClose, PanelRightOpen, Pencil, Search, ShieldCheck, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChannelIcon } from '../explore/ChannelIcon'
import { countryName, fetchCase, fetchQueue, IN_SCOPE, inLang, postAction, REJECT_CODES, TOPICS, type CaseDetail, type FacetKey, type Pool, type Queue, type QueueCase, type QueueFilters, type RejectCode, type Topic, type ViewLang } from './api'
import '../PlaceholderPage.css'
import './ProductInformationPage.css'

const POOLS: { id: Pool; label: string; hint: string }[] = [
  { id: 'answered', label: 'Needs approval', hint: 'The agent drafted a reply' },
  { id: 'could_not_answer', label: 'Agent could not answer', hint: 'Needs a reply from you' },
]
const TOPIC_LABEL: Record<Topic, string> = {
  price: 'Price', availability: 'Availability', specifications: 'Specifications', photos: 'Photos', customization: 'Customization', other: 'Other',
}
const langName = (code: string | null) => {
  if (!code) return '–'
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code.replace('_', '-')) ?? code
  } catch {
    return code
  }
}
const VIEW_LANGS: { id: ViewLang; label: string }[] = [
  { id: 'orig', label: 'Original' },
  { id: 'en', label: 'English' },
  { id: 'fr', label: 'Français' },
]
const LANG_KEY = 'chopard-cc.case-view-lang'

function LangSwitch({ lang, onChange }: { lang: ViewLang; onChange: (l: ViewLang) => void }) {
  return (
    <div className="ci-lang" role="group" aria-label="Customer message language">
      <Languages size={14} />
      {VIEW_LANGS.map((l) => (
        <button type="button" key={l.id} className={lang === l.id ? 'is-on' : ''} onClick={() => onChange(l.id)}>
          {l.label}
        </button>
      ))}
    </div>
  )
}

/** Full-screen view of a product image; closes on Esc, the close button or a click outside the image. */
function ImageLightbox({ url, alt, onClose }: { url: string; alt: string; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', key)
    close.current?.focus()
    return () => document.removeEventListener('keydown', key)
  }, [onClose])
  return createPortal(
    <div className="ci-lightbox" role="dialog" aria-modal="true" aria-label={alt} onClick={onClose}>
      <figure className="ci-lightbox-frame" onClick={(e) => e.stopPropagation()}>
        <img src={url} alt={alt} />
        <figcaption>{alt}</figcaption>
      </figure>
      <button ref={close} type="button" className="ci-lightbox-close" onClick={onClose} aria-label="Close image"><X size={18} /></button>
    </div>,
    document.body,
  )
}

/** Product packshot from the Chopard CDN (PRODUCT_SKU.PRODUCT_IMAGE_URL); a framed placeholder when there is none.
 *  Clicking it enlarges the image in place. */
function ProductImage({ url, alt, size }: { url: string | null | undefined; alt: string; size: 'sm' | 'lg' }) {
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  if (!url || failed) return <div className={`ci-product-img is-${size}`}>No image</div>
  return (
    <>
      <button type="button" className={`ci-product-img is-${size} has-img`} onClick={() => setOpen(true)} title="Enlarge image" aria-label={`Enlarge image of ${alt}`}>
        <img src={url} alt={alt} loading="lazy" onError={() => setFailed(true)} />
      </button>
      {open && <ImageLightbox url={url} alt={alt} onClose={() => setOpen(false)} />}
    </>
  )
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '–')
const stamp = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
const money = (ccy: string | null, v: number | null) => (v == null ? '–' : `${ccy ?? ''} ${v.toLocaleString('en-GB')}`.trim())

/** AI_CLASSIFY labels arrive as a JSON array or its string form. */
const labelList = (v: string | string[] | null): string[] => {
  if (!v) return []
  if (Array.isArray(v)) return v
  try {
    return JSON.parse(v) as string[]
  } catch {
    return []
  }
}

export function TopicPill({ topic }: { topic: Topic }) {
  return <span className={`ci-topic is-${topic}`}>{TOPIC_LABEL[topic]}</span>
}

/** All subcategory tags on a case: the one the agent answers first, then the case's other tags. */
export function TopicTags({ topic, labels }: { topic: Topic; labels: string | string[] | null }) {
  const others = labelList(labels).filter((l) => l !== topic) as Topic[]
  return (
    <span className="ci-tags">
      <TopicPill topic={topic} />
      {others.map((l) => (
        <span key={l} className={`ci-topic is-${l}`} title="Also asked in this case">{TOPIC_LABEL[l] ?? l}</span>
      ))}
    </span>
  )
}

type FilterOption = { value: string; label: string; n: number }

/** Themed single-select: ink trigger, popover list with counts, search when the list is long. */
function FilterSelect({ label, value, options, onChange }: { label: string; value: string | undefined; options: FilterOption[]; onChange: (v: string | undefined) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const searchable = options.length > 8
  const current = options.find((o) => o.value === value)
  const shown: (FilterOption | null)[] = [
    null,
    ...options.filter((o) => !q || o.label.toLowerCase().includes(q.trim().toLowerCase())),
  ]

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => root.current && !root.current.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  useEffect(() => {
    if (open) setHi(Math.max(0, shown.findIndex((o) => (o?.value ?? undefined) === value)))
    else setQ('')
  }, [open]) // highlight the current choice on open
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${hi}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [hi])

  const pick = (o: FilterOption | null) => {
    onChange(o?.value)
    setOpen(false)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (!open && ['ArrowDown', 'Enter', ' '].includes(e.key) && (e.target as HTMLElement).tagName === 'BUTTON') {
      e.preventDefault()
      setOpen(true)
    } else if (open && e.key === 'Escape') setOpen(false)
    else if (open && e.key === 'ArrowDown') (e.preventDefault(), setHi((h) => Math.min(shown.length - 1, h + 1)))
    else if (open && e.key === 'ArrowUp') (e.preventDefault(), setHi((h) => Math.max(0, h - 1)))
    else if (open && e.key === 'Enter') (e.preventDefault(), pick(shown[hi] ?? null))
  }

  return (
    <div className={`ci-filter${value ? ' is-set' : ''}${open ? ' is-open' : ''}`} ref={root} onKeyDown={onKey}>
      <span className="ci-filter-label">{label}</span>
      <div className="ci-select">
        <button type="button" className="ci-select-trigger" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="ci-select-value">{current ? current.label : 'All'}</span>
          {current && <span className="ci-select-n">{current.n.toLocaleString('en-GB')}</span>}
          <ChevronDown size={13} className="ci-select-chev" />
        </button>
        {value && (
          <button type="button" className="ci-select-clear" aria-label={`Clear ${label}`} onClick={() => onChange(undefined)}>
            <X size={11} />
          </button>
        )}
        {open && (
          <div className="ci-select-pop">
            {searchable && (
              <div className="ci-select-search">
                <Search size={12} />
                <input autoFocus value={q} onChange={(e) => (setQ(e.target.value), setHi(e.target.value ? 1 : 0))} placeholder={`Find a ${label.toLowerCase()}`} />
              </div>
            )}
            <ul className="ci-select-list" role="listbox" aria-label={label} ref={list}>
              {shown.map((o, i) => {
                const on = (o?.value ?? undefined) === value
                return (
                  <li key={o?.value ?? '__all'} data-i={i} role="option" aria-selected={on}
                    className={`${on ? 'is-on' : ''}${i === hi ? ' is-hi' : ''}${o ? '' : ' is-all'}`}
                    onMouseEnter={() => setHi(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)}>
                    <span className="ci-select-check">{on && <Check size={12} strokeWidth={2.2} />}</span>
                    <span className="ci-select-opt">{o ? o.label : 'All'}</span>
                    <span className="ci-select-n">{o?.n.toLocaleString('en-GB')}</span>
                  </li>
                )
              })}
              {shown.length === 1 && q && <li className="ci-select-none">No match for “{q}”</li>}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}

function CaseList({ queue, selected, onSelect, lang, filters, setFilter, loading }: {
  queue: Queue
  selected: string | null
  onSelect: (n: string) => void
  lang: ViewLang
  filters: QueueFilters
  setFilter: (k: FacetKey, v: string | undefined) => void
  loading: boolean
}) {
  // Only in-scope topics are queued (IN_SCOPE); the other topics are shown crossed out.
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Record<Pool, boolean>>({ answered: true, could_not_answer: true })
  const total = (pool: Pool) => queue.counts.filter((c) => c.pool === pool).reduce((s, c) => s + c.n, 0)
  const facet = (k: FacetKey) => (queue.facets?.[k] ?? []).filter((f) => f.value != null)
  const topicCount = (t: Topic) => facet('topic').find((f) => f.value === t)?.n ?? 0
  const anySet = Boolean(filters.lang || filters.channel || filters.country)
  const match = (c: QueueCase) =>
    (!q || [c.title, c.title_en, c.title_fr, c.case_number, c.product_ref].some((v) => v?.toLowerCase().includes(q.toLowerCase())))
  return (
    <aside className="ci-list">
      <div className="ci-list-tools">
        <label className="ci-search">
          <Search size={13} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, case or reference" />
        </label>
        <div className="ci-filter-head">
          <span title="Cases can carry several tags: a case counts under each of them">Category</span>
          {anySet && (
            <button type="button" onClick={() => (['lang', 'channel', 'country'] as FacetKey[]).forEach((k) => setFilter(k, undefined))}>Clear filters</button>
          )}
        </div>
        <div className="ci-topics" role="group" aria-label="Category">
          {TOPICS.map((t) => {
            const inScope = IN_SCOPE.includes(t)
            return (
              <button
                type="button"
                key={t}
                className={`ci-topic-filter${filters.topic === t ? ' is-on' : ''}${inScope ? '' : ' is-out'}`}
                disabled={!inScope}
                onClick={() => setFilter('topic', t)}
                title={inScope ? undefined : 'Out of scope for now: the agent only answers price requests'}
              >
                {TOPIC_LABEL[t]} <small>{topicCount(t).toLocaleString('en-GB')}</small>
              </button>
            )
          })}
        </div>
        <div className="ci-filters">
          <FilterSelect label="Language" value={filters.lang} onChange={(v) => setFilter('lang', v)}
            options={facet('lang').map((f) => ({ value: f.value!, label: langName(f.value), n: f.n }))} />
          <FilterSelect label="Channel" value={filters.channel} onChange={(v) => setFilter('channel', v)}
            options={facet('channel').map((f) => ({ value: f.value!, label: f.value!, n: f.n }))} />
          <FilterSelect label="Country" value={filters.country} onChange={(v) => setFilter('country', v)}
            options={facet('country').map((f) => ({ value: f.value!, label: countryName(lang, f.value, f.name_en ?? null, f.name_fr ?? null) ?? f.value!, n: f.n }))
              .sort((a, b) => b.n - a.n)} />
        </div>
        {loading && <div className="ci-filter-loading"><Loader2 size={12} className="ci-spin" /> Updating</div>}
      </div>
      {POOLS.map((p) => {
        const rows = queue.cases.filter((c) => c.pool === p.id && match(c))
        const n = total(p.id)
        return (
          <section className="ci-pool" key={p.id}>
            <button type="button" className="ci-pool-head" onClick={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))}>
              {open[p.id] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span className="ci-pool-name">{p.label}</span>
              <span className="ci-pool-count">{n.toLocaleString('en-GB')}</span>
            </button>
            {open[p.id] && (
              <ul>
                {rows.map((c) => (
                  <li key={c.case_number}>
                    <button type="button" className={`ci-item${selected === c.case_number ? ' is-on' : ''}`} onClick={() => onSelect(c.case_number)}>
                      <span className="ci-item-title">{inLang(lang, c.title, c.title_en, c.title_fr)}</span>
                      <span className="ci-item-meta">
                        <ChannelIcon name={c.channel} size={12} />
                        <span>{c.case_number}</span>
                        {c.country_iso && <span>· {countryName(lang, c.country_iso, c.country_name_en, c.country_name_fr)}</span>}
                        <span>· {day(c.created_ts)}</span>
                      </span>
                      <span className="ci-item-foot">
                        <TopicTags topic={c.topic} labels={c.labels} />
                        {c.last_action === 'rejected' && <span className="ci-flag">Draft rejected</span>}
                      </span>
                    </button>
                  </li>
                ))}
                {rows.length === 0 && <li className="ci-empty">Nothing here.</li>}
                {rows.length > 0 && n > rows.length && <li className="ci-more">Showing the {rows.length} newest of {n.toLocaleString('en-GB')}</li>}
              </ul>
            )}
          </section>
        )
      })}
    </aside>
  )
}

function Bubble({ m, lang }: { m: CaseDetail['thread'][number]; lang: ViewLang }) {
  const [showOriginal, setShowOriginal] = useState(false)
  const translated = lang !== 'orig' && m.author === 'customer' ? inLang(lang, null, m.body_en, m.body_fr) : null
  const same = translated != null && translated.trim() === (m.body ?? '').trim()
  const body = translated && !showOriginal ? translated : m.body
  return (
    <div className={`ci-msg is-${m.author}`}>
      <div className="ci-msg-meta">
        <span>{m.author === 'customer' ? (m.kind === 'description' ? 'Case description' : m.sender ?? 'Customer') : 'Client Care'}</span>
        {m.kind !== 'description' && <span className="ci-msg-kind">{m.kind}</span>}
        <span>{stamp(m.at)}</span>
      </div>
      {m.subject && m.kind === 'email' && <div className="ci-msg-subject">{m.subject}</div>}
      <div className="ci-msg-body">{body}</div>
      {translated && !same && (
        <div className="ci-msg-tr">
          <span>{showOriginal ? 'Original' : `Translated to ${lang === 'fr' ? 'French' : 'English'} · AI_TRANSLATE${m.body_truncated ? ' · first 4,000 characters' : ''}`}</span>
          <button type="button" onClick={() => setShowOriginal((v) => !v)}>{showOriginal ? 'Show translation' : 'Show original'}</button>
        </div>
      )}
      {lang !== 'orig' && m.author === 'customer' && !m.body_en && !m.body_fr && <div className="ci-msg-tr"><span>No stored translation</span></div>}
    </div>
  )
}

function Composer({ detail, onDone, onNext }: { detail: CaseDetail; onDone: (status: string) => void; onNext: (() => void) | null }) {
  const last = detail.actions.at(-1)
  const drafted = detail.draft.pool === 'answered' && last?.action !== 'rejected'
  const original = drafted ? detail.draft.draft_body ?? '' : ''
  // A sent reply stays on screen (green) until the reviewer moves on.
  const [sent, setSent] = useState<{ body: string; status: string } | null>(() =>
    last && (last.action === 'approved' || last.action === 'replied') ? { body: last.reply_body ?? '', status: last.new_status ?? 'Awaiting customer' } : null)
  const [text, setText] = useState(original)
  const [editing, setEditing] = useState(!drafted)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [code, setCode] = useState<RejectCode | null>(null)
  const [busy, setBusy] = useState(false)
  // Review time is part of the agent's scorecard: from opening the case to the decision.
  const opened = useRef(Date.now())
  const [error, setError] = useState<string | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (editing && ref.current) {
      ref.current.style.height = 'auto'
      ref.current.style.height = `${ref.current.scrollHeight + 2}px`
    }
  }, [editing, text])
  const send = async (action: 'approved' | 'rejected' | 'replied') => {
    setBusy(true)
    setError(null)
    try {
      const review_seconds = Math.round((Date.now() - opened.current) / 1000)
      const r = await postAction(
        detail.header.case_number,
        action,
        action === 'rejected' ? { reason: reason || undefined, reject_code: code ?? undefined, review_seconds } : { body: text, review_seconds },
      )
      if (action !== 'rejected') setSent({ body: text, status: r.new_status ?? 'Awaiting customer' })
      onDone(r.new_status ?? 'rejected')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (sent) {
    return (
      <div className="ci-draft is-sent">
        <div className="ci-draft-head">
          <Check size={14} /> Reply sent · {sent.status}
        </div>
        <div className="ci-draft-body">{sent.body}</div>
        <div className="ci-draft-actions">
          <span className="ci-draft-note is-left">Recorded in CASE_ACTION. The case has left the queue.</span>
          {onNext && (
            <button type="button" className="ci-btn is-approve" onClick={onNext}>
              Next case <ChevronRight size={14} />
            </button>
          )}
        </div>
      </div>
    )
  }
  return (
    <div className={`ci-draft${drafted ? '' : ' is-manual'}`}>
      <div className="ci-draft-head">
        {drafted ? (
          <>
            <ShieldCheck size={14} /> Agent draft · awaiting your approval
            <span className="ci-draft-tpl">{detail.grounding.template.template_name}</span>
          </>
        ) : (
          <>
            <Pencil size={14} /> Your reply
          </>
        )}
      </div>
      {!drafted && detail.draft.reason && <div className="ci-reason">The agent could not answer: {detail.draft.reason}</div>}
      {editing ? (
        <textarea ref={ref} className="ci-draft-edit" value={text} onChange={(e) => setText(e.target.value)} placeholder="Write the reply to the customer" rows={6} />
      ) : (
        <div className="ci-draft-body">{text}</div>
      )}
      {error && <div className="ci-error">{error}</div>}
      {rejecting ? (
        <div className="ci-reject">
          <div className="ci-reject-codes" role="radiogroup" aria-label="Why is the draft wrong?">
            <span>What was wrong?</span>
            {REJECT_CODES.map((c) => (
              <button key={c.code} type="button" role="radio" aria-checked={code === c.code}
                className={`ci-reject-code${code === c.code ? ' is-on' : ''}`} onClick={() => setCode(code === c.code ? null : c.code)}>
                {c.label}
              </button>
            ))}
          </div>
          <div className="ci-reject-row">
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Anything else? (optional, helps improve the agent)" autoFocus />
            <button type="button" className="ci-btn is-reject" onClick={() => send('rejected')} disabled={busy || !code}>Confirm reject</button>
            <button type="button" className="ci-btn is-ghost" onClick={() => setRejecting(false)} disabled={busy}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="ci-draft-actions">
          {drafted ? (
            <>
              <button type="button" className="ci-btn is-approve" onClick={() => send('approved')} disabled={busy || !text.trim()}>
                {busy ? <Loader2 size={14} className="ci-spin" /> : <Check size={14} />} Approve &amp; send
              </button>
              <button type="button" className="ci-btn is-reject" onClick={() => setRejecting(true)} disabled={busy}>
                <X size={14} /> Reject
              </button>
              {!editing && (
                <button type="button" className="ci-btn is-ghost" onClick={() => setEditing(true)}>
                  <Pencil size={13} /> Edit
                </button>
              )}
              {text !== original && (
                <button type="button" className="ci-btn is-ghost" onClick={() => setText(original)}>Undo edits</button>
              )}
            </>
          ) : (
            <button type="button" className="ci-btn is-approve" onClick={() => send('replied')} disabled={busy || !text.trim()}>
              {busy ? <Loader2 size={14} className="ci-spin" /> : <Check size={14} />} Send reply
            </button>
          )}
          <span className="ci-draft-note">Sending sets the case to Awaiting customer and removes it from the queue.</span>
        </div>
      )}
    </div>
  )
}

function Field({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="ci-field">
      <span>{k}</span>
      <b>{v}</b>
    </div>
  )
}

const SOURCES_OPEN_KEY = 'chopard-cc.sources-open'

/** Collapsible detail panel in the Sources drawer; which panels are open is remembered across cases. */
function Expander({ id, title, meta, children }: { id: string; title: string; meta?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(() => (JSON.parse(localStorage.getItem(SOURCES_OPEN_KEY) ?? '[]') as string[]).includes(id))
  const toggle = () => {
    const ids = new Set(JSON.parse(localStorage.getItem(SOURCES_OPEN_KEY) ?? '[]') as string[])
    if (open) ids.delete(id)
    else ids.add(id)
    localStorage.setItem(SOURCES_OPEN_KEY, JSON.stringify([...ids]))
    setOpen(!open)
  }
  return (
    <section className={`ci-src ci-exp${open ? ' is-open' : ''}`}>
      <button type="button" className="ci-exp-head" onClick={toggle} aria-expanded={open}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <h4>{title}</h4>
        {meta && <span className="ci-exp-meta">{meta}</span>}
      </button>
      {open && <div className="ci-exp-body">{children}</div>}
    </section>
  )
}

function Sources({ d, onClose, lang }: { d: CaseDetail; onClose: () => void; lang: ViewLang }) {
  const g = d.grounding
  const p = g.product
  const used = g.price
  // Price sources only matter when the agent tried to answer a price question.
  const priced = d.draft.topic === 'price'
  const market = countryName(lang, d.header.country_iso, d.header.country_name_en, d.header.country_name_fr)
  return (
    <aside className="ci-drawer" aria-label="Sources the agent used">
      <div className="ci-drawer-head">
        <span>Sources the agent used</span>
        <button type="button" className="ci-icon-btn" onClick={onClose} aria-label="Close sources"><PanelRightClose size={16} /></button>
      </div>

      <section className="ci-src">
        <h4>Product · PRODUCT_SKU</h4>
        {p ? (
          <>
            <div className="ci-product">
              <ProductImage url={p.image_url} alt={p.name} size="lg" />
              <div>
                <div className="ci-product-name">{p.name}</div>
                <code>{p.product_ref}</code>
                <div className="ci-product-sub">{[p.collection, p.category, p.material, p.colour].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
            <Field k="Lifecycle" v={p.lifecycle_name ? `${p.lifecycle_code} ${p.lifecycle_name}` : '–'} />
            <Field k="Model id" v={p.product_model_id ?? '–'} />
            <Field k="First production" v={p.first_production_date ? day(p.first_production_date) : '–'} />
            {p.case_size_mm && <Field k="Case size" v={`${p.case_size_mm} mm`} />}
            {!g.sku_found && <div className="ci-warn">Not in PRODUCT_SKU</div>}
            {p.had_duplicate_id && <div className="ci-warn">SKU id appears twice in the ERP extract</div>}
          </>
        ) : (
          <div className="ci-muted">No product identified.</div>
        )}
      </section>

      {priced && used.price_id != null && (
        <section className="ci-src is-key">
          <h4>Price used · PRICE</h4>
          <div className={`ci-price${used.is_placeholder ? ' is-bad' : ''}`}>{money(used.currency, used.price)}</div>
          <Field k="Price list" v={used.price_list} />
          <Field k="Chosen because" v={used.price_list_rule} />
          {used.is_fallback && <div className="ci-warn">CHF fallback: no retail price list in the market currency</div>}
          <Field k="Valid from" v={used.valid_from ? day(used.valid_from) : 'unknown'} />
          <Field k="PRICE_ID" v={used.price_id} />
        </section>
      )}

      {priced && g.variants.length > 0 && (
        <section className="ci-src">
          <h4>Variants of this model</h4>
          {g.model?.is_model_head && (
            <div className={g.model.n_prices && g.model.n_prices > 1 ? 'ci-warn' : 'ci-src-note'}>
              The reference is the website model {g.model.selected_sku && `@${g.model.selected_sku}`}, so the agent quotes SKU {g.model.selected_sku}.
              {g.model.n_prices && g.model.n_prices > 1
                ? ` The ${g.model.n_variants} variants range from ${money(used.currency, g.model.min_price)} to ${money(used.currency, g.model.max_price)}: check the variant (e.g. size) the customer wants.`
                : ` All ${g.model.n_variants} variants share this price.`}
            </div>
          )}
          <table className="ci-table">
            <tbody>
              {g.variants.map((v) => (
                <tr key={v.product_ref} className={v.product_ref === g.model?.selected_sku ? 'is-on' : ''}>
                  <td><code>{v.product_ref}</code></td>
                  <td>{[v.material, v.colour].filter(Boolean).join(', ')}</td>
                  <td className="num">{v.is_placeholder ? 'placeholder' : money(used.currency, v.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {!priced && (
        <section className="ci-src">
          <div className="ci-muted">No price or template was used: the agent only answers price questions so far.</div>
        </section>
      )}

      <div className="ci-src-group">Additional detail</div>

      {priced && (
        <Expander id="history" title={`Price history${used.price_list ? ` · ${used.price_list}` : ''}`} meta={g.history.length ? `${g.history.length} period${g.history.length === 1 ? "" : "s"}` : 'none'}>
          {g.history.length > 0 ? (
            <>
              <table className="ci-table">
                <tbody>
                  {g.history.map((h) => (
                    <tr key={h.price_id} className={h.is_current ? 'is-on' : ''}>
                      <td>{h.start_date ? day(h.start_date) : 'unknown'} → {h.end_date ? day(h.end_date) : 'now'}</td>
                      <td className="num">{money(used.currency, h.price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="ci-src-note">PRICE_HISTORY extract ends 27 Aug 2026.</div>
            </>
          ) : (
            <div className="ci-muted">No price history for this product and price list.</div>
          )}
        </Expander>
      )}

      {priced && g.prices.length > 0 && (
        <Expander id="prices" title="All retail prices" meta={`${g.prices.length} lists`}>
          <table className="ci-table">
            <tbody>
              {g.prices.map((r) => (
                <tr key={r.price_id} className={r.price_id === used.price_id ? 'is-on' : ''}>
                  <td>{r.price_list}</td>
                  <td className="num">{r.is_placeholder ? <span className="ci-bad">placeholder ({r.price})</span> : r.price.toLocaleString('en-GB')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Expander>
      )}

      {priced && (
        <Expander id="template" title="Template · EMAIL_TEMPLATE"
          meta={g.template.template_name ? (g.template.is_placeholder ? <span className="ci-exp-flag">placeholder</span> : g.template.template_name) : 'none'}>
          {g.template.template_name ? (
            <>
              <Field k="Template" v={g.template.template_name} />
              {g.template.is_placeholder && <div className="ci-warn">Placeholder template: replace with Chopard&rsquo;s own before replying to customers</div>}
              {g.template.template_fallback_en && <div className="ci-warn">No template in {langName(d.draft.lang)}; English used</div>}
              <pre className="ci-template">
                {(g.template.template_body ?? '').split(/(\{\{[^}]+\}\})/).map((part, i) => (part.startsWith('{{') ? <mark key={i}>{part}</mark> : part))}
              </pre>
            </>
          ) : (
            <div className="ci-muted">No template.</div>
          )}
          <div className="ci-pdf" role="img" aria-label="PDF template snippet placeholder">
            <FileText size={20} strokeWidth={1.2} />
            <span>PDF template snippet</span>
            <small>Placeholder: the response template PDFs are not loaded yet.</small>
          </div>
        </Expander>
      )}

      <Expander id="case" title="Case details" meta={[g.product_method, market].filter(Boolean).join(' · ')}>
        {g.signals && (
          <>
            <div className="ci-exp-sub">What the case tells us</div>
            <Field k="Filed as" v={`Product information · ${g.signals.pi_source ?? '–'}`} />
            <Field k="Category (AI_CLASSIFY)" v={labelList(g.signals.pi_labels).map((l) => TOPIC_LABEL[l as Topic] ?? l).join(', ') || 'none'} />
            <Field k="Web locale (Origin)" v={g.signals.site_locale ? `${g.signals.site_locale}${g.signals.locale_is_international ? ' · international site' : ''}` : '–'} />
            <Field k="Product_Reference__c" v={g.signals.product_ref_field ? `${g.signals.product_ref_field}${g.signals.product_ref_field_valid ? '' : ' · not a catalogue reference'}` : '–'} />
            <Field k="Reference in subject" v={g.signals.subject_ref ?? '–'} />
            {(g.signals.form_reference || g.signals.form_country) && <Field k="Web form" v={[g.signals.form_reference && `ref. ${g.signals.form_reference}`, g.signals.form_country].filter(Boolean).join(' · ')} />}
          </>
        )}
        <div className="ci-exp-sub">Identification</div>
        <Field k="Product found by" v={g.product_method} />
        <Field k="Market" v={market ?? '–'} />
        <Field k="Market found by" v={g.country_method} />
        <Field k="Reply language" v={langName(d.draft.lang)} />
        {d.draft.named_currency && <Field k="Currency in message" v={d.draft.named_currency} />}
      </Expander>
    </aside>
  )
}

function CaseView({ detail, sources, setSources, onDone, onNext, lang }: { detail: CaseDetail; sources: boolean; setSources: (b: boolean) => void; onDone: (s: string) => void; onNext: (() => void) | null; lang: ViewLang }) {
  const h = detail.header
  return (
    <div className={`ci-case${sources ? ' has-drawer' : ''}`}>
      <div className="ci-main">
        <header className="ci-highlights">
          <div className="ci-hl-top">
            {detail.grounding.product?.image_url && (
              <ProductImage url={detail.grounding.product.image_url} alt={detail.grounding.product.name} size="sm" />
            )}
            <div className="ci-hl-head">
              <div className="ci-hl-eyebrow">Case {h.case_number}</div>
              <h2 className="ci-hl-title">{inLang(lang, h.subject, h.subject_en, h.subject_fr) ?? detail.thread[0]?.body?.slice(0, 80) ?? 'No subject'}</h2>
            </div>
            <div className="ci-hl-actions">
              <TopicTags topic={detail.draft.topic} labels={detail.grounding.signals?.pi_labels ?? null} />
              <span className="ci-status">{h.status}</span>
              {!sources && (
                <button type="button" className="ci-btn is-ghost" onClick={() => setSources(true)}>
                  <PanelRightOpen size={14} /> Verify sources
                </button>
              )}
            </div>
          </div>
          <div className="ci-hl-fields">
            <Field k="Contact" v={h.contact_name ?? '–'} />
            <Field k="Channel" v={<><ChannelIcon name={h.channel} size={12} /> {h.channel}</>} />
            <Field k="Country" v={countryName(lang, h.country_iso, h.country_name_en, h.country_name_fr) ?? '–'} />
            <Field k="Language" v={langName(detail.draft.lang)} />
            <Field k="Owner" v={h.owner_team ?? h.owner_name ?? '–'} />
            <Field k="Created" v={day(h.created_ts)} />
          </div>
        </header>
        <div className="ci-feed">
          {detail.thread.map((m, i) => (
            <Bubble key={`${detail.header.case_number}-${i}`} m={m} lang={lang} />
          ))}
          {detail.thread.length === 0 && <div className="ci-muted">No messages on this case.</div>}
          <Composer key={detail.header.case_number} detail={detail} onDone={onDone} onNext={onNext} />
        </div>
      </div>
      {sources && <Sources d={detail} onClose={() => setSources(false)} lang={lang} />}
    </div>
  )
}

/** Skeleton bar; width as a CSS length. */
const Bone = ({ w, h = 10 }: { w: string; h?: number }) => <span className="ci-bone" style={{ width: w, height: h }} />

/** Placeholder for the case list while the first queue loads: tools, pool header and a few rows. */
function ListSkeleton() {
  return (
    <aside className="ci-list ci-skeleton" aria-hidden>
      <div className="ci-list-tools">
        <div className="ci-bone ci-bone-input" />
        <div className="ci-sk-row"><Bone w="56px" h={8} /></div>
        <div className="ci-topics">{[48, 76, 88, 52, 92, 50].map((w, i) => <Bone key={i} w={`${w}px`} h={18} />)}</div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="ci-sk-filter"><Bone w="56px" h={8} /><div className="ci-bone ci-bone-input" /></div>
        ))}
      </div>
      <div className="ci-pool-head"><Bone w="110px" h={8} /></div>
      {[72, 88, 64, 80, 70, 84].map((w, i) => (
        <div key={i} className="ci-item">
          <Bone w={`${w}%`} h={12} />
          <Bone w="58%" h={8} />
          <Bone w="44px" h={16} />
        </div>
      ))}
    </aside>
  )
}

/** Placeholder for the Sources drawer: same sections as the real one (case signals, identification, product, price). */
function DrawerSkeleton() {
  const rows = (n: number, key: string) =>
    Array.from({ length: n }, (_, i) => (
      <div key={`${key}${i}`} className="ci-sk-kv"><Bone w={`${70 + ((i * 23) % 40)}px`} h={7} /><Bone w={`${60 + ((i * 37) % 70)}px`} h={10} /></div>
    ))
  return (
    <aside className="ci-drawer ci-skeleton" aria-hidden>
      <div className="ci-drawer-head"><Bone w="170px" h={8} /><Bone w="16px" h={16} /></div>
      <section className="ci-src">
        <Bone w="130px" h={7} />
        <div className="ci-product"><div className="ci-bone ci-sk-img" /><div className="ci-sk-lines"><Bone w="70%" h={14} /><Bone w="50%" h={9} /></div></div>
        {rows(3, 'c')}
      </section>
      <section className="ci-src is-key"><Bone w="110px" h={7} /><Bone w="45%" h={26} />{rows(4, 'd')}</section>
      <div className="ci-src-group"><Bone w="90px" h={7} /></div>
      {['history', 'prices', 'template', 'case'].map((k) => (
        <section key={k} className="ci-src ci-exp"><div className="ci-sk-kv"><Bone w="120px" h={8} /><Bone w="60px" h={8} /></div></section>
      ))}
    </aside>
  )
}

/** Placeholder for a case while it loads: header fields, two messages and the draft, plus the Sources drawer
 *  when the reviewer has it open, so the layout does not jump when the case arrives. */
function CaseSkeleton({ drawer = false }: { drawer?: boolean }) {
  return (
    <div className={`ci-case ci-skeleton${drawer ? ' has-drawer' : ''}`} aria-busy aria-label="Loading case">
      <div className="ci-main">
        <header className="ci-highlights">
          <div className="ci-hl-top">
            <div style={{ flex: 1 }}><Bone w="90px" h={8} /><div style={{ height: 10 }} /><Bone w="46%" h={20} /></div>
            <div className="ci-hl-actions">{!drawer && <Bone w="110px" h={28} />}<Bone w="70px" h={22} /></div>
          </div>
          <div className="ci-hl-fields">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="ci-field"><Bone w="48px" h={7} /><Bone w="80%" h={11} /></div>
            ))}
          </div>
        </header>
        <div className="ci-feed">
          <div className="ci-msg"><Bone w="140px" h={8} /><div className="ci-sk-lines"><Bone w="96%" /><Bone w="88%" /><Bone w="62%" /></div></div>
          <div className="ci-msg is-agent"><Bone w="120px" h={8} /><div className="ci-sk-lines"><Bone w="90%" /><Bone w="54%" /></div></div>
          <div className="ci-draft">
            <div className="ci-draft-head"><Bone w="180px" h={8} /></div>
            <div className="ci-draft-body ci-sk-lines"><Bone w="40%" /><Bone w="94%" /><Bone w="86%" /><Bone w="30%" /></div>
            <div className="ci-draft-actions"><Bone w="120px" h={30} /><Bone w="80px" h={30} /><Bone w="64px" h={30} /></div>
          </div>
        </div>
      </div>
      {drawer && <DrawerSkeleton />}
    </div>
  )
}

export default function ProductInformationPage() {
  const [queue, setQueue] = useState<Queue | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<CaseDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [sources, setSources] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [lang, setLangState] = useState<ViewLang>(() => (localStorage.getItem(LANG_KEY) as ViewLang | null) ?? 'orig')
  const setLang = (l: ViewLang) => {
    localStorage.setItem(LANG_KEY, l)
    setLangState(l)
  }

  const [filters, setFilters] = useState<QueueFilters>({ topic: IN_SCOPE[0] })
  const [queueLoading, setQueueLoading] = useState(false)
  const setFilter = (k: FacetKey, v: string | undefined) => setFilters((f) => ({ ...f, [k]: v ?? (k === 'topic' ? IN_SCOPE[0] : undefined) }))

  const loadQueue = useCallback(async () => {
    setQueueLoading(true)
    try {
      const q = await fetchQueue(filters)
      setQueue(q)
      setError(null)
      return q
    } catch (e) {
      setError((e as Error).message)
      return null
    } finally {
      setQueueLoading(false)
    }
  }, [filters])

  useEffect(() => {
    // keep the open case if it still matches the filters, else open the newest one
    loadQueue().then((q) => q && setSelected((s) => (s && q.cases.some((c) => c.case_number === s) ? s : q.cases[0]?.case_number ?? null)))
  }, [loadQueue])

  useEffect(() => {
    if (!selected) return
    let live = true
    setLoading(true)
    fetchCase(selected)
      .then((d) => live && setDetail(d))
      .catch((e) => live && setError((e as Error).message))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [selected])

  const order = useMemo(() => queue?.cases.map((c) => c.case_number) ?? [], [queue])
  // After a sent reply the case stays open (shown as sent) and the queue refreshes behind it;
  // a rejected draft reloads the case, now in Agent could not answer.
  const [nextCase, setNextCase] = useState<string | null>(null)
  const done = async (status: string) => {
    const n = selected
    const i = order.indexOf(n ?? '')
    setToast(status === 'rejected' ? `Case ${n}: draft rejected, moved to Agent could not answer.` : `Case ${n}: reply sent, status ${status}. Removed from the queue.`)
    setTimeout(() => setToast(null), 4000)
    if (status === 'rejected') {
      await loadQueue()
      setDetail(null)
      setSelected(n)
      return
    }
    setNextCase(order[i + 1] ?? order[i - 1] ?? null)
    await loadQueue()
    if (n) fetchCase(n).then((d) => setDetail((cur) => (cur?.header.case_number === n ? d : cur)), () => undefined) // header shows the new status
  }
  const goNext = nextCase ? () => { setDetail(null); setSelected(nextCase); setNextCase(null) } : null

  return (
    <div className="ci-page">
      <header className="ci-page-head">
        <div>
          <div className="ui-eyebrow">Case Support</div>
          <h1 className="page-title">Product Information</h1>
        </div>
        {queue?.translations !== false && <LangSwitch lang={lang} onChange={setLang} />}
        <p className="page-subtitle">
          Open product information cases that need you: replies the agent drafted for your approval, and cases it could not answer. Open Verify sources to see the product, price and template behind a draft.
        </p>
      </header>

      {error && !queue && (
        <div className="ci-offline">
          Could not load the queue ({error}). Start the backend with <code>npm run api</code>; Case Support needs a target with the full star schema (Settings).
        </div>
      )}

      {!queue && !error && (
        <div className="ci-console">
          <ListSkeleton />
          <CaseSkeleton />
        </div>
      )}

      {queue && (
        <div className="ci-console">
          <CaseList queue={queue} selected={selected} onSelect={(n) => setSelected(n)} lang={lang} filters={filters} setFilter={setFilter} loading={queueLoading} />
          {detail && !loading ? (
            <div className="ci-fade" key={detail.header.case_number}>
              <CaseView detail={detail} sources={sources} setSources={setSources} onDone={done} onNext={goNext} lang={lang} />
            </div>
          ) : selected ? (
            <CaseSkeleton drawer={sources} />
          ) : (
            <div className="ci-loading">Queue is empty.</div>
          )}
        </div>
      )}
      {toast && <div className="ci-toast">{toast}</div>}
    </div>
  )
}
