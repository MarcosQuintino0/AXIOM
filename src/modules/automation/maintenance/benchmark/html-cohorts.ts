import { esc } from '../map/html.js'
import { millis, number, table, translate } from './html-sections.js'
import type { BenchmarkReport, CohortReport, LaboratoryReport, ProfileCost } from './model.js'

const minutes = (value: number | null | undefined) =>
  value === null || value === undefined ? 'sem medição' : `${number(value, 3)} min`

/** Job totals of one laboratory. A missing value is written as such, never as zero. */
export function renderCost(cost: ProfileCost[] | undefined): string {
  if (!cost) return ''
  return (
    '<h3>Jobs cobrados</h3><p class="muted">Inclui preparação, falhas, cancelamentos e repetições. ' +
    'Tempo de máquina soma os jobs. Tempo de parede é o esperado por quem aguarda.</p>' +
    table(
      'Totais de jobs por perfil',
      [
        'Perfil',
        'Jobs',
        'Falhos',
        'Cancelados',
        'Repetições',
        'Preparação',
        'Execução',
        'Finalização',
        'Tempo de máquina',
        'Tempo de parede',
        'Minutos cobrados',
      ],
      cost.map((item) => [
        item.profile,
        String(item.jobs),
        String(item.failedJobs),
        String(item.cancelledJobs),
        String(item.repeatedJobs),
        millis(item.preparationMs),
        millis(item.executionMs),
        millis(item.teardownMs),
        millis(item.machineMs),
        millis(item.wallMs),
        minutes(item.billedMinutes),
      ]),
      'Nenhum perfil declarado.',
    )
  )
}

function candidateRow(
  { laboratory, profile, status }: CohortReport['candidates'][number],
  laboratories: LaboratoryReport[],
) {
  const lab = laboratories.find(({ id }) => id === laboratory)
  const of = (name: string | undefined) => lab?.cost?.find((item) => item.profile === name)
  const candidate = of(profile)
  return [
    profile,
    laboratory,
    translate(status),
    millis(candidate?.preparationMs ?? null),
    minutes(of(lab?.reference)?.billedMinutes),
    minutes(candidate?.billedMinutes),
  ]
}

function cohortBlock(cohort: CohortReport, index: number, laboratories: LaboratoryReport[]) {
  const { product, runner, workers, status, reasons, declared, candidates } = cohort
  const why = reasons.map((reason) => esc(translate(reason))).join(', ')
  return (
    `<section aria-labelledby="cohort-${index}">` +
    `<h3 id="cohort-${index}">${esc(product)}, ${workers} workers: ${esc(translate(status))}</h3>` +
    `<p>Produto: <b>${esc(product)}</b>. Executor: <b>${esc(runner.tool)} ${esc(runner.version)}</b>, ` +
    `sistema <b>${esc(runner.os)}</b>, máquina <b>${esc(runner.machine)}</b>. ` +
    `Workers: <b>${workers}</b>. ${declared ? 'Coorte declarada.' : 'Coorte observada.'}</p>` +
    (why ? `<p class="notice">${why}</p>` : '') +
    table(
      `Perfis da coorte ${product}, ${workers} workers`,
      [
        'Perfil',
        'Laboratório',
        'Situação',
        'Preparação (perfil)',
        'Minutos cobrados (referência)',
        'Minutos cobrados (perfil)',
      ],
      candidates.map((item) => candidateRow(item, laboratories)),
      'Sem medições para esta coorte.',
    ) +
    '</section>'
  )
}

/** One section per cohort, so that no overall figure hides a failing or pending one. */
export function renderCohorts({ cohorts, laboratories }: BenchmarkReport): string {
  if (!cohorts) return ''
  return (
    '<section aria-labelledby="cohorts"><h2 id="cohorts">Coortes por produto e executor</h2>' +
    '<p class="muted">O resultado de uma coorte não vale para outra.</p>' +
    cohorts.map((cohort, index) => cohortBlock(cohort, index, laboratories)).join('') +
    '</section>'
  )
}
