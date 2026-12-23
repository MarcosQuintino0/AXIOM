import { requireThat as check } from '../../../../core/shared/assertions.js'
import { allocate } from './budget.js'
import { operationCandidates, pendingCandidates } from './operation.js'
import type { Candidate, CandidatesReport, FieldPlan, Question, Status } from './types.js'

const NOTICE =
  'Candidatos não são regras aprovadas. O resultado esperado de cada um vem da revisão, nunca desta ferramenta.'

const MAX_CANDIDATES = 20000

function questions(candidates: Candidate[], status: Status): Question[] {
  return candidates.flatMap((item) =>
    item.status === status
      ? [
          {
            id: item.id,
            operation: item.operation,
            field: item.field,
            question: item.question ?? 'Revise este item.',
          },
        ]
      : [],
  )
}

/** Derive field-level candidates deterministically; nothing here approves a rule or a result. */
export function planCandidates(plan: FieldPlan): CandidatesReport {
  const derived = [
    ...plan.operations.flatMap(operationCandidates),
    // The leading underscore cannot collide with a declared operation id.
    ...pendingCandidates('_plan', plan.pending),
  ]
  check(
    derived.length <= MAX_CANDIDATES,
    'The field plan yields more than ' + MAX_CANDIDATES + ' candidates; split it',
  )
  const { candidates, combinations, budget } = allocate(derived, plan.operations, plan.maxCases)
  const conflicts = questions(candidates, 'conflict')
  const gaps = questions(candidates, 'gap')
  return {
    schema: 1,
    kind: 'automation-risk-candidates',
    notice: NOTICE,
    complete:
      !conflicts.length &&
      !gaps.length &&
      !budget.dropped.length &&
      !budget.blockers.length &&
      combinations.every((item) => item.complete),
    reviewRequired: true,
    summary: {
      operations: plan.operations.length,
      candidates: candidates.length,
      mandatory: candidates.filter((item) => item.mandatory).length,
      conflicts: conflicts.length,
      gaps: gaps.length,
      combinationCases: combinations.reduce((total, item) => total + item.cases.length, 0),
    },
    candidates,
    conflicts,
    gaps,
    combinations,
    budget,
  }
}
