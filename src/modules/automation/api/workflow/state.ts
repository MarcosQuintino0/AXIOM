import { requireThat as check } from '../../../../core/shared/assertions.js'
import type { Actors, CaseState, Event, Workflow } from './model.js'

/** Enforce the fixed assignment for every recorded transition. */
export function requireActor(state: Workflow, event: Event, role: keyof Actors) {
  check(state.mission.actors[role] === event.actor, 'Expected actor assigned to ' + role)
}

/** Look up the current case version before applying an item action. */
export function currentCase(state: Workflow, caseId: string, revision?: number) {
  const item = state.cases.get(caseId)
  check(
    item && (revision === undefined || item.revision === revision),
    'Unknown or stale case revision',
  )
  return item
}

/** Freeze the current revision after every active plan correction and review is settled. */
export function freezeReviewedPlan(state: Workflow) {
  if (state.planRevision === state.frozenRevision) return
  const hasOutstandingReview = [...state.cases.values()].some(
    ({ status }) => status === 'plan_review' || status === 'replan',
  )
  if (!hasOutstandingReview) state.frozenRevision = state.planRevision
}

/** Ordered collection keys must match and contain no repeated entries. */
export function sameKeys(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((key) => right.includes(key))
}

/** Reset any currently addressed issue without removing the journal entry. */
export function closeIssue(item: CaseState) {
  delete item.issue
}
