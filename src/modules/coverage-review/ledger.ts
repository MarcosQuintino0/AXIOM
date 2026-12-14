import { safeLabel } from '../../context/safety.js'
import { type CoverageLedger, isPriority, isRecord } from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { now } from '../../core/shared/clock.js'
import type { RunContext } from '../../core/types.js'
import type { EvidenceReader } from './snapshot.js'

export type CoverageContext = Pick<RunContext, 'state' | 'mission' | 'dir'>
type InputRecord = Record<string, unknown>
type Collection = (typeof collections)[number]

export const collections = ['rules', 'hypotheses', 'decisions', 'links'] as const

/** Create the empty journal for a session without previous coverage data. */
export const emptyLedger = (): CoverageLedger => ({
  schema: 1,
  rules: [],
  hypotheses: [],
  decisions: [],
  links: [],
  reviews: [],
})

function label(value: unknown, field: string, max = 500) {
  const result = safeLabel(value, max).trim()
  check(result, 'Informe ' + field)
  return result
}

function choice<const T extends string>(value: unknown, options: readonly T[], field: string): T {
  const selected = options.find((option) => option === value)
  check(selected !== undefined, field + ' inválido')
  return selected
}

function ids(list: unknown, records: readonly { id: string }[], field: string): string[] {
  check(
    Array.isArray(list) &&
      list.length <= 30 &&
      list.every(
        (id): id is string => typeof id === 'string' && records.some((record) => record.id === id),
      ),
    field + ' contém referência inválida',
  )
  return [...new Set(list)]
}

/** Assign sequential identifiers within a ledger collection. */
export function record<T extends { id: string; at: string }>(
  list: T[],
  prefix: string,
  build: (entry: { id: string; at: string }) => NoInfer<T>,
) {
  const id = prefix + (list.length + 1)
  list.push(build({ id, at: now() }))
  return id
}

function entries(input: Record<string, unknown>, key: Collection): Record<string, unknown>[] {
  if (!Object.hasOwn(input, key)) return []
  const list = input[key]
  check(
    Array.isArray(list) && list.length <= 30 && list.every(isRecord),
    key + ' deve conter até 30 registros',
  )
  return list
}

function addRule(ledger: CoverageLedger, item: InputRecord) {
  const status = choice(item.status ?? 'candidate', ['candidate', 'approved'], 'Status da regra')
  const priority = item.priority ?? 'medium'
  check(isPriority(priority), 'Prioridade da regra inválido')
  return record(ledger.rules, 'C', (entry) => ({
    ...entry,
    statement: label(item.statement, 'enunciado da regra'),
    source: label(item.source, 'fonte da regra'),
    priority,
    status,
    ...(status === 'approved' ? { reason: label(item.reason, 'motivo da aprovação') } : {}),
  }))
}

function addHypothesis(
  ledger: CoverageLedger,
  item: InputRecord,
  ctx: CoverageContext,
  getEvidence: EvidenceReader,
) {
  const prior = item.run === undefined ? null : getEvidence(item.run)
  const rules = ids(item.rules ?? [], ledger.rules, 'rules')
  const risks = ids(item.risks ?? prior?.run.risks ?? [], ctx.state.candidates ?? [], 'risks')
  check(rules.length || risks.length, 'Vincule a hipótese a uma regra ou risco')
  return record(ledger.hypotheses, 'Q', (entry) => ({
    ...entry,
    statement: label(item.statement ?? prior?.plan.hypothesis, 'hipótese'),
    alternative: label(item.alternative ?? prior?.plan.alternative, 'explicação alternativa'),
    discriminator: label(item.discriminator, 'resultado que distingue a hipótese da alternativa'),
    rules,
    risks,
    ...(prior ? { fromRun: prior.run.id } : {}),
  }))
}

function addLink(ledger: CoverageLedger, item: InputRecord, getEvidence: EvidenceReader) {
  const hypothesis = ledger.hypotheses.find((candidate) => candidate.id === item.hypothesis)
  const rule = item.rule
  check(
    hypothesis && typeof rule === 'string' && hypothesis.rules.includes(rule),
    'Vincule uma regra registrada na hipótese',
  )
  const evidence = getEvidence(item.run)
  const role = choice(item.role, ['control', 'challenge', 'confirmation'], 'Papel do experimento')
  const assertions = item.assertions ?? []
  check(
    Array.isArray(assertions) &&
      assertions.length <= 30 &&
      assertions.every(
        (step): step is number =>
          typeof step === 'number' &&
          Number.isSafeInteger(step) &&
          evidence.plan.steps[step - 1]?.action === 'assert',
      ),
    'Referencie passos de asserção no plano',
  )
  check(
    !ledger.links.some(
      (link) =>
        link.hypothesis === item.hypothesis &&
        link.rule === item.rule &&
        link.run === item.run &&
        link.role === role,
    ),
    'Vínculo já registrado',
  )
  return record(ledger.links, 'L', (entry) => ({
    ...entry,
    hypothesis: hypothesis.id,
    rule,
    run: evidence.run.id,
    role,
    assertions: [...new Set(assertions)].sort((first, second) => first - second),
    condition: label(item.condition, 'condição que o experimento cobre', 220),
  }))
}

function addDecision(
  ledger: CoverageLedger,
  item: InputRecord,
  subjects: readonly { id: string }[],
) {
  const [subject] = ids([item.subject], subjects, 'subject')
  check(subject !== undefined, 'subject contém referência inválida')
  const action = choice(
    item.action,
    ['approve', 'prioritize', 'defer', 'discard', 'resume'],
    'Decisão',
  )
  if (action === 'approve')
    check(
      ledger.rules.some((rule) => rule.id === subject),
      'Aprovação exige uma regra',
    )
  const [review] = ids(item.review === undefined ? [] : [item.review], ledger.reviews, 'review')
  const considered = ids(item.considered ?? [], subjects, 'considered')
  return record(ledger.decisions, 'D', (entry) => ({
    ...entry,
    subject,
    action,
    considered,
    reason: label(item.reason, 'motivo da decisão'),
    ...(review ? { review } : {}),
  }))
}

/** Resolve references in insertion order against a private copy of the ledger. */
export function addEntries(
  ctx: CoverageContext,
  ledger: CoverageLedger,
  input: InputRecord,
  getEvidence: EvidenceReader,
) {
  const rules = entries(input, 'rules')
  const hypotheses = entries(input, 'hypotheses')
  const decisions = entries(input, 'decisions')
  const links = entries(input, 'links')
  const addedRules = Array.from(rules, (item) => addRule(ledger, item))
  const addedHypotheses = Array.from(hypotheses, (item) =>
    addHypothesis(ledger, item, ctx, getEvidence),
  )
  const addedLinks = Array.from(links, (item) => addLink(ledger, item, getEvidence))
  const subjects = [
    ...ledger.rules,
    ...ledger.hypotheses,
    ...(ctx.state.candidates ?? []),
    ...ctx.state.runs,
  ]

  return {
    rules: addedRules,
    hypotheses: addedHypotheses,
    decisions: Array.from(decisions, (item) => addDecision(ledger, item, subjects)),
    links: addedLinks,
  }
}
