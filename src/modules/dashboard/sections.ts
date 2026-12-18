import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { assessReviewContinuity, readReviewCheckpoint } from '../../context/review-continuity.js'
import { currentReview } from '../../context/review-verification.js'
import { redact } from '../../context/safety.js'
import type { IntelligenceSummary } from '../../contracts/evidence.js'
import type {
  ExperimentPlan,
  ExperimentResult,
  RunRecord,
  TeamJob,
} from '../../contracts/planning.js'
import { read } from '../../core/persistence/json.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import type { RunContext, RunState } from '../../core/types.js'
import type { cost } from '../metrics.js'
import type { schedule } from '../planning.js'
import type { RecordedFinding, ReportSnapshot } from '../report-types.js'
import { escapeHtml } from './html.js'

type PlanSchedule = ReturnType<typeof schedule>
type DashboardFinding = RecordedFinding & { guide?: unknown }

interface ReviewEntry {
  finding: string
  reportHash: string
  verdict: 'confirmed' | 'refuted' | 'inconclusive'
  reason: string
}

interface BugSnapshot {
  status: string
  history: { action: string; status: string }[]
}

const statusLabels: Partial<Record<string, string>> = {
  open: 'Pendente',
  observed: 'Sem asserção',
  checked: 'Verificado na amostra',
  blocked: 'Bloqueado',
  divergence: 'Divergência',
  repeated: 'Recorrente',
  passed: 'Passou',
  failed: 'Falhou',
  error: 'Erro técnico',
  interrupted: 'Em curso ou interrompido',
  confirmed: 'Confirmado',
  refuted: 'Refutado',
  inconclusive: 'Inconclusivo',
}
const bugStatusLabels: Partial<Record<string, string>> = {
  fixed: 'Correção verificada',
  'still-failing': 'Falha persiste',
  'retest-inconclusive': 'Reteste inconclusivo',
  retesting: 'Reteste sem conclusão',
  open: 'Chamado aberto',
}
const priorities: Partial<Record<string, string>> = { high: 'Alta', medium: 'Média', low: 'Baixa' }
const html = (value: unknown) => escapeHtml(redact(String(value ?? '')))
const formatNumber = (value: number) => value.toLocaleString('pt-BR')
const tag = (status: string) =>
  `<span class="tag ${html(status)}">${html(statusLabels[status] ?? status)}</span>`

/** Read independent reviews and verify the closed report before showing any findings. */
export function readReportPreview({ dir, state, reviewEvidence }: RunContext): {
  findings: DashboardFinding[]
  reviews: ReviewEntry[]
} {
  const reviewPath = join(dir, 'reviews.json')
  const history = assessReviewContinuity(
    existsSync(reviewPath) ? read<ReviewEntry[]>(reviewPath) : [],
    readReviewCheckpoint(dir),
  ).accepted
  const reviews = history.map((entry): ReviewEntry =>
    currentReview(reviewEvidence, state, { ...entry })
      ? entry
      : { ...entry, verdict: 'inconclusive', reason: 'Revisão sem confirmação vigente' },
  )
  if (!state.closed) return { reviews, findings: [] }
  const path = join(dir, 'report.json')
  check(digest(readFileSync(path)) === state.reportHash, 'Relatório alterado')
  const { findings } = read<ReportSnapshot & { findings: DashboardFinding[] }>(path)
  return { reviews, findings }
}

/** Render the description, execution counters, and policy limits. */
export function overviewSection(
  { state, mission }: RunContext,
  { usage, steps, tokens }: PlanSchedule['left'],
  limits: { maxRuns: number; maxSteps: number },
  { runs, findingCount, live }: { runs: readonly RunRecord[]; findingCount: number; live: boolean },
): string {
  const phase = state.closed
    ? 'Investigação encerrada'
    : live
      ? 'Em acompanhamento'
      : 'Registro da investigação'
  const elapsed = (state.closed ? Date.parse(state.closed) : Date.now()) - Date.parse(state.opened)
  const duration = `${Math.floor(elapsed / 60000)} min ${Math.floor((elapsed / 1000) % 60)} s`
  const mode = mission.mode === 'ticket' ? 'Chamado' : 'Exploração'
  const total = runs.length
  const errors = runs.filter((run) => run.status === 'error').length
  const actions = limits.maxSteps - steps
  const counter = (value: number | string, description: string) =>
    `<article><b>${html(value)}</b><div>${html(description)}</div></article>`
  const progress = (used: number, max: number) =>
    `<progress value="${used}" max="${max}"></progress>`
  return [
    `<header>QA Intelligence <span>${phase}${live ? ' · atualização a cada 8 s' : ''}</span></header>`,
    `<main><h1>${html(mission.prompt)}</h1><p>${html(mission.version)} · ${duration} · ${mode}</p>`,
    '<section class="grid">',
    counter(total, 'Experimentos'),
    counter(errors, 'Erros técnicos'),
    counter(findingCount, 'Relatos enviados à revisão'),
    counter(usage ? formatNumber(usage.total) : 'Sem medição', 'Tokens informados'),
    '</section>',
    `<section class="box"><h2>Orçamento da missão</h2><div>Planos · ${total} de ${limits.maxRuns}</div>`,
    progress(total, limits.maxRuns),
    `<div>Passos planejados · ${actions} de ${limits.maxSteps}</div>`,
    progress(actions, limits.maxSteps),
    usage
      ? `<p>${formatNumber(usage.cached)} tokens em cache · ${formatNumber(usage.uncachedAndOutput)} de entrada nova e saída</p>`
      : '',
    tokens !== null ? `<p>${formatNumber(tokens)} tokens restantes no último registro</p>` : '',
    '</section>',
  ].join('')
}

function jobItem(job: TeamJob): string {
  return [
    `<details><summary>${html(job.id)} · ${html(job.role)} · ${html(job.risk)} · ${html(job.status)}</summary>`,
    `<p>${html(job.agent)} · ${html(job.model)} · ${html(job.effort)}</p>`,
    `<p>${html(job.reason)} · ${html(job.note)} ${html(job.run)}</p></details>`,
  ].join('')
}

/** Render team assignments and efficiency metrics whenever they were recorded. */
export function teamSection(
  jobs: RunState['jobs'],
  stats: ReturnType<typeof cost>,
  activeCount: number,
): string {
  if (!jobs?.length && !stats.tokens) return ''
  return [
    `<section><h2>Equipe e eficiência</h2><p>${stats.duplicatesAvoided} repetições evitadas · ${activeCount} atribuições ativas</p>`,
    stats.tokensPerIssue != null
      ? `<p>${formatNumber(Math.round(stats.tokensPerIssue))} tokens por problema confirmado</p>`
      : '',
    stats.amount != null
      ? `<p>Custo estimado · ${html(stats.currency)} ${html(stats.amount.toFixed(5))}</p>`
      : '',
    stats.unmeasuredAgents.length
      ? `<p>Telemetria incompleta · ${stats.unmeasuredAgents.length} agentes sem medição</p>`
      : '',
    ...(jobs ?? []).map(jobItem),
    '</section>',
  ].join('')
}

function intelligenceItem(command: string, summary: IntelligenceSummary, live: boolean): string {
  return [
    `<p>${html(command)} · ${html(summary.nodes)} itens · ${html(summary.edges)} relações · ${html(summary.contradictions)} contradições · ${html(summary.gaps)} lacunas</p>`,
    summary.stale ? '<p>Revisão anterior. Gere a análise novamente.</p>' : '',
    summary.risks != null ? `<p>${html(summary.risks)} riscos estimados</p>` : '',
    summary.candidates != null
      ? `<p>${html(summary.candidates)} possíveis origens para revisar</p>`
      : '',
    !live && /^intelligence-(graph|predict|diagnose)\.json$/.test(summary.artifact ?? '')
      ? `<a href="${html(summary.artifact)}">Consultar análise</a>`
      : '',
  ].join('')
}

/** Render saved analyses, exploration, comparison and improvement summaries. */
export function decisionSection(
  { intelligence, exploration, comparisons, improvement }: RunState,
  live: boolean,
): string {
  if (!intelligence && !exploration && !comparisons && !improvement) return ''
  return [
    '<section><h2>Análises e decisões</h2>',
    ...Object.entries(intelligence ?? {}).map(([command, summary]) =>
      intelligenceItem(command, summary, live),
    ),
    exploration
      ? `<p>Exploração · ${html(exploration.attempts)} tentativas · ${html(exploration.reproduced)} divergências reproduzidas</p>`
      : '',
    !live && exploration ? '<a href="exploration.json">Ver decisões e alternativas</a>' : '',
    ...(comparisons ?? []).map(
      (comparison) =>
        `<p>${html(comparison.id)} · ${html(comparison.baseline?.version)} → ${html(comparison.candidate?.version)} · ${html(comparison.status)}</p>`,
    ),
    improvement
      ? `<p>Aprendizado · ${html(improvement.count)} registros · ${html(improvement.status)}</p>`
      : '',
    '</section>',
  ].join('')
}

/** Render impacted files and risks correlated with their changed sources. */
export function impactSection(analysis: RunState['analysis'], live: boolean): string {
  if (!analysis) return ''
  const { changes, risks, gaps } = analysis
  return [
    `<section><h2>Impacto das mudanças</h2><p>${changes.length} arquivos alterados · ${risks.length} riscos · ${gaps.length} lacunas</p>`,
    ...changes.map(
      (change) =>
        `<p>${html(change.repository)} · ${html(change.source)} (${html(change.status)})</p>`,
    ),
    ...risks.map((risk) => {
      const sources = changes
        .filter((change) => risk.changes.includes(change.id))
        .map((change) => change.source)
        .join(', ')
      return `<details><summary><span>${html(risk.title)}</span>${html(priorities[risk.priority ?? ''])}</summary><p>${html(sources)}</p></details>`
    }),
    !live ? '<a href="impact.json">Consultar mapa e indícios técnicos</a>' : '',
    '</section>',
  ].join('')
}

/** Render the current risk inventory and planning suggestions. */
export function riskSection(
  { cases, next, lanes }: PlanSchedule,
  omitted: RunState['omitted'],
): string {
  const tested = cases.filter((risk) =>
    ['checked', 'divergence', 'repeated'].includes(risk.status),
  ).length
  return [
    '<section><h2>Riscos investigados</h2>',
    cases.length
      ? `<p>${tested} de ${cases.length} riscos com verificação. Uma amostra não garante cobertura completa.</p>`
      : '<p>Nenhum risco formalizado nesta sessão.</p>',
    next
      ? `<article>Próximo risco sugerido · ${html(next.title)}<p>${html(next.action)} · ${lanes.length} frente(s) sugerida(s)</p></article>`
      : '',
    omitted?.criteria || omitted?.impact
      ? `<p>Fora do planejamento automático · ${html(omitted.criteria)} critérios e ${html(omitted.impact)} riscos de impacto. Revise o recorte manualmente.</p>`
      : '',
    ...cases.map(
      (risk) =>
        `<details><summary><span>${html(risk.id)} · ${html(risk.title)}</span>${tag(risk.status)}</summary><p>${html(risk.reason)}</p><p>${html(risk.source)} · ${html(risk.area)} · ${html(risk.runs.join(', '))}</p></details>`,
    ),
    '</section>',
  ].join('')
}

function evidenceItem(run: RunRecord, dir: string, live: boolean): string {
  const planPath = join(dir, run.id, 'plan.json')
  const plan: Partial<ExperimentPlan> =
    digest(readFileSync(planPath)) === run.planHash ? read<ExperimentPlan>(planPath) : {}
  const resultPath = join(dir, run.id, 'result.json')
  const intact =
    run.resultHash && existsSync(resultPath) && digest(readFileSync(resultPath)) === run.resultHash
  const link = `<a href="${run.id}/result.json">Observações</a> `
  const screenshot = () =>
    existsSync(join(dir, run.id, 'screenshot.png'))
      ? ` · <a href="${run.id}/screenshot.png">Captura</a>`
      : ''
  const risks = run.replayOf ? 'repetição de ' + html(run.replayOf) : html(run.risks?.join(', '))
  return [
    `<details><summary><span>${html(run.id)} · ${html(run.statement ?? 'Observação inicial')}</span>${tag(run.status)}</summary>`,
    `<p>Esperado · ${html(plan.expected)}</p><p>Regra · ${html(plan.source)}</p><p>Alternativa · ${html(plan.alternative)}</p>`,
    `<small>${run.steps} passos previstos · ${risks}</small>`,
    intact
      ? `<p>${html(read<ExperimentResult>(resultPath).error?.message ?? 'Resultado registrado')}</p>`
      : '<p>Resultado ausente ou alterado</p>',
    !live && intact ? link + screenshot() : '',
    '</details>',
  ].join('')
}

/** Read each experiment's evidence after checking its recorded hashes. */
export function evidenceSection({ state, dir }: RunContext, live: boolean): string {
  return [
    '<section><h2>Experimentos e evidências</h2>',
    ...state.runs.toReversed().map((run) => evidenceItem(run, dir, live)),
    '</section>',
  ].join('')
}

function bugProgress(bug: BugSnapshot | undefined): string {
  if (!bug) return ''
  const retest = bug.history.findLast((entry) => entry.action === 'retest')
  const state = bugStatusLabels[retest?.status === 'started' ? 'retesting' : bug.status]
  const automation = bug.history.findLast((entry) => entry.action === 'automate')
  if (!state) return ''
  const history =
    automation?.status === 'validated'
      ? ' · Aprovação anterior registrada. Confira a elegibilidade atual na suíte.'
      : ''
  return `<p>${state}${history}</p>`
}

function findingItem(
  { dir, state }: RunContext,
  finding: DashboardFinding,
  reviews: readonly ReviewEntry[],
  live: boolean,
): string {
  const current = reviews.findLast(
    (entry) => entry.finding === finding.id && entry.reportHash === state.reportHash,
  )
  const path = join(dir, 'bugs', finding.id, 'bug.json')
  const bug =
    current?.verdict === 'confirmed' && existsSync(path) ? read<BugSnapshot>(path) : undefined
  return [
    `<details><summary><span>${html(finding.id)} · ${html(finding.title)}</span>${tag(current?.verdict ?? 'Pendente')}</summary>`,
    `<p>${html(finding.observed)}</p><p>${html(current?.reason ?? finding.impact)}</p>`,
    bugProgress(bug),
    !live && finding.guide ? `<a href="${html(finding.id)}.html">Guia de reprodução</a> ` : '',
    !live && bug ? `<a href="bugs/${html(finding.id)}/bug.md">Abrir chamado local</a>` : '',
    '</details>',
  ].join('')
}

function artifactLinks(dir: string): string {
  const links = [
    ['report.html', 'Relatório da investigação'],
    ['release.md', 'Notas de versão'],
  ] as const
  return [
    '<p>',
    ...links.map(([path, label]) =>
      existsSync(join(dir, path)) ? `<a href="${path}">${label}</a> &nbsp; ` : '',
    ),
    '</p>',
  ].join('')
}

/** Render the latest review of each sealed finding and links to snapshot artifacts. */
export function reviewSection(
  context: RunContext,
  findings: readonly DashboardFinding[],
  reviews: readonly ReviewEntry[],
  live: boolean,
): string {
  return [
    '<section><h2>Revisão</h2>',
    ...findings.map((finding) => findingItem(context, finding, reviews, live)),
    live ? '' : artifactLinks(context.dir),
    '</section>',
  ].join('')
}
