import { requireThat as check } from '../../../../core/shared/assertions.js'
import type { CaseState, Event, Issue, IssueStage, OpenIssue, Workflow } from './model.js'
import { currentCase, requireActor } from './state.js'

function stageKey(item: CaseState, stage: IssueStage) {
  return JSON.stringify([item.scenario.id, stage])
}

/** Retain an issue with its accountable source and its closure condition. */
export function openIssue(
  item: CaseState,
  event: Event,
  { stage, kind }: Pick<OpenIssue, 'stage' | 'kind'>,
  issue: Issue,
) {
  item.issue = { ...issue, stage, kind, eventId: event.id, openedBy: event.actor }
}

/** Spend one return for this case and stage, escalating a repeated criticism. */
export function returnForRevision(
  state: Workflow,
  item: CaseState,
  event: Event,
  { stage, issue }: { stage: IssueStage; issue: Issue },
) {
  openIssue(item, event, { stage, kind: 'revision' }, issue)
  const key = stageKey(item, stage)
  const count = (state.returns.get(key) ?? 0) + 1
  if (count > state.mission.budget.maxReturnsPerStageItem) {
    item.status = 'return_limit'
    return
  }
  state.returns.set(key, count)
  const previous = state.fingerprints.get(key) ?? new Set<string>()
  item.status = previous.has(issue.key) ? 'third_opinion' : stage === 'plan' ? 'replan' : 'author'
  previous.add(issue.key)
  state.fingerprints.set(key, previous)
}

function applyRuling(item: CaseState, event: Event & { type: 'resolve' }, issue: OpenIssue) {
  const clarification = issue.kind === 'disposition' && item.scenario.decision === 'clarify'
  check(!event.ruling || issue.kind === 'rule' || clarification, 'Unexpected amendment to the rule')
  if (event.disposition === 'defer') {
    check(!event.ruling, 'A deferred issue cannot approve a ruling')
    return
  }
  if (issue.kind === 'rule')
    check(event.ruling, 'Resolving a rule conflict requires the owner ruling')
  if (event.ruling) {
    item.ruling = {
      id: event.id,
      missionId: event.missionId,
      at: event.at,
      actor: event.actor,
      units: event.units,
      ...event.ruling,
    }
  }
}

function canResolve(item: CaseState) {
  return ['rule_owner', 'recovery', 'investigation', 'third_opinion', 'deferred'].includes(
    item.status,
  )
}

/** Record a scoped owner or third-party disposition without accepting the prior proof. */
export function resolveIssue(state: Workflow, event: Event & { type: 'resolve' }) {
  const item = currentCase(state, event.caseId)
  const issue = item.issue
  check(canResolve(item) && issue?.eventId === event.issueId, 'Unknown or inactive workflow issue')
  const role = issue.kind === 'revision' ? 'adjudicator' : 'owner'
  requireActor(state, event, role)
  applyRuling(item, event, issue)
  if (event.disposition === 'defer') {
    item.status = 'deferred'
    return
  }
  const { id: eventId, issueId, actor, at, reason, evidence } = event
  state.reopenings.set(issueId, { eventId, actor, at, reason, evidence })
  item.status = issue.stage === 'plan' ? 'replan' : 'author'
}
