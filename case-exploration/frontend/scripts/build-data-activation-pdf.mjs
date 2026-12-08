// Build the customer-facing "Data Activation" review PDF from the same model as the app tab.
//   npm run pdf:data-activation
// No synthetic figures: every number is a placeholder for Chopard to complete.
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { AVAILABILITY, GRAINS, HORIZONS, KPIS, MEASURES, PERSONAS, PROPOSALS, SIGNALS, THEMES } from '../src/pages/data-activation/model.ts'

/** Same structure as the app's <Formula>: operands bold mono, operators muted, source tag. */
const formula = (f) => `<span class="formula">${f.expr.map((x, i) => (i % 2 ? `<i>${esc(x)}</i>` : `<b>${esc(x)}</b>`)).join('')}${f.source ? `<small>${esc(f.source)}</small>` : ''}</span>`

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const out = resolve(root, '../../account-context/Chopard - Data Activation (draft for review).pdf')
const font = (w) => pathToFileURL(resolve(root, `node_modules/@fontsource/bodoni-moda/files/bodoni-moda-latin-${w}-normal.woff2`)).href
const logo = readFileSync(resolve(root, 'src/assets/chopard-logo.svg'), 'utf8').replace('currentColor', '#010307')
const sfLogo = readFileSync(resolve(root, 'src/assets/snowflake-logo.svg'), 'utf8').replace(/<\?xml[^>]*>/, '')
const lockup = (cls = '') => `<div class="lockup ${cls}"><span class="lockup-sf">${sfLogo}</span><span class="lockup-x">×</span><span class="lockup-ch">${logo}</span></div>`
const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const clean = (s) => esc(s.replace(/\s*\([^)]*\d+%[^)]*\)/g, '')) // drop measured percentages; numbers are Chopard's to supply
const grain = (id) => GRAINS.find((g) => g.id === id)?.label ?? id
const SHORT = { ttr: 'Time-to-resolution', csat: 'Satisfaction' }
const nameOf = (id) => SHORT[id] ?? [...KPIS, ...MEASURES].find((x) => x.id === id)?.name ?? id
const blank = (w = 'wide') => `<span class="blank ${w}"></span>`
const field = (label, w) => `<div class="field"><span class="field-label">${label}</span>${blank(w)}</div>`
const box = (label, lines = 2) => `<div class="box"><span class="field-label">${label}</span>${'<span class="line"></span>'.repeat(lines)}</div>`
const check = (label) => `<div class="check"><span class="tick"></span>${label}</div>`
const av = (a) => `<span class="av av-${a}">${AVAILABILITY[a].label}</span>`

const FLOW = [
  ['Customer asks', 'Boutique visit, email, web form, WeChat, WhatsApp, other'],
  ['Case logged & triaged', 'Intent, product, language, market, owner'],
  ['Research', 'Price, stock, specifications, policy, other teams'],
  ['Reply', 'Template, language, accuracy, personalisation'],
  ['Resolved & satisfied', 'Time-to-resolution · customer satisfaction'],
]
const TTR_QUESTIONS = [
  'The 48h SLA is measured to <b>resolution</b> (case closed), not to first response',
  'The clock runs in <b>calendar hours</b> (not business hours)',
  'Time waiting for the customer (Pending Customer) <b>counts</b> towards the SLA',
  'Spam / Closed-Irrelevant cases are <b>excluded</b>',
  'Reopened cases are measured to their <b>final</b> closure',
  'Boutique cases resolved in person are <b>included</b>',
]
const CSAT_QUESTIONS = [
  'Satisfaction is <b>not tracked</b> today, apart from the optional NPS survey',
  'NPS responses are stored in Salesforce (or another system we can access)',
  'NPS responses can be linked to the case they relate to',
  'The NPS survey is offered on every channel (including boutique and messaging)',
]
const CASE_TYPES = ['Price lookup', 'Availability', 'Product specifications (size, weight, carat…)', 'Additional photos / customisation', 'After-sales (repair, warranty, authenticity)', 'Orders and returns', 'Other']
const ASKS = [
  ['Business surface', 'Confirm the objective, the MVP persona facts and the future-scope personas; complete the placeholders.'],
  ['KPI definition', 'Confirm how time-to-resolution is measured (questions in section 2.1).'],
  ['Baseline', 'Agree the period and access to case data for the baseline (median, P90, share within 48h and 24h).'],
  ['NPS', 'Where are the optional NPS responses stored, what is the response rate, and can they be linked to cases?'],
  ['Guardrail', 'What change in satisfaction would be unacceptable while resolution gets faster?'],
  ['MVP data', 'Source and owner of the price list (by market and currency) and the product master used to answer product questions.'],
  ['MVP scope', 'Confirm the ~12% share of cases the Product Price Lookup agent targets, and how product information breaks down by sub-type.'],
  ['Case value assessment', 'Agree who estimates handling time per case type, and the effort scale for the assessment (section 3.3).'],
  ['Conversation data', 'Access to EmailMessage, messaging, CaseComment and CaseHistory, with the Case Id in the CASE export.'],
]

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: 'Bodoni Moda'; src: url('${font(400)}') format('woff2'); font-weight: 400; }
@font-face { font-family: 'Bodoni Moda'; src: url('${font(500)}') format('woff2'); font-weight: 500; }
@page { size: A4; margin: 22mm 18mm 20mm; }
:root { --ink:#010307; --text:#36383c; --muted:#6c6d70; --subtle:#a2a3a4; --line:#d7d8d9; --surface:#f2f2f3; --gold:#e3b339; --gold-ink:#8a6a14; }
* { box-sizing: border-box; }
body { margin: 0; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; font-size: 9.6pt; line-height: 1.5; color: var(--text); }
h1, h2, h3, .serif { font-family: 'Bodoni Moda', Didot, Georgia, serif; font-weight: 400; color: var(--ink); }
h2 { font-size: 20pt; margin: 0 0 4mm; page-break-after: avoid; }
h3 { font-size: 13pt; margin: 6mm 0 2mm; page-break-after: avoid; }
p { margin: 0 0 3mm; }
.eyebrow { font-size: 7.5pt; letter-spacing: .22em; text-transform: uppercase; color: var(--muted); margin-bottom: 2mm; }
.section { page-break-before: always; }
.lead { font-size: 10.5pt; color: var(--text); max-width: 160mm; }
.muted { color: var(--muted); }

/* cover */
.cover { height: 250mm; display: flex; flex-direction: column; justify-content: space-between; }
.cover-logo svg { width: 55mm; height: auto; }
.cover h1 { font-size: 34pt; line-height: 1.1; margin: 0 0 6mm; }
.cover .sub { font-size: 12pt; color: var(--text); max-width: 140mm; }
.cover-meta { display: grid; grid-template-columns: 35mm 1fr; gap: 2mm 6mm; font-size: 9pt; border-top: 1px solid var(--ink); padding-top: 5mm; }
.cover-meta span:nth-child(odd) { color: var(--muted); text-transform: uppercase; letter-spacing: .12em; font-size: 7.5pt; padding-top: 1mm; }
.stamp { display: inline-block; padding: 1.5mm 3mm; border: 1px solid var(--gold); color: var(--gold-ink); font-size: 8pt; letter-spacing: .14em; text-transform: uppercase; margin-bottom: 8mm; }

/* placeholders */
.blank { display: inline-block; height: 5mm; border-bottom: 1px solid var(--ink); background: #fbf7ea; vertical-align: bottom; }
.blank.wide { width: 70mm; } .blank.mid { width: 35mm; } .blank.short { width: 18mm; }
.field { display: flex; justify-content: space-between; align-items: flex-end; gap: 4mm; padding: 1.6mm 0; border-bottom: 1px dotted var(--line); }
.field-label { font-size: 8.5pt; color: var(--muted); }
.box { margin: 2mm 0; padding: 2mm 3mm; border: 1px solid var(--line); background: #fdfbf4; }
.box .line { display: block; height: 6mm; border-bottom: 1px dotted var(--subtle); }
.check { display: flex; gap: 3mm; align-items: flex-start; padding: 1.4mm 0; }
.tick { flex-shrink: 0; width: 3.6mm; height: 3.6mm; margin-top: .6mm; border: 1px solid var(--ink); }
.yn { display: flex; gap: 4mm; margin-left: auto; font-size: 8pt; color: var(--muted); white-space: nowrap; }
.legend { display: flex; gap: 6mm; align-items: center; margin: 3mm 0 5mm; font-size: 8.5pt; color: var(--muted); }
.legend .blank { width: 14mm; }

/* blocks */
.mission { padding: 5mm 6mm; border-left: 2px solid var(--gold); background: #fdfaf2; font-family: 'Bodoni Moda', Georgia, serif; font-size: 14pt; line-height: 1.4; color: var(--ink); margin-bottom: 3mm; }
.mission em { font-style: normal; color: var(--gold-ink); }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; }
.card { border: 1px solid var(--line); padding: 4mm 5mm; page-break-inside: avoid; }
.card .group { font-size: 7pt; letter-spacing: .18em; text-transform: uppercase; color: var(--muted); }
.card .title { font-family: 'Bodoni Moda', Georgia, serif; font-size: 13pt; color: var(--ink); margin: 1mm 0 2mm; }
.flow { display: grid; grid-template-columns: repeat(5, 1fr); border: 1px solid var(--line); margin-bottom: 4mm; }
.flow div { padding: 3mm; border-right: 1px solid var(--line); font-size: 8.5pt; }
.flow div:last-child { border-right: 0; background: #fdfaf2; }
.flow b { display: block; font-weight: 500; color: var(--ink); margin-bottom: 1mm; font-size: 9pt; }
.formula { display: inline-block; margin-bottom: 1.5mm; padding: 0 2mm; border: .3mm solid #d7d8d9; border-radius: .5mm; background: #f2f2f3; line-height: 1.5; }
.formula b { font-family: Menlo, Consolas, monospace; font-size: .88em; font-weight: 600; color: var(--ink); }
.formula i { margin: 0 1.2mm; font-size: .82em; color: var(--muted); }
.formula small { margin-left: 1.5mm; padding-left: 1.5mm; border-left: .3mm solid #bcbdbf; font-size: .7em; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
.kpi { border: 1px solid var(--ink); padding: 5mm 6mm; margin-bottom: 5mm; page-break-inside: avoid; }
.kpi.guard { border-color: var(--gold); }
.kpi .role { font-size: 7.5pt; letter-spacing: .18em; text-transform: uppercase; color: var(--muted); }
.kpi.guard .role { color: var(--gold-ink); }
.kpi .name { font-family: 'Bodoni Moda', Georgia, serif; font-size: 17pt; color: var(--ink); margin: 1mm 0 2mm; }
.note { margin: 3mm 0; padding: 3mm 4mm; border: 1px solid var(--gold); background: #fdfaf2; font-size: 9pt; page-break-inside: avoid; }
.note b { color: var(--gold-ink); font-weight: 500; }

/* tables */
table { width: 100%; border-collapse: collapse; font-size: 8.3pt; margin: 2mm 0 4mm; }
thead { display: table-header-group; }
th { text-align: left; font-weight: 400; font-size: 7pt; letter-spacing: .1em; text-transform: uppercase; color: var(--ink); border-bottom: 1px solid var(--ink); padding: 1.6mm 1.6mm; }
td { padding: 1.8mm 1.6mm; border-bottom: 1px solid var(--surface); vertical-align: top; overflow-wrap: anywhere; }
tr { page-break-inside: avoid; }
td.fill { width: 11mm; background: #fbf7ea; border-left: 1px solid #fff; }
td.fill-wide { width: 45mm; background: #fbf7ea; }
.unused-theme-row td { padding-top: 3mm; font-size: 7.5pt; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); border-bottom: 1px solid var(--line); }
.av { display: inline-block; padding: .3mm 1.4mm; border: 1px solid var(--line); font-size: 6.8pt; line-height: 1.3; }
.av-case { border-color: var(--ink); color: var(--ink); } .av-derived { color: var(--text); } .av-salesforce { border-color: #b9c4d6; color: #3d4a63; }
.av-external { border-color: #d9c9a0; color: #7a6326; } .av-missing { border-color: #e3b3ae; color: #9b3b30; }
.page-start { break-before: page; margin-top: 0; }
.theme { margin-bottom: 2mm; }
.theme table { table-layout: fixed; }
.theme-name { break-after: avoid; page-break-after: avoid; }
.theme-name { margin: 3mm 0 0; font-size: 7.5pt; letter-spacing: .16em; text-transform: uppercase; color: var(--gold-ink); }
.lockup { display: flex; align-items: center; gap: 7mm; }
.lockup-sf svg { width: 46mm; height: auto; display: block; }
.lockup-ch svg { width: 44mm; height: auto; display: block; }
.lockup-x { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; font-weight: 200; font-size: 22pt; color: var(--subtle); line-height: 1; }
.scope-tag { display: inline-block; margin: 1mm 0 2.5mm; padding: .6mm 2.4mm; border: 1px solid var(--line); font-size: 7pt; letter-spacing: .16em; text-transform: uppercase; color: var(--muted); }
.scope-tag.mvp { border-color: var(--gold); color: var(--gold-ink); background: #fdfaf2; }
.card.mvp { border-color: var(--gold); margin-bottom: 4mm; }
.facts { display: grid; grid-template-columns: 1fr 1fr; gap: 0 6mm; }
.fact { display: flex; justify-content: space-between; gap: 4mm; padding: 1.6mm 0; border-bottom: 1px dotted var(--line); }
.fact b { font-weight: 500; color: var(--ink); text-align: right; }
.horizons { display: grid; grid-template-columns: repeat(3, 1fr); border: 1px solid var(--line); margin: 2mm 0 5mm; }
.horizons > div { padding: 3.5mm 4mm; border-right: 1px solid var(--line); font-size: 8.8pt; }
.horizons > div:last-child { border-right: 0; }
.keep { break-inside: avoid; page-break-inside: avoid; }
.horizons .short { background: #fdfaf2; box-shadow: inset 0 2px 0 var(--gold); }
.horizons .lbl { font-size: 7pt; letter-spacing: .16em; text-transform: uppercase; color: var(--muted); }
.horizons .short .lbl { color: var(--gold-ink); }
.horizons .ttl { font-family: 'Bodoni Moda', Georgia, serif; font-size: 12pt; color: var(--ink); margin: 1mm 0; }
.prop { display: grid; grid-template-columns: 9mm 1fr; gap: 3mm; padding: 3mm 0; border-bottom: 1px solid var(--surface); page-break-inside: avoid; }
.prop .n { font-family: 'Bodoni Moda', Georgia, serif; font-size: 18pt; line-height: 1; color: var(--subtle); }
.prop.mvp .n { color: var(--gold); }
.prop .t { color: var(--ink); font-weight: 500; }
.prop .t span { font-weight: 400; color: var(--muted); font-size: 8pt; margin-left: 2mm; }
.formula { margin: 2mm 0 3mm; padding: 3mm 4mm; background: var(--surface); font-size: 9.5pt; color: var(--ink); text-align: center; }
.toc div { display: flex; justify-content: space-between; padding: 2mm 0; border-bottom: 1px dotted var(--line); font-size: 10pt; }
</style></head><body>

<div class="cover">
  ${lockup('cover-lockup')}
  <div>
    <div class="stamp">Draft for review</div>
    <div class="eyebrow">Customer Care · Data Activation</div>
    <h1>Business surface &amp; KPIs</h1>
    <p class="sub">What we are solving for, who it is for, and how success is measured. Please review, correct and complete the highlighted placeholders.</p>
  </div>
  <div class="cover-meta">
    <span>Prepared for</span><span>Chopard Customer Care</span>
    <span>Prepared by</span><span>Snowflake</span>
    <span>Version</span><span>Draft 0.1 · ${today}</span>
    <span>Reviewed by</span><span>${blank('wide')}</span>
    <span>Review date</span><span>${blank('mid')}</span>
  </div>
</div>

<div class="section">
  <div class="eyebrow">About this document</div>
  <h2>How to review</h2>
  <p class="lead">This draft captures our current understanding of the customer care objective, the people involved and the two KPIs we propose to measure. It is a starting point for discussion, not a finished specification. Where we do not know something, we have left a placeholder rather than an assumption.</p>
  <div class="legend"><span class="blank"></span> Please complete <span class="tick"></span> Please confirm or correct <span class="av av-missing">Not captured</span> Our current view of data availability</div>
  <h3>Contents</h3>
  <div class="toc">
    <div><span>1. Business surface: objective, personas and process</span><span class="muted">confirm &amp; complete</span></div>
    <div><span>2. KPIs: time-to-resolution and customer satisfaction</span><span class="muted">confirm &amp; complete</span></div>
    <div><span>3. Snowflake proposal: MVP first</span><span class="muted">discuss</span></div>
    <div><span>4. Questions and information requested</span><span class="muted">answer</span></div>
    <div><span>Appendix A. Grain hierarchy: long-term path, ideas for exploration</span><span class="muted">optional · prioritise</span></div>
  </div>
  <div class="note"><b>Scope.</b> The priority is a small MVP: a Product Price Lookup agent for the Geneva Client Care team. Sections 1 to 4 are what we ask you to review now. Appendix A is a long-term idea list for understanding why the KPIs move; it is not a roadmap or a commitment.</div>
</div>

<div class="section">
  <div class="eyebrow">1 · Business surface</div>
  <h2>Objective, personas and process</h2>
  <h3>1.1 Objective</h3>
  <div class="mission">Improve the customer experience by empowering the customer care team to resolve cases faster, <em>without any reduction in case satisfaction</em>.</div>
  ${check('This statement is right as written')}
  ${box('Suggested changes', 2)}

  <h3>1.2 Personas</h3>
  <div class="scope-tag mvp">Priority persona · MVP</div>
  ${PERSONAS.filter((p) => p.scope === 'mvp').map((p) => `<div class="card mvp"><div class="group">${p.group}</div><div class="title">${p.title}</div><p>${esc(p.text)}</p>
    <div class="facts">${p.facts.map((f) => `<div class="fact"><span class="field-label">${f.label}</span>${f.value ? `<b>${esc(f.value)}</b>` : blank('mid')}</div>`).join('')}</div>
    ${check('These figures are correct')}</div>`).join('')}
  <div class="keep page-start"><div class="scope-tag">In scope for future customer care advancements</div>
  <div class="grid2">
    ${PERSONAS.filter((p) => p.scope === 'future').map((p) => `<div class="card"><div class="group">${p.group}</div><div class="title">${p.title}</div><p>${esc(p.text)}</p>${p.facts.map((f) => field(f.label, 'mid')).join('')}</div>`).join('')}
  </div></div>
  ${box('Missing personas or corrections', 1)}

  <div class="keep"><h3>1.3 Process</h3>
  <div class="flow">${FLOW.map(([a, b]) => `<div><b>${a}</b>${b}</div>`).join('')}</div>
  <table><thead><tr><th>Step</th><th>Who does it today</th><th>Systems used</th><th>Typical time</th><th>Main pain point</th></tr></thead>
  <tbody>${FLOW.map(([a]) => `<tr><td>${a}</td><td class="fill-wide"></td><td class="fill-wide"></td><td class="fill"></td><td class="fill-wide"></td></tr>`).join('')}</tbody></table></div>
</div>

<div class="section">
  <div class="eyebrow">2 · KPIs</div>
  <h2>How success is measured</h2>
  <p class="lead">Time-to-resolution is the objective; customer satisfaction is the guardrail. A faster answer that is wrong or impersonal does not count as an improvement.</p>
  ${KPIS.map((k) => `
  <div class="kpi ${k.id === 'csat' ? 'guard' : ''}">
    <div class="role">${k.id === 'ttr' ? '2.1 · Objective · minimise' : '2.2 · Guardrail · no reduction'}</div>
    <div class="name">${k.name}</div>
    <p>${k.formula ? `${formula(k.formula)}<br>${esc(k.scope ?? '')}` : esc(k.definition)}</p>
    <table><thead><tr><th>Measure</th><th>Current value</th><th>Target</th><th>Source / owner</th></tr></thead>
    <tbody>${k.measures.map((m) => `<tr><td>${m}</td><td class="fill-wide"></td><td class="fill-wide"></td><td class="fill-wide"></td></tr>`).join('')}</tbody></table>
    ${k.id === 'ttr'
      ? `<p class="muted">Proposed target: ${esc(k.target)}. Please confirm the definition:</p>${TTR_QUESTIONS.map((q) => `<div class="check"><span class="tick"></span><span>${q}</span><span class="yn">Yes ☐ &nbsp; No ☐</span></div>`).join('')}${field('Measurement period for the baseline', 'mid')}`
      : `<p class="muted">Because NPS is optional, it covers only part of the cases; the engineered score (section 3) would cover all of them. Please confirm:</p>${CSAT_QUESTIONS.map((q) => `<div class="check"><span class="tick"></span><span>${q}</span><span class="yn">Yes ☐ &nbsp; No ☐</span></div>`).join('')}${field('NPS tool / where results are stored', 'mid')}${field('NPS response rate (share of interactions)', 'short')}${field('Current NPS', 'short')}${field('Acceptable change before we stop (guardrail threshold)', 'short')}`}
  </div>`).join('')}
  <h3>2.3 How the KPIs work together</h3>
  <p>We will track both KPIs together. Any change in the process is judged on time-to-resolution, but only accepted if satisfaction (the engineered CSAT score, checked against NPS) stays at or above its baseline. Both baselines are set before the MVP changes how cases are handled.</p>
</div>

<div class="section">
  <div class="eyebrow">3 · Snowflake proposal</div>
  <h2>Start small: product lookup first</h2>
  <p class="lead">The priority is a focused MVP that gives Sandrine back time on the most frequent, most standard questions. Two pieces of groundwork run alongside it, and an assessment decides what to accelerate next.</p>
  <div class="horizons">${HORIZONS.map((h) => `<div class="${h.id}"><div class="lbl">${h.label}</div><div class="ttl">${h.title}</div>${esc(h.text)}</div>`).join('')}</div>
  <h3>3.1 What we propose</h3>
  ${PROPOSALS.map((p, i) => `<div class="prop ${p.id === 'mvp' ? 'mvp' : ''}"><div class="n">${i + 1}</div><div><div class="t">${p.title}<span>${p.when}</span></div>${esc(p.text)}</div></div>`).join('')}
  <h3>3.2 MVP: Product Price Lookup agent</h3>
  <table><thead><tr><th style="width:38mm">Aspect</th><th>Proposal</th><th style="width:48mm">Please confirm / complete</th></tr></thead><tbody>
    <tr><td>Who</td><td>Geneva Client Care (Sandrine), reviewing every draft before it is sent.</td><td class="fill-wide"></td></tr>
    <tr><td>Which cases</td><td>Price lookup and product information questions, roughly 12% of all cases.</td><td class="fill-wide"></td></tr>
    <tr><td>What it does</td><td>Identifies the product (reference or description), retrieves the current price for the customer’s market and core product facts, and drafts the reply in Sandrine’s template and the customer’s language.</td><td class="fill-wide"></td></tr>
    <tr><td>Trusted data</td><td>Price list by market and currency; product master (references, specifications).</td><td class="fill-wide"></td></tr>
    <tr><td>Where it is used</td><td>To agree: alongside Salesforce, or writing the draft back into the case.</td><td class="fill-wide"></td></tr>
    <tr><td>Success measures</td><td>Time-to-resolution for these cases vs baseline; handling time per case; share of drafts sent with light or no edits; engineered CSAT unchanged or better.</td><td class="fill-wide"></td></tr>
  </tbody></table>
  <h3>3.3 Case value assessment (in parallel)</h3>
  <p>To decide what to accelerate after product lookup, we rank case types by the time that accelerating them would save across a year, against the effort to build it.</p>
  <div class="formula">Cumulative time saved ≈ cases per year × handling time per case × expected reduction&nbsp;&nbsp;·&nbsp;&nbsp;compared with effort to solve</div>
  <table><thead><tr><th>Case type</th><th>Cases / year</th><th>Handling time / case</th><th>Expected reduction</th><th>Effort (H/M/L)</th><th>Rank</th></tr></thead>
  <tbody>${CASE_TYPES.map((c) => `<tr><td>${c}</td><td class="fill"></td><td class="fill"></td><td class="fill"></td><td class="fill"></td><td class="fill"></td></tr>`).join('')}</tbody></table>
  <p class="muted">We will fill this from the case data where possible; handling time and effort need input from the team.</p>
</div>

<div class="section">
  <div class="eyebrow">4 · Questions</div>
  <h2>Questions and information requested</h2>
  <table><thead><tr><th style="width:6mm">#</th><th style="width:30mm">Topic</th><th>Question</th><th>Owner</th><th>Answer / date</th></tr></thead>
  <tbody>${ASKS.map(([t, q], i) => `<tr><td>${i + 1}</td><td>${t}</td><td>${q}</td><td class="fill"></td><td class="fill-wide"></td></tr>`).join('')}</tbody></table>
</div>

<div class="section">
  <div class="eyebrow">Appendix A · Long-term path · ideas for exploration</div>
  <h2>Grain hierarchy</h2>
  <div class="note"><b>A suggestion, not a roadmap, and not part of the MVP.</b> If we eventually want a system that explains why the KPIs change, and why satisfaction rises or falls, these are the signals and intermediate measures to start from. That understanding is what unlocks a more proactive way of serving customers. The list is deliberately broad, to generate ideas; we propose to explore it pragmatically, scoring each idea for impact and effort and starting with the few that are high-impact and use data that already exists.</div>
  <h3>A.1 How to read it</h3>
  <p><b>Signals</b> (context and drivers, such as a holiday, a launch or staff on shift) roll up into <b>intermediate measures</b> (such as daily cases per employee or response time per message), which move the <b>KPIs</b>. Each item lives at a <b>grain</b>, the level at which it is measured, and needs the matching join key.</p>
  <table><thead><tr><th>Grain</th><th>Join key</th><th>Examples</th></tr></thead>
  <tbody>${GRAINS.map((g) => `<tr><td>${g.label}</td><td class="muted">${esc(g.key)}</td><td>${esc(g.examples)}</td></tr>`).join('')}</tbody></table>
  <p class="muted">Data availability reflects our current understanding and should be corrected: ${Object.values(AVAILABILITY).map((a) => `<b>${a.label}</b>, ${esc(a.hint.charAt(0).toLowerCase() + a.hint.slice(1))}`).join('; ')}.</p>

  <h3 class="page-start">A.2 Intermediate measures</h3>
  <p class="muted">Impact and Effort: High, Medium or Low. Rank: 1 = explore first.</p>
  <table><thead><tr><th>Measure</th><th>Definition</th><th>Grain</th><th>Moves</th><th>Data</th><th>Impact</th><th>Effort</th><th>Rank</th></tr></thead>
  <tbody>${MEASURES.map((m) => `<tr><td>${esc(m.name)}</td><td class="muted">${esc(m.definition)}</td><td>${grain(m.grain)}</td><td class="muted">${m.feeds.map(nameOf).join(', ')}</td><td>${av(m.availability)}</td><td class="fill"></td><td class="fill"></td><td class="fill"></td></tr>`).join('')}</tbody></table>

  <h3 class="page-start">A.3 Signals</h3>
  <p class="muted">Grouped by theme. Impact and Effort: High, Medium or Low. Rank: 1 = explore first.</p>
  ${THEMES.map((t) => `<div class="theme"><div class="theme-name">${t}</div><table><thead><tr><th style="width:19%">Signal</th><th style="width:10%">Grain</th><th style="width:21%">Rolls into</th><th style="width:17%">Possible source</th><th style="width:14%">Data</th><th style="width:6.5%">Impact</th><th style="width:6.5%">Effort</th><th style="width:6%">Rank</th></tr></thead>
  <tbody>${SIGNALS.filter((s) => s.theme === t).map((s) => `<tr><td>${esc(s.name)}</td><td>${grain(s.grain)}</td><td class="muted">${s.feeds.map(nameOf).join(', ')}</td><td class="muted">${clean(s.source)}</td><td>${av(s.availability)}</td><td class="fill"></td><td class="fill"></td><td class="fill"></td></tr>`).join('')}</tbody></table></div>`).join('')}
  ${box('Signals we have missed', 3)}
</div>
</body></html>`

mkdirSync(dirname(out), { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage()
await page.setContent(html, { waitUntil: 'networkidle' })
await page.evaluate(() => document.fonts.ready)
await page.pdf({
  path: out, format: 'A4', printBackground: true, displayHeaderFooter: true,
  margin: { top: '22mm', bottom: '20mm', left: '18mm', right: '18mm' },
  headerTemplate: `<div style="width:100%;padding:0 18mm;font:7px Helvetica,Arial;letter-spacing:.18em;text-transform:uppercase;color:#a2a3a4;display:flex;justify-content:space-between"><span>Snowflake × Chopard · Customer Care · Data Activation</span><span>Draft for review · confidential</span></div>`,
  footerTemplate: `<div style="width:100%;padding:0 18mm;font:7.5px Helvetica,Arial;color:#a2a3a4;display:flex;justify-content:space-between"><span>${today}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
})
await browser.close()
console.log('wrote', out)
