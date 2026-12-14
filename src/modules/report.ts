import type { CoverageDecision, RunRecord } from '../contracts/planning.js'
import type { schedule } from './planning.js'
import type { RecordedFinding } from './report-types.js'

const FINDING_LABELS = [
  ['steps', 'Reprodução e massa'],
  ['expected', 'Esperado'],
  ['source', 'Fonte'],
  ['observed', 'Observado'],
  ['alternative', 'Explicação alternativa'],
  ['impact', 'Impacto'],
  ['cause', 'Possível causa'],
] as const
const OPERATION_LABELS = { verified: 'verificada', probed: 'observada', unprobed: 'pendente' }

type Schedule = ReturnType<typeof schedule>
type Flow = NonNullable<Schedule['flows']>
type Portfolio = NonNullable<Schedule['portfolio']>
type CoverageCase = Schedule['cases'][number]

interface FindingView extends Pick<
  RecordedFinding,
  'id' | 'title' | 'steps' | 'source' | 'expected' | 'observed' | 'impact' | 'run'
> {
  state: string
  guide?: unknown
  alternative: string
  cause?: unknown
}

interface ReviewView {
  id: string
  throughRun: string | null
  automatic: boolean
  next: { action: string } | null
}

interface ReportView {
  mission: string
  version: string
  executions: number
  summary: string
  findings: readonly FindingView[]
  portfolio?: Portfolio
  flows?: Flow
  coverage?: readonly CoverageCase[]
  reviews?: readonly ReviewView[]
  decisions?: readonly CoverageDecision[]
  limitations: readonly string[]
  discarded: readonly string[]
  runs: readonly RunRecord[]
  started: string
  closed: string
}

function escape(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function renderFinding(finding: FindingView): string {
  const id = escape(finding.id)
  const run = escape(finding.run)
  const guide = finding.guide
    ? '<a class="guide" href="' + id + '.html">Abrir guia de reprodução →</a>'
    : ''
  const details = FINDING_LABELS.map(([field, label]) => {
    const value = finding[field]
    return value ? '<dt>' + label + '</dt><dd>' + escape(value) + '</dd>' : ''
  }).join('')
  return `<section><small>${id} · ${escape(finding.state)}</small><h2>${escape(finding.title)}</h2>
      ${guide}<dl>${details}</dl>
  <a href="${run}/result.json">Evidências</a> · <a href="${run}/plan.json">Experimento</a></section>`
}

function renderPortfolio(portfolio: Portfolio | undefined): string {
  if (!portfolio) return ''
  const operations = portfolio.operations
    .map(
      ({ name, status }) =>
        '<li>' + escape(name) + ' · ' + escape(OPERATION_LABELS[status] ?? status) + '</li>',
    )
    .join('')
  return `<h2>Operações investigadas</h2>
  <p>${escape(portfolio.verified)} de ${escape(portfolio.total)} operações com verificações vinculadas.</p>
  <ul>${operations}</ul>`
}

function renderFlowEdge({ risk, from, event, to, effects }: Flow['edges'][number]): string {
  const heading = escape(risk) + ' · ' + escape(from) + ' → ' + escape(event) + ' → ' + escape(to)
  const observations = effects
    .map(
      ({ name, observed, unresolved }) =>
        '<li>' +
        escape(name) +
        ' · ' +
        (observed ? 'observado' : 'sem observação') +
        (unresolved ? ' · falta verificar' : '') +
        '</li>',
    )
    .join('')
  return '<details><summary>' + heading + '</summary><ul>' + observations + '</ul></details>'
}

function renderFlows(flows: Flow | undefined): string {
  if (!flows) return ''
  return `<h2>Efeitos das operações</h2>
  <p>${escape(flows.observed)} de ${escape(flows.total)} efeitos observados. Ainda há ${escape(flows.unresolved)} com verificações pendentes.</p>
  ${flows.edges.map(renderFlowEdge).join('')}`
}

function renderCoverageCase({ id, title, evidence }: CoverageCase): string {
  const checks = evidence?.length
    ? evidence
        .map(
          ({ run, step, outcome }) =>
            escape(run) +
            ' passo ' +
            escape(step) +
            (outcome === 'failed' ? ' (divergiu)' : ' (passou)'),
        )
        .join(', ')
    : 'sem asserção funcional atribuída'
  return '<li>' + escape(id) + ' · ' + escape(title) + ' — ' + checks + '</li>'
}

function renderCoverage(coverage: ReportView['coverage']): string {
  if (!coverage?.length) return ''
  return '<h2>O que foi verificado</h2><ul>' + coverage.map(renderCoverageCase).join('') + '</ul>'
}

function renderReviews(
  reviews: ReportView['reviews'],
  decisions: readonly CoverageDecision[] = [],
): string {
  if (!reviews?.length) return ''
  const entries = reviews
    .map(({ id, throughRun, automatic, next }) => {
      const heading =
        '<p>' +
        escape(id) +
        ' após ' +
        escape(throughRun) +
        (automatic ? ' (automática)' : '') +
        ' · ' +
        escape(next?.action ?? 'Sem sugestão') +
        '</p>'
      const associated = decisions
        .filter(({ review }) => review === id)
        .map(
          ({ appliedTo, subject, reason }) =>
            '<p>' + escape(appliedTo) + ' · ' + escape(subject) + ' — ' + escape(reason) + '</p>',
        )
        .join('')
      return heading + associated
    })
    .join('')
  return '<details><summary>Revisões e escolhas</summary>' + entries + '</details>'
}

function renderJournal(runs: readonly RunRecord[]): string {
  return runs
    .map(
      ({ id, statement, status }) =>
        '<p><a href="' +
        escape(id) +
        '/plan.json">' +
        escape(id) +
        '</a> ' +
        escape(statement) +
        ' · ' +
        escape(status) +
        '</p>',
    )
    .join('')
}

/** Render the Portuguese investigation summary as a self-contained HTML document. */
export function html(report: ReportView): string {
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QA Intelligence • Investigação</title>
  <style>body{color:#edf2fb;background:#09131e;font:16px/1.55 system-ui;margin:auto;padding:5%;max-width:920px;overflow-wrap:anywhere}small,a,summary{color:#64dfcb}section,details{padding:1.2em;background:#112231;margin:12px 0;border-radius:12px}h2{line-height:1.3}dt{font-weight:bold;color:#a2c9f5}dd{margin:0 0 1em;white-space:pre-wrap}summary{cursor:pointer}</style>
  <style>:root{color-scheme:dark;print-color-adjust:exact;-webkit-print-color-adjust:exact}.guide{display:inline-block;text-decoration:none;padding:10px 16px;border-radius:9px;background:#5644bd;color:white;font-weight:650}</style>
  <small>QA INTELLIGENCE / INVESTIGAÇÃO LOCAL</small><h1>${escape(report.mission)}</h1>
  <p>${escape(report.version)} · ${report.executions} execuções · ${report.findings.length} divergências para revisão</p><p style="white-space:pre-wrap">${escape(report.summary)}</p>
  ${report.findings.map(renderFinding).join('')}
  ${renderPortfolio(report.portfolio)}
  ${renderFlows(report.flows)}
  ${renderCoverage(report.coverage)}
  ${renderReviews(report.reviews, report.decisions)}
  <h2>Limites</h2><ul>${report.limitations.map((value) => '<li>' + escape(value) + '</li>').join('')}</ul>
  <details><summary>Hipóteses descartadas</summary>${report.discarded.map((value) => '<p>' + escape(value) + '</p>').join('')}</details>
  <details><summary>Diário de execução</summary>${renderJournal(report.runs)}</details>
  <small>${escape(report.started)} — ${escape(report.closed)}</small></html>`
}
