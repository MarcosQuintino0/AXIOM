import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'

import type { Mission, RunState } from '../../src/core/types.js'
import { describeSession, type SessionFacts } from '../../src/modules/product/session.js'

const mission: Mission = {
  url: 'http://127.0.0.1:3311',
  mode: 'ticket',
  prompt: 'Verificar o prazo',
  environment: 'lab',
  authorized: true,
  budget: { maxRuns: 2, maxSteps: 20, maxMinutes: 60 },
}

function state(overrides: Partial<RunState> = {}): RunState {
  return {
    schema: 1,
    id: 'session-1',
    missionHash: 'h1',
    opened: new Date().toISOString(),
    runs: [{ id: 'run-1', status: 'passed', steps: 3 }],
    events: [],
    hypotheses: [],
    contextCalls: 0,
    ...overrides,
  }
}

function facts(overrides: Partial<SessionFacts> = {}): SessionFacts {
  return {
    state: state(),
    mission,
    missionHash: 'h1',
    locked: false,
    report: 'none',
    receipt: null,
    knowledge: 'available',
    ...overrides,
  }
}

test('resuming twice after evidence preserves the reservation', () => {
  const input = facts()
  const first = describeSession(input, '/m')
  const second = describeSession(input, '/m')
  assert.equal(first.phase, 'interrupted')
  assert.equal(first.session, 'session-1')
  assert.equal(first.budget.reservation, 'reused')
  assert.equal(first.budget.remaining?.runs, 1)
  assert.deepEqual(first.pending, [{ kind: 'continue-session', next: 'continue' }])
  assert.equal(first.chargesAgain, false)
  assert.equal(first.executionStarted, false)
  const stable = (view: typeof first) => ({ ...view, budget: { ...view.budget, remaining: null } })
  assert.deepEqual(stable(second), stable(first))
  assert.equal(input.state?.runs.length, 1)
})

test('an exhausted budget leads to closure, never a new run', () => {
  const view = describeSession(
    facts({
      state: state({
        runs: [
          { id: 'a', status: 'passed', steps: 3 },
          { id: 'b', status: 'failed', steps: 2 },
        ],
      }),
    }),
    '/m',
  )
  assert.equal(view.phase, 'interrupted')
  assert.equal(view.budget.exhausted, true)
  assert.deepEqual(view.pending, [{ kind: 'budget-exhausted', next: 'close' }])
})

test('an unavailable collection leaves the sealed report recoverable', () => {
  const closed = state({ closed: '2026-12-18T10:00:00.000Z', reportHash: 'a'.repeat(64) })
  const view = describeSession(
    facts({ state: closed, report: 'sealed', receipt: null, knowledge: 'unavailable' }),
    '/m',
  )
  assert.equal(view.phase, 'closed')
  assert.deepEqual(view.report, { path: join('/m', '.qa', 'report.json'), sealed: true })
  assert.deepEqual(view.pending, [{ kind: 'knowledge-unavailable', next: 'none' }])
})

test('distinguishes prepared, running, closed and recorded sessions', () => {
  assert.equal(describeSession(facts({ state: null }), '/m').phase, 'prepared')
  assert.equal(describeSession(facts({ state: state({ runs: [] }) }), '/m').phase, 'prepared')
  const running = describeSession(facts({ locked: true }), '/m')
  assert.equal(running.phase, 'running')
  assert.deepEqual(running.pending, [{ kind: 'session-active', next: 'wait' }])
  const closed = state({ closed: '2026-12-18T10:00:00.000Z', reportHash: 'b'.repeat(64) })
  const missing = describeSession(facts({ state: closed, report: 'sealed', receipt: false }), '/m')
  assert.equal(missing.phase, 'closed')
  assert.deepEqual(missing.pending, [{ kind: 'receipt-missing', next: 'none' }])
  const recorded = describeSession(facts({ state: closed, report: 'sealed', receipt: true }), '/m')
  assert.equal(recorded.phase, 'recorded')
  assert.deepEqual(recorded.pending, [])
})

test('a changed mission cannot reuse prior evidence', () => {
  const view = describeSession(facts({ missionHash: 'h2' }), '/m')
  assert.equal(view.sameMission, false)
  assert.deepEqual(view.pending, [{ kind: 'mission-changed', next: 'new-folder' }])
})
