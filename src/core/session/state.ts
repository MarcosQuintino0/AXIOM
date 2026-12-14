import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'

import { checkOutput } from '../persistence/artifacts.js'
import { read } from '../persistence/json.js'
import { isRecord, requireThat } from '../shared/assertions.js'
import { now } from '../shared/clock.js'
import type { CommandEvent, Hypothesis, RunState } from '../types.js'
import { checkSections } from './internal/sections.js'

const schema = 1

function isCommandEvent(value: unknown): value is CommandEvent {
  if (!isRecord(value)) return false
  const { command, status, at, elapsedMs } = value
  return (
    typeof command === 'string' &&
    typeof status === 'string' &&
    (at === undefined || typeof at === 'string') &&
    (elapsedMs === undefined || (typeof elapsedMs === 'number' && Number.isFinite(elapsedMs)))
  )
}

function isRun(value: unknown): boolean {
  if (!isRecord(value)) return false
  const { id, status, steps } = value
  return (
    typeof id === 'string' &&
    typeof status === 'string' &&
    typeof steps === 'number' &&
    Number.isSafeInteger(steps) &&
    steps >= 0
  )
}

function isHypothesis(value: unknown): value is Hypothesis {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.statement === 'string' &&
    typeof value.at === 'string' &&
    (value.source === undefined || typeof value.source === 'string') &&
    (value.expected === undefined || typeof value.expected === 'string') &&
    (value.alternative === undefined || typeof value.alternative === 'string')
  )
}

function checkStateIdentity(state: Record<string, unknown>): void {
  requireThat(state.schema === undefined || state.schema === schema, 'Unsupported session schema')
  requireThat(
    typeof state.id === 'string' &&
      typeof state.missionHash === 'string' &&
      typeof state.opened === 'string',
    'Invalid session metadata',
  )
}

function assertRunState(value: unknown): asserts value is RunState {
  requireThat(isRecord(value), 'Session file must contain an object')
  checkStateIdentity(value)
  checkSections(value, isRun)
  const { runs, hypotheses, events, contextCalls } = value
  requireThat(
    Array.isArray(runs) &&
      runs.every(isRun) &&
      Array.isArray(hypotheses) &&
      hypotheses.every(isHypothesis),
    'Invalid session records',
  )
  requireThat(Array.isArray(events) && events.every(isCommandEvent), 'Invalid session history')
  requireThat(
    typeof contextCalls === 'number' && Number.isSafeInteger(contextCalls) && contextCalls >= 0,
    'Invalid session context call count',
  )
}

function createState(missionHash: string): RunState {
  return {
    schema,
    id: randomUUID(),
    missionHash,
    opened: now(),
    runs: [],
    events: [],
    hypotheses: [],
    contextCalls: 0,
  }
}

/** Reopen an existing session or initialize an empty one. Command-owned records remain intact. */
export function loadRunState(file: string, missionHash: string): RunState {
  checkOutput(file)
  if (!existsSync(file)) return createState(missionHash)

  const state = read<unknown>(file)
  assertRunState(state)
  return state
}
