import assert from 'node:assert/strict'
import test from 'node:test'

import {
  dispatch,
  restoreDispatch,
  startDispatch,
} from '../../scripts/observatory/missions/dispatch.js'

type State = ReturnType<typeof startDispatch>

const expiresAt = 1_000_000
const now = 500_000

/** Executor double with a counter kept outside the module under test. */
function executor(fail = false) {
  const calls: unknown[] = []
  const runner = {
    now,
    execute: (input: unknown) => {
      calls.push(input)
      return fail ? Promise.reject(new Error('synthetic failure')) : Promise.resolve('effect')
    },
  }
  return { calls, runner }
}

async function afterRuns(actions: number[]): Promise<State> {
  const { runner } = executor()
  let state = startDispatch('attempt-1', expiresAt)
  for (const action of actions) {
    const outcome = await dispatch(state, { op: 'run', action }, runner)
    assert.equal(outcome.status, 'done')
    state = outcome.state
  }
  return state
}

test('runs two distinct actions and one final confirming read', async () => {
  const { calls, runner } = executor()
  let state = startDispatch('attempt-1', expiresAt)
  for (const input of [{ op: 'run', action: 1 }, { op: 'run', action: 6 }, { op: 'read' }]) {
    const outcome = await dispatch(state, input, runner)
    assert.equal(outcome.status, 'done')
    state = outcome.state
  }
  assert.deepEqual(calls, [{ op: 'run', action: 1 }, { op: 'run', action: 6 }, { op: 'read' }])
  assert.deepEqual(state.observed, [1, 6])
  assert.equal(state.confirmation, 'confirmed')
  const after = await dispatch(state, { op: 'read' }, runner)
  assert.equal(after.status === 'refused' && after.reason, 'closed')
  assert.equal(calls.length, 3)
})

test('refuses inputs outside the closed shapes before calling the executor', async () => {
  const { calls, runner } = executor()
  const state = startDispatch('attempt-1', expiresAt)
  const invalid: unknown[] = [
    null,
    'read',
    { op: 'terminal', command: 'ls' },
    { op: 'shell' },
    { op: 'run', action: 0 },
    { op: 'run', action: 7 },
    { op: 'run', action: 1.5 },
    { op: 'run', action: '1' },
    { op: 'run' },
    { op: 'read', action: 1 },
    { op: 'run', action: 1, command: 'x' },
    Object.create({ op: 'read' }),
    Object.defineProperty({}, 'op', { get: () => 'read', enumerable: true }),
    { op: 'read', [Symbol('extra')]: true },
    new Proxy(
      {},
      {
        ownKeys: () => {
          throw new Error('trap')
        },
      },
    ),
  ]
  for (const input of invalid) {
    const outcome = await dispatch(state, input, runner)
    assert.equal(outcome.status, 'refused')
    assert.equal(outcome.status === 'refused' && outcome.reason, 'invalid-input')
    assert.equal(outcome.state, state)
  }
  assert.equal(calls.length, 0)
})

test('rejects composite inputs without running any part of them', async () => {
  const { calls, runner } = executor()
  const state = startDispatch('attempt-1', expiresAt)
  const composite: unknown[] = [
    [
      { op: 'run', action: 1 },
      { op: 'run', action: 2 },
    ],
    { op: 'run', action: [1, 2] },
    { op: ['run', 'read'], action: 1 },
    { op: 'run', action: { then: 2 } },
  ]
  for (const input of composite) {
    const outcome = await dispatch(state, input, runner)
    assert.equal(outcome.status === 'refused' && outcome.reason, 'composite-input')
  }
  assert.equal(calls.length, 0)
  assert.deepEqual(state.actions, [])
})

test('refuses a repeated action, a third action and an early read', async () => {
  const { calls, runner } = executor()
  const fresh = startDispatch('attempt-1', expiresAt)
  const early = await dispatch(fresh, { op: 'read' }, runner)
  assert.equal(early.status === 'refused' && early.reason, 'nothing-observed')
  const one = await afterRuns([3])
  const repeated = await dispatch(one, { op: 'run', action: 3 }, runner)
  assert.equal(repeated.status === 'refused' && repeated.reason, 'repeated-action')
  const two = await afterRuns([3, 4])
  const third = await dispatch(two, { op: 'run', action: 5 }, runner)
  assert.equal(third.status === 'refused' && third.reason, 'action-limit')
  assert.equal(third.state, two)
  assert.equal(calls.length, 0)
})

test('refuses every input at or after expiry, including a non-finite clock', async () => {
  const { calls, runner } = executor()
  const state = await afterRuns([2])
  for (const clock of [expiresAt, expiresAt + 1, Number.NaN]) {
    const outcome = await dispatch(state, { op: 'read' }, { ...runner, now: clock })
    assert.equal(outcome.status === 'refused' && outcome.reason, 'expired')
  }
  assert.equal(calls.length, 0)
})

test('never mutates the given state and returns frozen states', async () => {
  const { runner } = executor()
  const state = startDispatch('attempt-1', expiresAt)
  const snapshot = JSON.stringify(state)
  const outcome = await dispatch(state, { op: 'run', action: 2 }, runner)
  assert.equal(JSON.stringify(state), snapshot)
  assert.ok(Object.isFrozen(outcome.state) && Object.isFrozen(outcome.state.actions))
  assert.throws(() => Reflect.apply(Array.prototype.push, outcome.state.actions, [5]), TypeError)
})

test('a failed action stays spent but unobserved and cannot confirm', async () => {
  const failing = executor(true)
  const state = startDispatch('attempt-1', expiresAt)
  const outcome = await dispatch(state, { op: 'run', action: 1 }, failing.runner)
  assert.equal(outcome.status, 'failed')
  assert.deepEqual([outcome.state.actions, outcome.state.observed], [[1], []])
  const { calls, runner } = executor()
  const retry = await dispatch(outcome.state, { op: 'run', action: 1 }, runner)
  assert.equal(retry.status === 'refused' && retry.reason, 'repeated-action')
  const confirm = await dispatch(outcome.state, { op: 'read' }, runner)
  assert.equal(confirm.status === 'refused' && confirm.reason, 'nothing-observed')
  assert.equal(calls.length, 0)
})

test('a failed confirmation closes the attempt', async () => {
  const state = await afterRuns([1])
  const outcome = await dispatch(state, { op: 'read' }, executor(true).runner)
  assert.equal(outcome.state.confirmation, 'failed')
  const { calls, runner } = executor()
  const again = await dispatch(outcome.state, { op: 'run', action: 2 }, runner)
  assert.equal(again.status === 'refused' && again.reason, 'closed')
  assert.equal(calls.length, 0)
})

test('persists the reservation before executing and refuses if it fails', async () => {
  const { calls, runner } = executor()
  const saved: string[] = []
  const state = startDispatch('attempt-1', expiresAt)
  const persist = (reserved: State) => {
    saved.push(JSON.stringify({ reserved, calls: calls.length }))
  }
  await dispatch(state, { op: 'run', action: 4 }, { ...runner, persist })
  assert.deepEqual(JSON.parse(saved[0] ?? 'null'), {
    reserved: { attempt: 'attempt-1', expiresAt, actions: [4], observed: [], confirmation: 'open' },
    calls: 0,
  })
  const broken = () => {
    throw new Error('disk full')
  }
  const refused = await dispatch(state, { op: 'run', action: 5 }, { ...runner, persist: broken })
  assert.equal(refused.status === 'refused' && refused.reason, 'persist-failed')
  assert.equal(refused.state, state)
  assert.equal(calls.length, 1)
})

test('restores a persisted state of the same attempt only', async () => {
  const state = await afterRuns([1, 2])
  const stored: unknown = JSON.parse(JSON.stringify(state))
  const restored = restoreDispatch(stored, 'attempt-1')
  assert.deepEqual(restored, state)
  assert.equal(restoreDispatch(stored, 'attempt-2'), null)
  const { calls, runner } = executor()
  const third = await dispatch(restored ?? state, { op: 'run', action: 3 }, runner)
  assert.equal(third.status === 'refused' && third.reason, 'action-limit')
  assert.equal(calls.length, 0)
})

test('restores an interrupted confirmation as failed', () => {
  const stored = { attempt: 'a', expiresAt, actions: [1], observed: [1], confirmation: 'pending' }
  assert.equal(restoreDispatch(stored, 'a')?.confirmation, 'failed')
})

test('rejects corrupt or impossible persisted states', () => {
  const base = { attempt: 'a', expiresAt, actions: [1, 2], observed: [1], confirmation: 'open' }
  const corrupt: unknown[] = [
    null,
    [],
    { ...base, extra: true },
    { ...base, expiresAt: Number.POSITIVE_INFINITY },
    { ...base, actions: [1, 2, 3] },
    { ...base, actions: [1, 1] },
    { ...base, actions: [7], observed: [] },
    { ...base, observed: [3] },
    { ...base, confirmation: 'unknown' },
    { ...base, observed: [], confirmation: 'confirmed' },
  ]
  for (const raw of corrupt) assert.equal(restoreDispatch(raw, 'a'), null)
})

test('refuses to start an attempt without an opaque id or a finite expiry', () => {
  assert.throws(() => startDispatch('', expiresAt), /opaque attempt/)
  assert.throws(() => startDispatch('a b', expiresAt), /opaque attempt/)
  assert.throws(() => startDispatch('a', Number.NaN), /finite expiry/)
})
