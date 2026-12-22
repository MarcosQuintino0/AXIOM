import { requireThat as check } from '../../../../core/shared/assertions.js'
import { resolveIssue } from './issues.js'
import type { Budget, Event, Workflow, WorkflowInput } from './model.js'
import { recordAnalysis, recordPlan } from './plan.js'
import { recordAttempt, reviewPlan, reviewProof, startAttempt } from './reviews.js'
import { freezeReviewedPlan, requireActor } from './state.js'

type Usage = { events: number; workUnits: number; at: string; elapsedMs: number }

function measure(current: Usage, event: Event, startedAt: string): Usage {
  check(event.at >= current.at, 'Workflow events must be in chronological order')
  return {
    events: current.events + 1,
    workUnits: current.workUnits + event.units,
    at: event.at,
    elapsedMs: Date.parse(event.at) - Date.parse(startedAt),
  }
}

function withinBudget(usage: Usage, limit: Budget) {
  return (
    usage.events <= limit.maxEvents &&
    usage.workUnits <= limit.maxWorkUnits &&
    usage.elapsedMs <= limit.maxElapsedMs
  )
}

function exhausted(usage: Usage, limit: Budget) {
  return [
    ...(usage.events >= limit.maxEvents ? ['events'] : []),
    ...(usage.workUnits >= limit.maxWorkUnits ? ['workUnits'] : []),
    ...(usage.elapsedMs >= limit.maxElapsedMs ? ['elapsedMs'] : []),
  ]
}

function controlWorkflow(state: Workflow, event: Event & { type: 'pause' | 'resume' }) {
  requireActor(state, event, 'owner')
  if (event.type === 'pause') {
    check(!state.pause, 'The mission is already paused')
    state.pause = event
  } else {
    check(state.pause, 'Only a paused mission can be resumed')
    delete state.pause
  }
}

function apply(state: Workflow, event: Event) {
  switch (event.type) {
    case 'analysis':
      return recordAnalysis(state, event)
    case 'reconcile':
      return recordPlan(state, event)
    case 'plan_review':
      return reviewPlan(state, event)
    case 'start_attempt':
      return startAttempt(state, event)
    case 'record_attempt':
      return recordAttempt(state, event)
    case 'proof_review':
      return reviewProof(state, event)
    case 'resolve':
      return resolveIssue(state, event)
    case 'pause':
    case 'resume':
      return controlWorkflow(state, event)
  }
}

function initialState(input: WorkflowInput): Workflow {
  return {
    mission: input.mission,
    analyses: new Map(),
    cases: new Map(),
    fingerprints: new Map(),
    returns: new Map(),
    attempts: new Map(),
    reopenings: new Map(),
    planRevision: 0,
    frozenRevision: 0,
  }
}

function checkEvent(state: Workflow, event: Event, before: Usage, after: Usage) {
  check(event.missionId === state.mission.id, 'Unexpected mission for workflow event')
  // Always preserve the terminal receipt of work already reserved, even after a stop.
  if (event.type === 'record_attempt') return
  check(
    !state.pause || event.type === 'resume',
    'Resume a paused mission before doing further work',
  )
  check(
    !exhausted(before, state.mission.budget).length && withinBudget(after, state.mission.budget),
    'Workflow budget exhausted',
  )
  check(
    !state.planRevision ||
      [...state.cases.values()].some(
        ({ status }) => status !== 'complete' && status !== 'disposed',
      ),
    'Workflow is already complete',
  )
}

/** Replay the journal against its fixed mission. Budget and journal never authorize external work. */
export function replay(input: WorkflowInput) {
  const state = initialState(input)
  const { budget, startedAt } = state.mission
  let usage: Usage = { events: 0, workUnits: 0, at: startedAt, elapsedMs: 0 }
  for (const event of input.events) {
    try {
      const nextUsage = measure(usage, event, startedAt)
      checkEvent(state, event, usage, nextUsage)
      apply(state, event)
      freezeReviewedPlan(state)
      usage = nextUsage
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid transition'
      throw new Error('Workflow event ' + event.id + ': ' + message, { cause: error })
    }
  }
  const asOf = input.asOf ?? usage.at
  check(asOf >= usage.at, 'Observation time precedes the last workflow event')
  const used = { ...usage, elapsedMs: Date.parse(asOf) - Date.parse(startedAt) }
  return { state, budget: { limit: budget, used, exhausted: exhausted(used, budget) } }
}
