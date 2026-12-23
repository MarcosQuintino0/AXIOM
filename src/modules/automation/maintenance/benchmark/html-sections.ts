import { esc } from '../map/html.js'
import type {
  AdaptiveView,
  Comparison,
  DistributionView,
  LaboratoryReport,
  Lane,
  PerformanceView,
  ProfileView,
  QualificationView,
  Summary,
} from './model.js'

/** Longest list shown on the page. The JSON report keeps everything. */
const SHOWN = 50

const LABELS = new Map<string, string>([
  ['diagnostic', 'Diagnóstico'],
  ['qualification', 'Qualificação'],
  ['evidence-sufficient', 'Evidência suficiente'],
  ['rejected', 'Rejeitado'],
  ['pending', 'Pendente'],
  ['met', 'Atendido'],
  ['not-met', 'Não atendido'],
  ['accepted', 'Aceito'],
  ['false-positive', 'Falso positivo'],
  ['detected', 'Detectado'],
  ['not-detected', 'Não detectado'],
  ['regressed', 'Piorou'],
  ['improved', 'Melhorou'],
  ['within-noise', 'Dentro do ruído'],
  ['insufficient', 'Amostra insuficiente'],
  ['retry', 'Mudou entre tentativas'],
  ['between-runs', 'Mudou entre execuções'],
  ['history', 'histórico'],
  ['evidence', 'Evidência'],
  ['equivalence', 'Equivalência'],
  ['controls', 'Controles'],
  ['residue', 'Resíduos'],
  ['defects', 'Defeitos'],
  ['protocol', 'Protocolo'],
  ['gain', 'Ganho'],
  ['runner-error', 'Erro do executor fora dos testes'],
  ['timed-out', 'Tempo limite excedido'],
  ['interrupted', 'Execução interrompida'],
  ['limited-by-cores', 'Limitado pelos núcleos'],
  ['limited-by-max-workers', 'Limitado pelo máximo de workers'],
  ['limited-by-memory', 'Limitado pela memória'],
  ['memory-not-measured', 'Memória não medida'],
  ['memory-below-one-worker', 'Memória abaixo do necessário para um worker'],
  ['unstable-at', 'Instabilidade observada com workers'],
  ['infrastructure-at', 'Falha de infraestrutura observada com workers'],
  ['slower-at', 'Execução mais lenta observada com workers'],
  ['no-history', 'Sem histórico de duração'],
  ['cases-without-history', 'Casos sem histórico'],
  ['confirmed', 'Confirmado'],
  ['products-insufficient', 'Produtos insuficientes'],
  ['no-pairs', 'Sem pares'],
  ['run-unpaired', 'Execução sem par'],
  ['warmup-late', 'Aquecimento depois do início das medições'],
  ['unstable-case', 'Caso instável'],
  ['capture-missing', 'Sem captura de API'],
  ['evidence-missing', 'Sem evidência'],
  ['executor-synthetic', 'Executor sintético'],
  ['workers-differ', 'Workers diferentes do perfil'],
  ['parallel-differ', 'Paralelismo diferente do perfil'],
  ['capture-native-differs', 'Captura e relatório do Playwright não concordam'],
  ['correct-run-failed', 'Entrega correta reprovada'],
  ['attempt-interrupted', 'Tentativa interrompida'],
  ['attempt-skipped', 'Tentativa ignorada'],
  ['cases-differ', 'Casos diferentes'],
  ['comparisons-missing', 'Sem comparações'],
  ['comparisons-differ', 'Comparações diferentes'],
  ['expected-differs', 'Esperado diferente'],
  ['identity-differs', 'Identidade diferente'],
  ['phases-differ', 'Fases diferentes'],
  ['delivery-role-conflict', 'Mesma entrega usada como controle e defeito'],
  ['no-control', 'Nenhum controle informado'],
  ['control-failed', 'Controle reprovado'],
  ['no-defect', 'Nenhum defeito informado'],
  ['defect-passed', 'Defeito passou sem ser visto'],
  ['failed-outside-effect', 'Falhou fora da comparação declarada'],
  ['preparation-failed', 'Falha na preparação'],
  ['cleanup-failed', 'Falha na limpeza'],
  ['residue-found', 'Sobraram recursos'],
  ['residue-unknown', 'Resíduos não conferidos'],
  ['residue-unchecked', 'Nenhum recurso conferido'],
  ['pairs-insufficient', 'Pares insuficientes'],
  ['pair-overlap', 'Execuções do par ao mesmo tempo'],
  ['order-not-alternated', 'Ordem não alternada no par'],
  ['executor-differs', 'Executores diferentes no par'],
  ['pairs-out-of-order', 'Pares fora de ordem'],
  ['quality-first', 'Aguarda os critérios de qualidade'],
  ['gain-uncertain', 'Ganho incerto'],
  ['gain-below-target', 'Ganho abaixo da meta'],
  ['capture-scope-differs', 'Escopo da captura diferente'],
  ['capture-delivery-differs', 'Entrega da captura diferente'],
  ['capture-project-differs', 'Projeto da captura diferente'],
  ['capture-run-repeated', 'Run da captura repetido'],
  ['test-revision-differs', 'Revisão de testes diferente'],
  ['planned-attempt-missing', 'Tentativa planejada sem captura'],
  ['attempts-missing', 'Tentativas ausentes'],
  ['attempt-repeated', 'Tentativa repetida'],
  ['attempt-unplanned', 'Tentativa fora do plano'],
  ['retry-unplanned', 'Retry fora do plano'],
  ['scope-differs', 'Escopo diferente'],
  ['project-differs', 'Projeto diferente'],
  ['same-delivery', 'Mesma entrega da versão avaliada'],
  ['run-repeated', 'Run repetido'],
  ['baseline-missing', 'Sem execução correta de base'],
  ['baseline-unproven', 'Base não comprova a comparação'],
  ['effect-comparison-unconfirmed', 'Comparação do efeito não confirmada'],
  ['case-not-planned', 'Caso fora do plano'],
  ['control-interrupted', 'Controle interrompido'],
  ['control-skipped', 'Controle ignorado'],
  ['workers-unknown', 'Workers não informados'],
  ['parallel-unknown', 'Paralelismo não informado'],
  ['unidentified-tests', 'Testes sem ID de caso'],
  ['no-results', 'Sem resultados'],
  ['cost', 'Custo cobrado'],
  ['job-cost-missing', 'Sem custo de job'],
  ['job-phase-missing', 'Etapa do job não informada'],
  ['billed-minutes-missing', 'Minutos cobrados não informados'],
  ['billed-minutes-increased', 'Minutos cobrados acima da referência'],
  ['cohort-without-measurements', 'Coorte sem medições'],
  ['cohort-pending', 'Coorte pendente'],
  ['cohort-rejected', 'Coorte rejeitada'],
  ['diagnostic-does-not-qualify', 'O diagnóstico não qualifica'],
])

/** Translate a known code, keeping a numeric suffix. An unknown code is shown as it is. */
export function translate(code: string): string {
  const [head = code, ...rest] = code.split(': ')
  const known = LABELS.get(head)
  return known === undefined ? code : [known, ...rest].join(': ')
}

/** Number with a decimal comma, cut to the given digits. */
export const number = (value: number, digits: number) =>
  String(Number(value.toFixed(digits))).replace('.', ',')

/** Milliseconds, or an explicit mark of a missing measurement. */
export const millis = (value: number | null) =>
  value === null ? 'sem medição' : `${number(value, 3)} ms`

const percent = (value: number | null) => (value === null ? 'sem medição' : `${number(value, 1)}%`)

/** Comma-separated escaped items, translated when they are codes, cut at the page limit. */
function enumerate(items: string[], empty: string, render: (item: string) => string = String) {
  if (!items.length) return esc(empty)
  const shown = items
    .slice(0, SHOWN)
    .map((item) => esc(render(item)))
    .join(', ')
  const rest = items.length - SHOWN
  return rest > 0 ? `${shown} (mais ${rest} no JSON)` : shown
}

/** Escaped table with a caption; the first cell of each row is its header. */
export function table(caption: string, headers: string[], rows: string[][], empty: string) {
  if (!rows.length) return `<h4>${esc(caption)}</h4><p class="muted">${esc(empty)}</p>`
  const head = headers.map((text) => `<th scope="col">${esc(text)}</th>`).join('')
  const body = rows.slice(0, SHOWN).map(([first = '', ...others]) => {
    const cells = others.map((cell) => `<td class="text">${esc(cell)}</td>`).join('')
    return `<tr><th scope="row">${esc(first)}</th>${cells}</tr>`
  })
  const rest = rows.length - SHOWN
  return (
    `<div class="scroll" role="region" tabindex="0" aria-label="${esc(caption)}">` +
    `<table><caption>${esc(caption)}</caption><thead><tr>${head}</tr></thead>` +
    `<tbody>${body.join('')}</tbody></table></div>` +
    (rest > 0 ? `<p class="muted">Mais ${rest} linhas estão no JSON.</p>` : '')
  )
}

const measured = (summary: Summary | null, format: (value: number) => string) =>
  summary === null ? 'sem medição' : `${format(summary.median)} (${summary.samples} amostras)`

function durationRow({ id, workers, fullyParallel, ...view }: ProfileView) {
  return [
    id,
    String(workers),
    fullyParallel ? 'sim' : 'não',
    String(view.runs),
    millis(view.duration?.median ?? null),
    millis(view.duration?.p95 ?? null),
    percent(view.utilizationPercent),
  ]
}

function costRow({ id, job }: ProfileView) {
  const count = (value: number) => number(value, 3)
  return [
    id,
    measured(job.setup, millis),
    measured(job.runner, millis),
    measured(job.artifacts, millis),
    measured(job.calls, count),
    measured(job.cpuMs, millis),
    measured(job.peakMemoryMb, (value) => `${count(value)} MB`),
    measured(job.tokens, count),
  ]
}

function phaseRow({ id, phases }: ProfileView) {
  const { preparation, transport, readback, cleanup } = phases
  return [id, ...[preparation, transport, readback, cleanup].map((item) => measured(item, millis))]
}

/** Times per profile, then the job cost, which is never part of the suite time. */
export function renderProfiles(profiles: ProfileView[]): string {
  return (
    '<h3>Perfis</h3>' +
    table(
      'Duração da suíte por perfil',
      ['Perfil', 'Workers', 'Paralelo total', 'Execuções', 'Mediana', 'p95', 'Utilização'],
      profiles.map(durationRow),
      'Nenhum perfil medido.',
    ) +
    table(
      'Fases da suíte (mediana)',
      ['Perfil', 'Preparação', 'Transporte', 'Releitura', 'Limpeza'],
      profiles.map(phaseRow),
      'Nenhum perfil medido.',
    ) +
    '<h3>Custo do job</h3><p class="muted">Separado do tempo da suíte. Valores são medianas.</p>' +
    table(
      'Custo do job por perfil',
      [
        'Perfil',
        'Preparo',
        'Executor',
        'Artefatos',
        'Chamadas',
        'CPU',
        'Pico de memória',
        'Tokens',
      ],
      profiles.map(costRow),
      'Nenhum perfil medido.',
    )
  )
}

function gainRow({ candidate, gain }: Comparison) {
  if (!gain) return [candidate, 'sem medição', 'sem medição', 'sem medição']
  const interval = gain.interval
    ? `${percent(gain.interval.low)} a ${percent(gain.interval.high)}`
    : 'sem intervalo'
  return [candidate, percent(gain.median), interval, String(gain.samples)]
}

function caseRows(comparisons: Comparison[]) {
  return comparisons.flatMap(({ candidate, cases }) =>
    cases
      .filter(({ state }) => state === 'regressed')
      .map((change) => [
        change.caseId,
        candidate,
        translate(change.state),
        millis(change.referenceMs),
        millis(change.candidateMs),
        millis(change.deltaMs),
        percent(change.deltaPercent),
      ]),
  )
}

/** Gain of each candidate against the reference and the cases that became slower. */
export function renderComparisons(comparisons: Comparison[]): string {
  return (
    '<h3>Ganho contra a referência</h3><p class="muted">Ganho positivo significa mais rápido.</p>' +
    table(
      'Ganho por perfil',
      ['Perfil', 'Ganho mediano', 'Intervalo da mediana', 'Pares'],
      comparisons.map(gainRow),
      'Nenhuma comparação disponível.',
    ) +
    table(
      'Casos que pioraram',
      ['Caso', 'Perfil', 'Estado', 'Referência', 'Candidato', 'Diferença', 'Diferença relativa'],
      caseRows(comparisons),
      'Nenhuma regressão de caso identificada.',
    )
  )
}

/** Slowest cases, unstable cases and technical failures, including cleanup. */
export function renderProblems(
  { bottlenecks, unstable, infrastructure }: PerformanceView,
  runs: LaboratoryReport['runs'],
): string {
  return (
    '<h3>Gargalos, instabilidade e falhas</h3>' +
    table(
      'Gargalos',
      ['Caso', 'Perfil', 'Mediana', 'Parte da execução'],
      bottlenecks.map((item) => [
        item.caseId,
        item.profile,
        millis(item.medianMs),
        percent(item.sharePercent),
      ]),
      'Nenhum gargalo identificado.',
    ) +
    table(
      'Casos instáveis',
      ['Caso', 'Tipo', 'Onde', 'Tentativas', 'Sem sucesso'],
      unstable.map((item) => [
        item.caseId,
        item.kinds.map(translate).join(', '),
        item.sources.map(translate).join(', '),
        String(item.attempts),
        String(item.unsuccessful),
      ]),
      'Nenhuma instabilidade observada.',
    ) +
    table(
      'Falhas de infraestrutura e de limpeza',
      ['Execução', 'Caso', 'Falha'],
      infrastructure.map((item) => [item.run, item.caseId ?? 'sem caso', translate(item.code)]),
      'Nenhuma falha registrada.',
    ) +
    table(
      'Execuções com pendências',
      ['Execução', 'Perfil', 'Pendências'],
      runs
        .filter(({ issues }) => issues.length)
        .map((run) => [run.id, run.profile, run.issues.map(translate).join(', ')]),
      'Nenhuma pendência de execução.',
    )
  )
}

function laneItem({ lane, estimatedMs, groups }: Lane, longest: number) {
  const width = longest > 0 ? (estimatedMs / longest) * 100 : 0
  return (
    `<li>Faixa ${lane}: ${millis(estimatedMs)} (estimativa). Unidades: ${enumerate(groups, 'nenhuma')}` +
    `<div class="track" aria-hidden="true"><span class="fill" style="width:${width.toFixed(1)}%"></span></div></li>`
  )
}

function distributionBlock(view: DistributionView) {
  const longest = view.lanes.reduce((most, { estimatedMs }) => Math.max(most, estimatedMs), 0)
  const lanes = view.lanes.slice(0, SHOWN).map((lane) => laneItem(lane, longest))
  const rest = view.lanes.length - SHOWN
  return (
    `<h4>Perfil ${esc(view.profile)}, ${view.workers} workers: estimativa de ${millis(view.estimatedMs)}</h4>` +
    `<ul class="lanes">${lanes.join('')}</ul>` +
    (rest > 0 ? `<p class="muted">Mais ${rest} faixas estão no JSON.</p>` : '') +
    `<p>Casos sem histórico: ${enumerate(view.withoutHistory, 'nenhum')}</p>`
  )
}

/** Estimated lanes of each profile and the suggested profile. */
export function renderEstimates(views: DistributionView[], adaptive: AdaptiveView): string {
  const { fullyParallel } = adaptive
  const parallel = fullyParallel === null ? 'sem sugestão' : fullyParallel ? 'sim' : 'não'
  const reasons = adaptive.reasons.map((reason) => `<li>${esc(translate(reason))}</li>`)
  return (
    '<h3>Distribuição estimada</h3><p class="muted">Estimativa feita com o histórico, não é uma medição.</p>' +
    (views.map(distributionBlock).join('') || '<p class="muted">Sem estimativa disponível.</p>') +
    '<h3>Sugestão de perfil (estimativa)</h3>' +
    `<p>Workers: ${adaptive.workers ?? 'sem sugestão'}. Paralelo total: ${parallel}. ` +
    `Teto permitido: ${adaptive.ceiling}. A suíte não é alterada.</p>` +
    `<ul>${reasons.join('')}</ul>`
  )
}

function qualificationBlock({ candidate, status, criteria, controls, defects }: QualificationView) {
  return (
    `<h4>Perfil ${esc(candidate)}: ${esc(translate(status))}</h4>` +
    table(
      `Critérios do perfil ${candidate}`,
      ['Critério', 'Estado', 'Motivos'],
      criteria.map(({ code, verdict, reasons }) => [
        translate(code),
        translate(verdict),
        reasons.map(translate).join(', '),
      ]),
      'Nenhum critério avaliado.',
    ) +
    table(
      `Controles do perfil ${candidate}`,
      ['Controle', 'Estado', 'Motivo'],
      controls.map(({ id, state, reason }) => [id, translate(state), translate(reason)]),
      'Nenhum controle informado.',
    ) +
    table(
      `Defeitos do perfil ${candidate}`,
      ['Defeito', 'Caso', 'Estado', 'Motivo'],
      defects.map((item) => [item.id, item.caseId, translate(item.state), translate(item.reason)]),
      'Nenhum defeito informado.',
    )
  )
}

/** Qualification results. A diagnostic states that nothing was qualified. */
export function renderQualification(views: QualificationView[], diagnostic: boolean): string {
  const title = '<h3>Qualificação</h3>'
  if (diagnostic)
    return `${title}<p class="notice">Este diagnóstico não qualifica nenhum perfil.</p>`
  if (!views.length) return `${title}<p class="muted">Nenhum perfil foi avaliado.</p>`
  return title + views.map(qualificationBlock).join('')
}
