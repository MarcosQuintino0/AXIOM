import { attemptKey } from '../../diagnostics/identity.js'
import type { AttemptEvidence, EvidenceRun, MaintenanceContext, Requirement } from '../model.js'
import { readingsFor, unplannedAttempts } from '../proof.js'
import { compareText } from '../view.js'
import type { CaseIndex } from './inventory.js'
import type { CoverageGap } from './model.js'

const MESSAGES = {
  'no-current-run': 'Não há execução atual informada',
  'no-comparisons': 'A execução atual não registrou nenhuma comparação',
  'evidence-of-other-revision': 'A execução é de outra revisão da entrega ou dos testes',
  'revision-not-declared': 'A revisão avaliada não foi declarada em "under"',
  'foreign-attempts': 'Há tentativas de outro projeto do executor, fora do inventário',
  'attempt-not-reported': 'Tentativa planejada sem resultado',
  'attempt-skipped': 'Tentativa pulada',
  'attempt-interrupted': 'Tentativa interrompida antes do fim',
  'attempt-failed': 'Tentativa falhou e as comparações seguintes podem não ter rodado',
  'attempt-unplanned': 'Tentativa fora do plano',
  'attempt-repeated': 'Tentativa relatada mais de uma vez',
  'suite-case-outside-run': 'Caso da suíte fora da execução',
  'suite-inventory-incomplete': 'O inventário da suíte tem trechos que não puderam ser lidos',
  'requirement-comparison-not-run': 'A comparação do requisito não rodou em toda tentativa',
  'requirement-comparison-fewer': 'A comparação do requisito rodou menos vezes que o pedido',
} as const

type Code = keyof typeof MESSAGES

interface Place {
  case?: string
  requirement?: string
  count?: number
}

function gap(code: Code, place: Place = {}): CoverageGap {
  return {
    code,
    message: MESSAGES[code],
    case: place.case ?? null,
    requirement: place.requirement ?? null,
    count: place.count ?? 1,
  }
}

const STOPPED = {
  skipped: 'attempt-skipped',
  interrupted: 'attempt-interrupted',
  failed: 'attempt-failed',
  passed: null,
} as const satisfies Record<AttemptEvidence['terminal']['kind'], Code | null>

function attemptGaps(run: EvidenceRun, caseId: string, index: CaseIndex): CoverageGap[] {
  const times = new Map<string, number>()
  for (const { attempt } of index.entries) {
    const key = attemptKey(attempt)
    times.set(key, (times.get(key) ?? 0) + 1)
  }
  const planned = run.batch.expected.filter((attempt) => attempt.caseId === caseId)
  const counts: [Code, number][] = [
    ['attempt-not-reported', [...index.planned].filter((key) => !times.has(key)).length],
    ['attempt-unplanned', unplannedAttempts(caseId, planned, run).length],
    ['attempt-repeated', [...times.values()].filter((count) => count > 1).length],
  ]
  for (const code of Object.values(STOPPED))
    if (code)
      counts.push([
        code,
        index.entries.filter(({ terminal }) => STOPPED[terminal.kind] === code).length,
      ])
  return counts
    .filter(([, count]) => count > 0)
    .map(([code, count]) => gap(code, { case: caseId, count }))
}

/** A requirement is covered only when every planned attempt of its case ran its comparison. */
function requirementGaps(item: Requirement, index: CaseIndex | undefined): CoverageGap[] {
  const place = { case: item.case, requirement: item.id }
  const ran = new Map<string, number>()
  for (const entry of index?.entries ?? []) {
    const key = attemptKey(entry.attempt)
    ran.set(key, Math.min(ran.get(key) ?? Infinity, readingsFor(item, entry.readings).length))
  }
  const counts = [...(index?.planned ?? [])].map((key) => ran.get(key) ?? 0)
  if (!counts.length || counts.includes(0)) return [gap('requirement-comparison-not-run', place)]
  return counts.some((count) => count < item.times)
    ? [gap('requirement-comparison-fewer', place)]
    : []
}

function runGaps(context: MaintenanceContext, run: EvidenceRun): CoverageGap[] {
  const planned = new Set(run.batch.expected.map(({ caseId }) => caseId))
  const outside = new Set(
    context.inventory.cases.map(({ id }) => id).filter((id) => !planned.has(id)),
  )
  const gaps = [...outside].map((id) => gap('suite-case-outside-run', { case: id }))
  const problems = context.inventory.problems.length
  if (problems) gaps.push(gap('suite-inventory-incomplete', { count: problems }))
  if (run.freshness === 'other-revision') gaps.push(gap('evidence-of-other-revision'))
  if (run.freshness === 'not-declared') gaps.push(gap('revision-not-declared'))
  if (run.foreignAttempts) gaps.push(gap('foreign-attempts', { count: run.foreignAttempts }))
  if (!run.attempts.some(({ readings }) => readings.length)) gaps.push(gap('no-comparisons'))
  return gaps
}

function gapKey({ code, case: caseId, requirement }: CoverageGap) {
  return [code, caseId ?? '', requirement ?? ''] as const
}

function compareGaps(left: CoverageGap, right: CoverageGap) {
  const other = gapKey(right)
  return gapKey(left).reduce((order, part, at) => order || compareText(part, other[at] ?? ''), 0)
}

/** List everything that keeps the inventory of the current run from being complete. */
export function coverageGaps(
  context: MaintenanceContext,
  cases: Map<string, CaseIndex>,
): CoverageGap[] {
  const run = context.current
  if (!run) return [gap('no-current-run')]
  return [
    ...runGaps(context, run),
    ...[...cases].flatMap(([caseId, index]) => attemptGaps(run, caseId, index)),
    ...context.requirements.requirements.flatMap((item) =>
      requirementGaps(item, cases.get(item.case)),
    ),
  ].sort(compareGaps)
}
