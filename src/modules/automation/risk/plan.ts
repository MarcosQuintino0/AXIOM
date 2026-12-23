import { FAMILIES, type Family, FAMILY_IDS, RISKS, TABLE_VERSION, TRAITS } from './families.js'
import type { Operation } from './input.js'
import { type Basis, basisOf, changesSince, closure, compare, digestOf } from './reuse.js'

const NOTICE =
  'covered means declared in the input, not proven; reuse applies to planning only and never replaces execution or evidence review'

function statusOf(declared: boolean, exempt: boolean, required: boolean) {
  if (declared) return 'covered'
  if (exempt && !required) return 'justified'
  return required ? 'missing' : 'recommended'
}

function familyRow(operation: Operation, family: Family) {
  const traits = operation.traits.filter((trait) =>
    TRAITS[trait][1].some((candidate) => candidate === family),
  )
  const declared = operation.covered.find((item) => item.family === family)
  const exempt = operation.notApplicable.find((item) => item.family === family)
  const derived = family === 'contract' || traits.length > 0
  if (!derived && !declared && !exempt) return []
  const required = derived && RISKS.indexOf(operation.risk) >= RISKS.indexOf(FAMILIES[family][1])
  const contested = required && exempt !== undefined
  return [
    {
      id: family,
      status: statusOf(declared !== undefined, exempt !== undefined, required),
      required,
      traits,
      ...(declared && { declaredCases: declared.cases }),
      ...(exempt && { reason: exempt.reason }),
      ...(contested && { review: 'contested-justification' }),
    },
  ]
}

function effectGaps(operation: Operation) {
  const covered = new Set(operation.covered.map((item) => item.family))
  return operation.effects
    .filter((effect) => effect.required && (!effect.proof || !covered.has(effect.family)))
    .map((effect) => 'effect:' + effect.id + (effect.proof ? ':family' : ':proof'))
}

function operationContext({ method, kind, risk, traits }: Operation) {
  return { ...(method && { method }), ...(kind && { kind }), risk, traits }
}

function contextOf(operation: Operation, operations: Map<string, Operation>) {
  const dependencies = closure(operation.id, operations).map((id) => {
    const found = operations.get(id)
    return {
      id,
      direct: operation.dependsOn.includes(id),
      ...(found
        ? {
            ...operationContext(found),
            rules: found.rules,
            requiredEffects: found.effects.filter((effect) => effect.required),
            exceptions: found.exceptions,
            uncertainties: found.uncertainties,
            sources: found.sources,
          }
        : { unknown: true }),
    }
  })
  const { rules, sources, exceptions, uncertainties, effects } = operation
  return {
    ...operationContext(operation),
    rules,
    sources,
    exceptions,
    uncertainties,
    effects,
    dependencies,
  }
}

function assess(operation: Operation, operations: Map<string, Operation>) {
  const families = FAMILY_IDS.flatMap((family) => familyRow(operation, family))
  const unknown = closure(operation.id, operations).filter((id) => !operations.has(id))
  const gaps = [
    ...families.filter((row) => row.status === 'missing').map((row) => 'family:' + row.id),
    ...effectGaps(operation),
    ...unknown.map((id) => 'unknown-dependency:' + id),
  ]
  const basis = basisOf(operation, operations)
  return {
    id: operation.id,
    risk: operation.risk,
    families,
    gaps,
    questions: operation.uncertainties,
    context: contextOf(operation, operations),
    digest: digestOf(basis),
    basis,
    unknown,
  }
}

type Assessment = ReturnType<typeof assess>

const isOpen = (item: Assessment) => item.gaps.length > 0 || item.questions.length > 0

function reuseOf(item: Assessment, all: Map<string, Assessment>, previous?: Map<string, Basis>) {
  const before = previous?.get(item.id)
  if (!before) return { reuse: 'new' as const }
  const changed = changesSince(before, item.basis)
  const openDependency = Object.keys(item.basis.dependencies).some((id) => {
    const found = all.get(id)
    return !found || isOpen(found)
  })
  const blockedBy = [
    ...(item.gaps.length ? ['gaps'] : []),
    ...(item.questions.length ? ['uncertainties'] : []),
    ...(openDependency ? ['open-dependency'] : []),
  ]
  if (!changed.length && !blockedBy.length) return { reuse: 'unchanged' as const }
  return { reuse: 'review-again' as const, changed, blockedBy }
}

function queueOf(operations: Assessment[]) {
  const weights = (item: Assessment) => [
    RISKS.indexOf(item.risk),
    item.gaps.length,
    item.questions.length,
    item.context.effects.filter((effect) => effect.required).length,
  ]
  const order = (left: Assessment, right: Assessment) => {
    const other = weights(right)
    const difference = weights(left)
      .map((value, index) => (other[index] ?? 0) - value)
      .find((value) => value !== 0)
    return difference ?? compare(left.id, right.id)
  }
  return [...operations].sort(order).map((item, index) => {
    const [, gaps, questions, effects] = weights(item)
    const why = `risk=${item.risk} gaps=${gaps} uncertainties=${questions} requiredEffects=${effects}`
    return { position: index + 1, id: item.id, why }
  })
}

function dictionaryOf(operations: Assessment[]) {
  const rows = operations.flatMap((item) => item.families)
  const families: Record<string, { label: string; minimumProof: string }> = {}
  for (const id of FAMILY_IDS) {
    if (!rows.some((row) => row.id === id)) continue
    const [label, , minimumProof] = FAMILIES[id]
    families[id] = { label, minimumProof }
  }
  const traits: Record<string, string> = {}
  for (const trait of rows.flatMap((row) => row.traits)) [traits[trait]] = TRAITS[trait]
  return { families, traits }
}

function findingsOf(operations: Assessment[], previous?: Map<string, Basis>) {
  const blockers = operations.flatMap((item) =>
    item.unknown.map((dependency) => ({
      severity: 'blocker',
      code: 'unknown-dependency',
      operation: item.id,
      dependency,
    })),
  )
  const present = new Set(operations.map((item) => item.id))
  const removed = [...(previous?.keys() ?? [])]
    .filter((id) => !present.has(id))
    .sort(compare)
    .map((operation) => ({ severity: 'attention', code: 'removed-operation', operation }))
  return [...blockers, ...removed]
}

function planStatus(operations: Assessment[], findings: ReturnType<typeof findingsOf>) {
  if (findings.some((finding) => finding.severity === 'blocker')) return 'blocked'
  return operations.some(isOpen) ? 'attention' : 'complete'
}

/** Plan families, gaps, review order and reduced context. Deterministic and read-only. */
export function planRisk(input: Operation[], previous?: Map<string, Basis>) {
  const byId = new Map(input.map((operation) => [operation.id, operation]))
  const assessed = input
    .map((operation) => assess(operation, byId))
    .sort((left, right) => compare(left.id, right.id))
  const all = new Map(assessed.map((item) => [item.id, item]))
  const findings = findingsOf(assessed, previous)
  return {
    schema: 1,
    kind: 'automation-risk-plan',
    tableVersion: TABLE_VERSION,
    status: planStatus(assessed, findings),
    notice: NOTICE,
    dictionary: dictionaryOf(assessed),
    queue: queueOf(assessed),
    operations: assessed.map((item) => ({ ...item, ...reuseOf(item, all, previous) })),
    findings,
  }
}
