/* Turns the evidence into sentences. It never says more than the executions proved. */
import { plural } from '../../format.js'
import type { Outcome } from '../../missions/model.js'
import type { ProofStep } from '../model.js'
import { protect } from '../protect.js'
import { stepFacts } from '../steps.js'
import { comparisonOf, openReviewText } from './compare.js'
import { quoteLines, readingsOf } from './limits.js'
import {
  additionalFailures,
  type GatheredCase,
  type Material,
  materialOf,
  shownExecution,
  supporting,
  vaultOf,
} from './material.js'
import type {
  AgentReading,
  CaseStanding,
  DeliveryCase,
  DeliveryDesk,
  SourceSummary,
} from './model.js'
import { sourcesOf } from './sources.js'

const listed = new Intl.ListFormat('pt-BR')
const verbs = { passed: 'Passou', failed: 'Falhou' } as const

function resultOf(item: GatheredCase): string {
  if (item.tampered) return 'Sem conclusão: a evidência foi alterada ou está incompleta'
  if (item.status === 'unknown') {
    const unbacked = item.unsupported ? 'as regras não sustentam o resultado esperado' : ''
    const reason = protect(item.view.note).replace(/\.$/, '') || unbacked
    return `Sem conclusão${reason && `: ${reason}`}`
  }
  const total = plural(item.executions.length, 'execução', 'execuções')
  return `${verbs[item.status]} em ${supporting(item).length} de ${total}`
}

const agentOf = ({ result }: GatheredCase['executions'][number]) =>
  `${result.agent}, execução ${result.round}`

/** What the evidence of a concluded case leaves out, and the reviewer that disagreed with it. */
function remarksOf(item: GatheredCase): string[] {
  if (item.status === 'unknown') return []
  const caution = shownExecution(item)?.result.evidence.caution
  return [item.view.note, caution ?? ''].filter(Boolean).map(protect)
}

/** Cautions of the executions that the report does not show, each one with its own records. */
function otherCautions(item: GatheredCase): string[] {
  const shown = shownExecution(item)
  const told = shown?.result.evidence.caution
  return supporting(item).flatMap((execution) => {
    const { caution } = execution.result.evidence
    if (execution === shown || caution === undefined || caution === told) return []
    return [`${agentOf(execution)}: ${caution}`]
  })
}

function cautionsOf(item: GatheredCase): string[] {
  const gaps = item.executions.flatMap((execution) =>
    (execution.proof?.gaps ?? ['Esta execução não tem prova gravada.']).map(
      (gap) => `${agentOf(execution)}: ${gap}`,
    ),
  )
  // A failure tells its remarks beside what it proves.
  const own = item.status === 'failed' ? [] : remarksOf(item)
  return [...own, ...new Set([...otherCautions(item), ...gaps].map(protect))]
}

function stepText(step: ProofStep): string {
  const again = step.origin === 'recovered' ? ' (feito antes da retomada e não repetido)' : ''
  return [protect(step.label) + again, ...stepFacts(step)].join('. ')
}

const nothing = { subject: '', expected: '', observed: '' }

function standingOf(item: GatheredCase, additional: boolean): CaseStanding {
  if (item.status === 'unknown') return 'inconclusive'
  if (item.status === 'passed') return 'passed'
  if (additional) return 'additional'
  return item.extra ? 'repeated' : 'failure'
}

function provesOf(standing: CaseStanding, extra: boolean, version: string): string {
  switch (standing) {
    case 'failure':
      return `Comprova que, neste cenário e na versão ${version}, o resultado foi diferente do que as regras pedem. Sozinho, não comprova o sintoma relatado no chamado.`
    case 'repeated':
      return 'O revisor repetiu um teste do plano, com dados novos, e obteve a mesma falha.'
    case 'additional':
      return `Achado adicional: comprova que, neste cenário e na versão ${version}, o resultado foi diferente do que as regras pedem. Pode ser a mesma falha de outro caso: um cenário diferente não prova um defeito distinto. Não responde ao sintoma original do chamado.`
    case 'passed':
      return `Comprova só que este cenário passou na versão ${version}.`
    case 'inconclusive':
      return extra
        ? 'Caso do revisor sem conclusão. Não é falha, achado adicional nem aprovação.'
        : 'Caso sem conclusão. Não é falha nem aprovação.'
  }
}

/** The case as the report shows it. Numbers and steps come from one execution, which is named. */
function describe(item: GatheredCase, additional: boolean, version: string): DeliveryCase {
  const standing = standingOf(item, additional)
  const { spec } = item.view
  const shown = shownExecution(item)
  const { subject, expected, observed } = item.tampered
    ? nothing
    : (shown?.result.evidence ?? nothing)
  return {
    id: spec.id,
    title: protect(spec.title),
    origin: protect(spec.origin),
    rule: protect(spec.rule),
    status: item.status,
    result: resultOf(item),
    subject: subject && shown ? `${protect(subject)} (${protect(agentOf(shown))})` : '',
    expected: protect(expected),
    observed: protect(observed),
    steps: (shown?.proof?.steps ?? []).map(stepText),
    cautions: cautionsOf(item),
    additional,
    standing,
    proves: [
      provesOf(standing, item.extra, version),
      ...(item.status === 'failed' ? remarksOf(item) : []),
    ].join(' '),
  }
}

/** Cases that failed outside of what the ticket or the retest were checking. */
function additionalIds(desk: DeliveryDesk, material: Material): string[] {
  const { kind, origin } = material.attempt
  return additionalFailures(material, kind === 'retest' ? materialOf(desk, origin) : undefined)
}

function plannedHeadline({ attempt, cases }: Material, additional: string[]): string {
  const planned = cases.filter((item) => !item.extra)
  const failed = planned.filter((item) => item.status === 'failed')
  if (failed.length > 0) {
    const ids = failed.map(({ view }) => view.spec.id)
    // A title often says what the product should do, which reads as the opposite of the failure.
    const titles = failed.map(({ view }) => `"${protect(view.spec.title)}"`)
    const goal = titles.length === 1 ? 'Objetivo do teste' : 'Objetivos dos testes'
    return `Falha confirmada em ${listed.format(ids)}. ${goal}, não a falha: ${listed.format(titles)}. O achado comprova que, no cenário testado e na versão ${attempt.version}, o resultado foi diferente do que as regras pedem. Sozinho, ele não comprova o sintoma relatado no chamado.`
  }
  if (attempt.outcome === 'passed') {
    const verb = planned.length === 1 ? 'passou' : 'passaram'
    const count = plural(planned.length, 'caso executado', 'casos executados')
    return `${count} ${verb} na versão ${attempt.version}. Nenhum deles mostrou diferença em relação às regras. Isso vale só para o que foi testado.`
  }
  return additional.length > 0
    ? 'Sem conclusão sobre o chamado: os casos do plano não comprovaram falha.'
    : 'Sem conclusão: a evidência não basta para dizer se há falha.'
}

function headlineOf(desk: DeliveryDesk, material: Material, additional: string[]): string {
  if (material.attempt.status !== 'ended') return 'A investigação não chegou ao parecer.'
  if (material.cases.some((item) => item.tampered))
    return 'Sem conclusão: parte da evidência foi alterada depois do registro ou está incompleta.'
  const comparison = comparisonOf(desk, material.attempt.id)
  if (comparison) return comparison.summary
  const main = plannedHeadline(material, additional)
  const open = openReviewText(material)
  if (additional.length === 0) return main + open
  return `${main} Achado adicional em ${listed.format(additional)}: o resultado também foi diferente do que as regras pedem. Isso não prova um defeito distinto e não responde ao sintoma original do chamado.${open}`
}

/** An approval needs every piece to agree. A failure that was confirmed stays a failure. */
function verdictOf(desk: DeliveryDesk, { attempt, cases }: Material, additional: string[]) {
  if (attempt.status !== 'ended' || cases.some((item) => item.tampered)) return 'unknown'
  // The outcome comes from the plan, so one of its cases has to sustain a failure here as well.
  if (attempt.outcome !== 'passed')
    return cases.find((item) => !item.extra && item.status === 'failed')?.status ?? 'unknown'
  const compared = attempt.kind !== 'retest' || comparisonOf(desk, attempt.id)?.comparable === true
  return compared && additional.length === 0 ? 'passed' : 'unknown'
}

const reviews = {
  none: 'Sem revisor.',
  pending: 'Revisão independente pendente.',
  confirmed: 'Conferido por um revisor, com dados novos.',
  diverged: 'A revisão terminou com divergência e não confirma o resultado.',
} as const

function coverageOf({ attempt, cases }: Material): string[] {
  const concluded = cases.filter((item) => item.status !== 'unknown')
  const recorded = cases.flatMap((item) => item.executions).filter(({ proof }) => proof)
  const total = cases.reduce((sum, item) => sum + item.executions.length, 0)
  const origins = [...new Set(concluded.map(({ view }) => protect(view.spec.origin)))]
  return [
    `${concluded.length} de ${plural(cases.length, 'caso', 'casos')} com conclusão.`,
    `${recorded.length} de ${plural(total, 'execução', 'execuções')} com prova gravada.`,
    ...(origins.length > 0 ? [`Pontos cobertos: ${listed.format(origins)}.`] : []),
    reviews[attempt.review],
  ]
}

const always =
  'Teste feito no laboratório local do Mercado Demo, com dados sintéticos. Não confirma o comportamento em produção.'

export interface Description {
  headline: string
  verdict: Outcome
  sources: SourceSummary | undefined
  cases: DeliveryCase[]
  coverage: string[]
  limits: string[]
  readings: AgentReading[]
}

/** Limits of the mission, without the failures of the reviewer, which were proved. */
function limitsOf({ attempt, cases }: Material): string[] {
  const proved = cases
    .filter((item) => item.extra && item.status === 'failed')
    .map(({ view }) => `${view.spec.id}, caso do revisor, falhou: `)
  return attempt.limits
    .filter((limit) => !proved.some((start) => limit.startsWith(start)))
    .map(protect)
}

/** Everything that the delivery says about an attempt. */
export function descriptionOf(desk: DeliveryDesk, material: Material): Description {
  const additional = additionalIds(desk, material)
  const damaged = vaultOf(desk)
    .damaged(material.attempt.id)
    .map((id) => `A prova gravada de ${id} foi alterada e não foi usada.`)
  return {
    headline: headlineOf(desk, material, additional),
    verdict: verdictOf(desk, material, additional),
    sources: sourcesOf(desk, material.attempt.id),
    cases: material.cases.map((item) =>
      describe(item, additional.includes(item.view.spec.id), material.attempt.version),
    ),
    coverage: coverageOf(material),
    limits: [...limitsOf(material), ...damaged, always],
    readings: readingsOf(material.attempt),
  }
}

function caseText(item: DeliveryCase): string[] {
  const kind = item.additional ? ' (achado adicional)' : ''
  const lines = [
    `- ${item.id}: teste "${item.title}"${item.status === 'failed' ? kind : ''}. ${item.result}.`,
  ]
  if (item.status === 'failed')
    lines.push(`  Esperado: ${item.expected}`, `  Observado: ${item.observed}`)
  if (item.status !== 'passed') lines.push(`  Conclusão: ${item.proves}`)
  return lines
}

/** The first version of the text, which a person reviews before using. */
export function draftText({ attempt }: Material, described: Description): string {
  return [
    `Validação do chamado #${attempt.ticketNumber}: ${protect(attempt.title)}`,
    `Versão ${attempt.version}, base ${attempt.base}.`,
    '',
    `Resultado: ${described.headline}`,
    '',
    'Casos:',
    ...described.cases.flatMap(caseText),
    '',
    'Cobertura:',
    ...described.coverage.map((line) => `- ${line}`),
    '',
    'O que não foi provado:',
    ...described.limits.map((line) => `- ${line}`),
    ...quoteLines(described.readings),
  ].join('\n')
}
