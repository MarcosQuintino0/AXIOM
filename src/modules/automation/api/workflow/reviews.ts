import { requireThat as check } from '../../../../core/shared/assertions.js'
import { openIssue, returnForRevision } from './issues.js'
import type { CaseState, Event, Issue, Workflow } from './model.js'
import { checkIndependentExpectation } from './plan.js'
import { closeIssue, currentCase, requireActor } from './state.js'

function approvePlan(
  state: Workflow,
  item: CaseState,
  event: Event & { type: 'plan_review'; verdict: 'approve' },
) {
  const { decision, reason, evidence } = item.scenario
  item.reviewEvent = event.id
  if (decision === 'automate') {
    checkIndependentExpectation(state, item, event)
    item.status = 'author'
    return
  }
  check(
    event.expected === undefined && event.basis === undefined,
    'A non-automated decision cannot approve an expected effect',
  )
  if (decision === 'manual' || decision === 'skip') {
    item.status = 'disposed'
    return
  }
  openIssue(
    item,
    event,
    { stage: 'plan', kind: 'disposition' },
    {
      key: decision,
      detail: reason,
      evidence,
      closeWhen: 'Record an owner decision backed by a source or reproducible evidence.',
    },
  )
  item.status =
    decision === 'investigate'
      ? 'investigation'
      : decision === 'blocked'
        ? 'recovery'
        : 'rule_owner'
}

/** Record the independent review of a particular item revision. */
export function reviewPlan(state: Workflow, event: Event & { type: 'plan_review' }) {
  requireActor(state, event, 'critic')
  const item = currentCase(state, event.caseId, event.caseRevision)
  check(item.status === 'plan_review', 'The case is not awaiting plan review')
  if (event.verdict === 'approve') approvePlan(state, item, event)
  else if (event.verdict === 'revise')
    returnForRevision(state, item, event, { stage: 'plan', issue: event.issue })
  else {
    openIssue(item, event, { stage: 'plan', kind: 'rule' }, event.issue)
    item.status = 'rule_owner'
  }
}

function checkSpecCorrection(state: Workflow, event: Event & { type: 'start_attempt' }) {
  const rejected = [...state.attempts.values()].some(
    (attempt) =>
      attempt.caseId === event.caseId &&
      attempt.specRevision === event.specRevision &&
      attempt.review?.verdict === 'implementation',
  )
  check(!rejected, 'An implementation correction requires a new spec revision')
}

/** Reserve an attempt before the author performs its external work. */
export function startAttempt(state: Workflow, event: Event & { type: 'start_attempt' }) {
  requireActor(state, event, 'author')
  const item = currentCase(state, event.caseId, event.caseRevision)
  check(
    state.frozenRevision === state.planRevision && item.status === 'author',
    'Authoring requires a frozen, approved case',
  )
  check(!state.attempts.has(event.attemptId), 'Duplicate workflow attempt ID')
  checkSpecCorrection(state, event)
  state.attempts.set(event.attemptId, { ...event })
  item.lastAttempt = event.attemptId
  item.status = 'attempt_open'
}

function currentAttempt(state: Workflow, attemptId: string) {
  const attempt = state.attempts.get(attemptId)
  check(attempt, 'Unknown attempt')
  const item = currentCase(state, attempt.caseId, attempt.caseRevision)
  check(item.lastAttempt === attemptId, 'Stale proof attempt')
  return { item, attempt }
}

/** Record external terminal evidence or an interruption for a reserved attempt. */
export function recordAttempt(state: Workflow, event: Event & { type: 'record_attempt' }) {
  requireActor(state, event, 'author')
  const { item, attempt } = currentAttempt(state, event.attemptId)
  check(
    item.status === 'attempt_open' && !attempt.result,
    'The attempt already has a terminal record',
  )
  const priorUse = [...state.attempts.values()].some(
    ({ result }) => result?.evidence === event.evidence,
  )
  check(!priorUse, 'Terminal evidence already belongs to an attempt')
  attempt.result = event
  item.status = 'proof_review'
}

function applyProofCriticism(
  state: Workflow,
  item: CaseState,
  event: Event & { type: 'proof_review'; issue: Issue },
) {
  if (event.verdict === 'omission')
    returnForRevision(state, item, event, { stage: 'plan', issue: event.issue })
  else if (event.verdict === 'implementation')
    returnForRevision(state, item, event, { stage: 'proof', issue: event.issue })
  else if (event.verdict === 'product') {
    openIssue(item, event, { stage: 'proof', kind: 'investigation' }, event.issue)
    item.status = 'investigation'
  } else {
    openIssue(item, event, { stage: 'proof', kind: 'technical' }, event.issue)
    item.status = 'recovery'
  }
}

/** Require a reviewer separate from authorship to assess completed evidence. */
export function reviewProof(state: Workflow, event: Event & { type: 'proof_review' }) {
  requireActor(state, event, 'reviewer')
  const { item, attempt } = currentAttempt(state, event.attemptId)
  check(
    item.status === 'proof_review' && attempt.result,
    'Proof review needs a terminal attempt record',
  )
  check(
    attempt.result.outcome === 'recorded' || event.verdict === 'technical',
    'Interrupted work requires technical recovery',
  )
  attempt.review = event
  if (event.verdict === 'accept') {
    item.status = 'complete'
    closeIssue(item)
    item.reviewEvent = event.id
    return
  }
  applyProofCriticism(state, item, event)
}
