import { buildCase, repeatedDecisions } from './cases.js'
import { compareDecisions, decisionsById } from './changes.js'
import { type Expanded, expandOperation } from './combinations.js'
import {
  type AccessCase,
  type AccessChanges,
  type AccessConflict,
  type AccessDecision,
  type AccessExclusion,
  type AccessMatrix,
  type AccessOperation,
  type AccessPlan,
  type Combination,
  type ExcludedCombination,
  type OperationSummary,
  sessionKinds,
  type StatusCounts,
} from './model.js'

interface State {
  matrix: AccessMatrix
  decisions: Map<string, AccessDecision[]>
  matched: Set<string>
  usedExclusions: Set<AccessExclusion>
  cases: AccessCase[]
  excluded: ExcludedCombination[]
  conflicts: AccessConflict[]
}

function covers(rule: AccessExclusion, point: Combination) {
  const csrf = rule.csrf === '*' || rule.csrf === point.csrf
  return (
    rule.operation === point.operation &&
    (rule.profile === '*' || rule.profile === point.profile) &&
    (rule.ownership === '*' || rule.ownership === point.ownership) &&
    (rule.session === '*' || rule.session === point.session) &&
    csrf
  )
}

/** Apply written exclusions, never letting one hide a decision. */
function declaredExclusion(state: State, point: Combination) {
  const rules = state.matrix.notApplicable.filter((rule) => covers(rule, point))
  if (!rules.length) return false
  for (const rule of rules) state.usedExclusions.add(rule)
  if (state.decisions.has(point.id)) {
    const message = 'Uma exclusão atinge uma combinação que tem decisão.'
    state.conflicts.push({ code: 'excluded-decision', id: point.id, message })
    return false
  }
  const reason = [...new Set(rules.map((rule) => rule.reason))].sort().join(' ')
  state.excluded.push({ ...point, kind: 'declared', reason })
  return true
}

function addCombination(state: State, operation: AccessOperation, item: Expanded) {
  const { combination, structural } = item
  if (structural) {
    state.excluded.push({ ...combination, kind: 'structural', reason: structural })
    return
  }
  state.matched.add(combination.id)
  if (declaredExclusion(state, combination)) return
  const profile = state.matrix.profiles.find((entry) => entry.id === combination.profile)
  if (!profile) return
  const matches = state.decisions.get(combination.id) ?? []
  state.conflicts.push(...repeatedDecisions(combination.id, matches))
  state.cases.push(buildCase(combination, { operation, profile, matches }))
}

function tally(cases: readonly AccessCase[], excluded: number): StatusCounts {
  const count = (status: AccessCase['status']) =>
    cases.filter((item) => item.status === status).length
  return {
    planned: count('planned'),
    missing: count('missing'),
    unknown: count('unknown'),
    excluded,
  }
}

function addOperation(state: State, operation: AccessOperation): OperationSummary {
  for (const item of expandOperation(state.matrix, operation))
    addCombination(state, operation, item)
  const id = operation.id
  const cases = state.cases.filter((item) => item.operation === id)
  const excluded = state.excluded.filter((item) => item.operation === id).length
  if (operation.csrf === 'yes' && operation.credentials !== 'cookie') {
    const message = 'CSRF só se aplica a credencial enviada sozinha, em cookie.'
    state.conflicts.push({ code: 'csrf-without-cookie', id, message })
  }
  if (!cases.length) {
    const message = 'A operação ficou sem nenhum caso de acesso.'
    state.conflicts.push({ code: 'no-cases', id, message })
  }
  const askCsrf = operation.csrf === 'unknown' && operation.credentials === 'cookie'
  return {
    operation: id,
    ...(operation.endpoint && { endpoint: operation.endpoint }),
    effect: operation.effect,
    counts: tally(cases, excluded),
    questions: askCsrf ? ['A operação exige proteção contra CSRF?'] : [],
  }
}

function leftovers(state: State) {
  for (const id of state.decisions.keys()) {
    if (state.matched.has(id)) continue
    const message = 'A decisão não corresponde a nenhuma combinação válida.'
    state.conflicts.push({ code: 'unused-decision', id, message })
  }
  for (const rule of state.matrix.notApplicable) {
    if (state.usedExclusions.has(rule)) continue
    const id = [rule.operation, rule.profile, rule.ownership, rule.session, rule.csrf]
      .filter(Boolean)
      .join('.')
    const message = 'A exclusão não atinge nenhuma combinação.'
    state.conflicts.push({ code: 'unused-exclusion', id, message })
  }
}

function planStatus(
  state: State,
  operations: OperationSummary[],
  changes: AccessChanges | undefined,
): AccessPlan['status'] {
  if (state.conflicts.length) return 'blocked'
  const open = state.cases.some((item) => item.status !== 'planned')
  const asked = operations.some((item) => item.questions.length)
  const reviewable = changes ? [...changes.removed, ...changes.changed] : []
  const flagged = reviewable.some((item) => item.needsReview)
  return open || asked || flagged ? 'review' : 'complete'
}

function ordered<T>(items: T[], key: (item: T) => string) {
  return items.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
}

/** Plan access tests from a validated matrix; the result never grants acceptance. */
export function planAccess(matrix: AccessMatrix, previous?: AccessMatrix): AccessPlan {
  const state: State = {
    matrix,
    decisions: decisionsById(matrix.decisions),
    matched: new Set(),
    usedExclusions: new Set(),
    cases: [],
    excluded: [],
    conflicts: [],
  }
  const operations = matrix.operations.map((operation) => addOperation(state, operation))
  leftovers(state)
  const changes = previous && compareDecisions(previous, matrix)
  const conflicts = ordered(state.conflicts, (item) => item.code + ' ' + item.id)
  return {
    kind: 'automation-access-plan',
    schema: 1,
    revision: matrix.revision,
    status: planStatus(state, operations, changes),
    acceptance: 'not-granted',
    operations,
    cases: ordered(state.cases, (item) => item.id),
    excluded: ordered(state.excluded, (item) => item.id),
    conflicts,
    omittedSessions: sessionKinds.filter((kind) => !matrix.sessions.includes(kind)),
    counts: { ...tally(state.cases, state.excluded.length), conflicts: conflicts.length },
    ...(changes && { changes }),
  }
}
