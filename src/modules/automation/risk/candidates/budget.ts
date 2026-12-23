import type { Model } from '../model.js'
import { pairwise } from '../pairwise.js'
import type { Budget, Candidate, Combination, OperationPlan } from './types.js'

/** A gap is a question and a disagreement record has nothing to send; neither is a test case. */
export function executable(candidate: Candidate) {
  if (candidate.status === 'gap') return false
  return candidate.status === 'candidate' || candidate.input.mode !== 'none'
}

interface Combined {
  operation: string
  model: Model
}

function combination(operation: string, model: Model): Combination {
  const { complete, pairs, cases, infeasible, uncovered, unresolved } = pairwise(model)
  return { operation, complete, pairs, cases, infeasible, uncovered, unresolved }
}

/** Critical rows always stay; other rows take whatever the budget still allows. */
function combine(models: Combined[], room: number) {
  let remaining = room
  return models.map(({ operation, model }) => {
    const allowed = model.critical.length + remaining
    const maxCases = Math.min(model.maxCases ?? allowed, allowed)
    const result = combination(operation, { ...model, maxCases })
    remaining -= result.cases.length - model.critical.length
    return result
  })
}

function blockersOf(reserved: number, maxCases: number) {
  if (reserved <= maxCases) return []
  return [
    'Os casos obrigatórios e críticos somam ' +
      reserved +
      ', acima de maxCases=' +
      maxCases +
      '. Nenhum deles foi cortado.',
  ]
}

/** Apply the case budget. Mandatory candidates and critical combinations are never dropped. */
export function allocate(
  candidates: Candidate[],
  operations: OperationPlan[],
  maxCases: number | undefined,
) {
  const models = operations.flatMap(({ id, combinations }) =>
    combinations ? [{ operation: id, model: combinations }] : [],
  )
  const cases = candidates.filter(executable)
  const reserved =
    cases.filter((item) => item.mandatory).length +
    models.reduce((total, { model }) => total + model.critical.length, 0)
  let room = maxCases === undefined ? Infinity : Math.max(0, maxCases - reserved)
  const dropped = new Set<string>()
  for (const item of cases.filter((entry) => !entry.mandatory)) {
    if (room > 0) room -= 1
    else dropped.add(item.id)
  }
  const combinations =
    maxCases === undefined
      ? models.map(({ operation, model }) => combination(operation, model))
      : combine(models, room)
  const budget: Budget = {
    maxCases: maxCases ?? null,
    used:
      cases.length -
      dropped.size +
      combinations.reduce((total, item) => total + item.cases.length, 0),
    dropped: [...dropped],
    blockers: maxCases === undefined ? [] : blockersOf(reserved, maxCases),
  }
  return {
    budget,
    combinations,
    candidates: candidates.map((item) => ({ ...item, selected: !dropped.has(item.id) })),
  }
}
