import { isDeepStrictEqual } from 'node:util'

import { requireThat as check } from '../../../../core/shared/assertions.js'
import { conditionHistory } from './condition-history.js'
import { parseWorkflow } from './input.js'
import type { WorkflowInput } from './model.js'
import { replay } from './replay.js'
import { nextStep, summarizePending } from './summary.js'

function compareHistory(parsed: WorkflowInput, previous: unknown, live: boolean) {
  const before = parseWorkflow(previous)
  check(!live || before.asOf, 'Live handoff requires previous asOf from the last observedAt')
  replay(before)
  const count = before.events.length
  check(isDeepStrictEqual(before.mission, parsed.mission), 'Changed frozen workflow mission')
  check(
    isDeepStrictEqual(before.events, parsed.events.slice(0, count)),
    'Changed or removed workflow history',
  )
  const since = before.asOf ?? before.events.at(-1)?.at ?? before.mission.startedAt
  const observed =
    parsed.events[count]?.at ?? parsed.asOf ?? parsed.events.at(-1)?.at ?? parsed.mission.startedAt
  check(observed >= since, 'Workflow moved back before the prior observation')
  return { matched: true, previousEvents: count, appended: parsed.events.length - count }
}

interface Observation {
  previous?: unknown
  now?: boolean
}

/**
 * Evaluate a local functional API workflow journal without executing actions.
 * Invalid or out-of-order transitions are rejected in full.
 */
export function assessWorkflow(input: unknown, options: Observation = {}) {
  const parsed = parseWorkflow(input)
  if (options.now) {
    const now = new Date().toISOString()
    check(!parsed.asOf || parsed.asOf <= now, 'Workflow observation is in the future')
    parsed.asOf = now
  }
  const continuity =
    options.previous === undefined
      ? undefined
      : compareHistory(parsed, options.previous, Boolean(options.now))
  const { state, budget } = replay(parsed)
  const next = nextStep(state, Boolean(budget.exhausted.length))
  const history = parsed.events.filter(
    ({ type }) => type !== 'analysis' || state.analyses.size === 2,
  )
  return {
    schemaVersion: 1 as const,
    missionId: state.mission.id,
    observedAt: parsed.asOf ?? budget.used.at,
    ...(continuity && { continuity }),
    next,
    plan: state.planRevision
      ? {
          revision: state.planRevision,
          frozenRevision: state.frozenRevision || null,
          cases: [...state.cases.values()],
          ...conditionHistory(history),
        }
      : null,
    pending: summarizePending(state),
    budget,
    pause: state.pause ?? null,
    history,
  }
}
