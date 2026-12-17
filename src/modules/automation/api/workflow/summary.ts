import type { Actors, CaseState, CaseStatus, Workflow } from './model.js'

type Action =
  | 'collect_analyses'
  | 'reconcile_plan'
  | 'review_plan'
  | 'author_proof'
  | 'record_attempt'
  | 'review_proof'
  | 'resolve_rule'
  | 'recover'
  | 'investigate'
  | 'third_opinion'
  | 'resume'
  | 'await_resolution'
  | 'budget_exhausted'
  | 'complete'

type NextStep = {
  action: Action
  actors: string[]
  caseIds: string[]
  attemptIds?: string[]
}

function next(action: Action, actors: string[] = [], items: CaseState[] = []): NextStep {
  return { action, actors, caseIds: items.map(({ scenario }) => scenario.id) }
}

const itemsByPriority: Record<CaseState['scenario']['risk'], number> = {
  high: 0,
  medium: 1,
  low: 2,
}

function pendingItems(state: Workflow) {
  return [...state.cases.values()]
    .filter(({ status }) => status !== 'complete' && status !== 'disposed')
    .sort(
      (left, right) => itemsByPriority[left.scenario.risk] - itemsByPriority[right.scenario.risk],
    )
}

function openAttempts(items: CaseState[], author: string) {
  const active = items.filter(({ status }) => status === 'attempt_open')
  if (!active.length) return undefined
  return {
    ...next('record_attempt', [author], active),
    attemptIds: active.flatMap(({ lastAttempt }) => (lastAttempt ? [lastAttempt] : [])),
  }
}

const actions: Partial<Record<CaseStatus, { action: Action; role: keyof Actors }>> = {
  proof_review: { action: 'review_proof', role: 'reviewer' },
  replan: { action: 'reconcile_plan', role: 'planner' },
  plan_review: { action: 'review_plan', role: 'critic' },
  author: { action: 'author_proof', role: 'author' },
  rule_owner: { action: 'resolve_rule', role: 'owner' },
  recovery: { action: 'recover', role: 'owner' },
  investigation: { action: 'investigate', role: 'owner' },
  third_opinion: { action: 'third_opinion', role: 'adjudicator' },
}

function pendingAction(state: Workflow, items: CaseState[]): NextStep {
  for (const [status, instruction] of Object.entries(actions)) {
    const candidates = items.filter((item) => item.status === status)
    const actor = state.mission.actors[instruction.role]
    if (candidates.length && actor) return next(instruction.action, [actor], candidates)
  }
  return next('await_resolution', [], items)
}

/** Specify next work without executing it or exposing one initial analysis to its peer. */
export function nextStep(state: Workflow, exhausted: boolean) {
  const items = pendingItems(state)
  const { planner, critic, author, owner } = state.mission.actors
  const active = openAttempts(items, author)
  if (active) return active
  if (state.planRevision && items.length === 0) return next('complete')
  if (exhausted) return next('budget_exhausted', [], items)
  if (state.pause) return next('resume', [owner], items)
  const missing = [planner, critic].filter((actor) => !state.analyses.has(actor))
  if (missing.length) return next('collect_analyses', missing)
  if (!state.planRevision) return next('reconcile_plan', [planner])
  return pendingAction(state, items)
}

function ownerFor(state: Workflow, item: CaseState) {
  if (item.status === 'attempt_open') return state.mission.actors.author
  if (item.status === 'return_limit') return state.mission.actors.owner
  if (item.status === 'deferred')
    return item.issue?.kind === 'revision'
      ? state.mission.actors.adjudicator
      : state.mission.actors.owner
  const action = actions[item.status]
  if (action) return state.mission.actors[action.role]
  return undefined
}

/** Keep unresolved obligations visible independently of the recommended next action. */
export function summarizePending(state: Workflow) {
  return pendingItems(state).map((item) => ({
    caseId: item.scenario.id,
    caseRevision: item.revision,
    decision: item.scenario.decision,
    required: item.required,
    status: item.status,
    owner: ownerFor(state, item) ?? null,
    ...(item.issue && { issue: item.issue }),
    ...(item.lastAttempt && { attemptId: item.lastAttempt }),
  }))
}
