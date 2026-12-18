import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createRehearsal,
  decide,
  parsePolicy,
  type QueueItem,
  recommendEvents,
  revertToRecommendations,
  runQueue,
  submit,
  summarize,
} from '../../src/modules/product/events.js'

const scope = { product: 'shop', version: '2.1.0' }

function event(id: string, sequence: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    kind: 'merge',
    sequence,
    change: 'change-' + id,
    reason: 'touches checkout totals',
    cost: 0.5,
    ...scope,
    ...extra,
  }
}

const policy = {
  ...scope,
  mission: 'mission-1',
  operation: 'lab-read',
  target: 'lab',
  grantedAt: 1_000,
  expiresAt: 5_000,
  budget: 2,
}

function task(id: string, extra: Record<string, unknown> = {}) {
  const base = { id, mission: 'mission-1', operation: 'lab-read', target: 'lab', cost: 1 }
  return { ...base, ...scope, ...extra }
}

function queued(id: string, extra: Record<string, unknown> = {}): QueueItem {
  return { type: 'task', task: task(id, extra) }
}

function ticking(start = 2_000, step = 10) {
  let current = start - step
  return () => (current += step)
}

test('one recommendation per valid change; duplicates, reordering and other products excluded', () => {
  const report = recommendEvents(
    [
      event('e1', 1, { kind: 'ticket' }),
      event('e1', 2),
      event('e2', 3, { change: 'change-e1' }),
      event('e3', 4, { kind: 'failure' }),
      event('e4', 2),
      event('e5', 5, { product: 'other' }),
      event('e6', 6, { version: '9.0.0' }),
      event('e7', 7),
    ],
    scope,
  )
  assert.deepEqual(
    report.recommendations.map((item) => [item.eventId, item.origin, item.execution]),
    [
      ['e1', 'ticket', 'none'],
      ['e3', 'failure', 'none'],
      ['e7', 'merge', 'none'],
    ],
  )
  assert.deepEqual(
    report.excluded.map((item) => [item.eventId, item.reason]),
    [
      ['e1', 'duplicate'],
      ['e2', 'duplicate'],
      ['e4', 'out-of-order'],
      ['e5', 'out-of-scope'],
      ['e6', 'out-of-scope'],
    ],
  )
  assert.deepEqual(report.actions, { recommended: 3, excluded: 5, triggered: 0, externalWrites: 0 })
  assert.equal(report.recommendations[0]?.reason, 'touches checkout totals')
  assert.equal(report.recommendations[0]?.cost, 0.5)
  assert.ok(Object.isFrozen(report.recommendations))
})

test('malformed events are excluded as invalid without breaking the batch', () => {
  const report = recommendEvents(
    [
      null,
      [],
      { id: 7 },
      event('k', 1, { kind: 'deploy' }),
      event('c', 2, { cost: -1 }),
      event('n', 3, { cost: Number.NaN }),
      event('s', 1.5),
      event('r', 4, { reason: '  ' }),
      event('ok', 5),
    ],
    scope,
  )
  assert.deepEqual(
    report.excluded.map((item) => [item.eventId, item.reason]),
    [
      [null, 'invalid'],
      [null, 'invalid'],
      [null, 'invalid'],
      ['k', 'invalid'],
      ['c', 'invalid'],
      ['n', 'invalid'],
      ['s', 'invalid'],
      ['r', 'invalid'],
    ],
  )
  assert.equal(report.actions.recommended, 1)
})

test('recommendation contract rejects non-array input and incomplete scope', () => {
  assert.throws(() => recommendEvents('e1', scope), TypeError)
  assert.throws(() => recommendEvents([], { product: 'shop' }), TypeError)
  assert.throws(() => recommendEvents([], null), TypeError)
})

test('policy accepts only an explicit lab-read grant with a valid window and budget', () => {
  assert.deepEqual(parsePolicy({ ...policy, extra: 'ignored' }), policy)
  for (const broken of [
    { operation: 'lab-write' },
    { operation: 'read' },
    { target: 'production' },
    { expiresAt: 1_000 },
    { grantedAt: -1 },
    { budget: Number.POSITIVE_INFINITY },
    { mission: '' },
    { product: undefined },
  ]) {
    assert.equal(parsePolicy({ ...policy, ...broken }), null, JSON.stringify(broken))
  }
  assert.equal(parsePolicy('lab-read'), null)
})

test('only the permitted task starts, exactly once, within the cumulative budget', () => {
  const state = runQueue(
    policy,
    [
      queued('t1'),
      queued('t1'),
      queued('t2', { operation: 'lab-write' }),
      queued('t3', { target: 'production' }),
      queued('t4', { mission: 'mission-2' }),
      queued('t5', { product: 'other' }),
      queued('t6', { version: '9.0.0' }),
      queued('t7', { cost: 1 }),
      queued('t8', { cost: 0.5 }),
      { type: 'task', task: { id: 'broken' } },
      { type: 'task', task: 42 },
    ],
    ticking(),
  )
  assert.deepEqual(
    state.history.map((entry) => [entry.taskId, entry.kind]),
    [
      ['t1', 'started'],
      ['t1', 'duplicate'],
      ['t2', 'not-permitted'],
      ['t3', 'not-permitted'],
      ['t4', 'out-of-scope'],
      ['t5', 'out-of-scope'],
      ['t6', 'out-of-scope'],
      ['t7', 'started'],
      ['t8', 'budget-exhausted'],
      ['broken', 'invalid-task'],
      [null, 'invalid-task'],
    ],
  )
  assert.equal(state.spent, 2)
  assert.deepEqual(state.started, ['t1', 't7'])
  assert.deepEqual(summarize(state).matrix, {
    started: 2,
    duplicate: 1,
    'not-permitted': 2,
    'out-of-scope': 3,
    'budget-exhausted': 1,
    'invalid-task': 2,
  })
})

test('missing, invalid, premature and expired permissions never start a task', () => {
  const empty = createRehearsal()
  assert.equal(decide(empty, undefined, task('a'), 2_000), 'no-policy')
  assert.equal(decide(empty, null, task('a'), 2_000), 'no-policy')
  const writable = { ...policy, operation: 'lab-write' }
  assert.equal(decide(empty, writable, task('a'), 2_000), 'invalid-policy')
  assert.equal(decide(empty, policy, task('a'), 999), 'not-yet-valid')
  assert.equal(decide(empty, policy, task('a'), 5_000), 'expired')
  assert.equal(decide(empty, policy, task('a'), null), 'clock-invalid')
  assert.equal(decide(empty, policy, task('a'), 4_999), 'started')
  const expired = runQueue(policy, [queued('a'), queued('b')], ticking(4_990, 10))
  assert.deepEqual(
    expired.history.map((entry) => entry.kind),
    ['started', 'expired'],
  )
  assert.equal(empty.history.length, 0)
})

test('over-budget task is denied and spends nothing; a task within the remainder may start', () => {
  const items = [queued('a'), queued('b', { cost: 0 })]
  const state = runQueue({ ...policy, budget: 0.5 }, items, ticking())
  assert.deepEqual(
    state.history.map((entry) => entry.kind),
    ['budget-exhausted', 'started'],
  )
  assert.equal(state.spent, 0)
})

test('shutdown during the queue blocks every later start and is logged', () => {
  const state = runQueue(
    policy,
    [queued('a'), { type: 'shutdown', reason: 'operator stop' }, queued('b'), queued('c')],
    ticking(),
  )
  assert.deepEqual(
    state.history.map((entry) => [entry.taskId, entry.kind]),
    [
      ['a', 'started'],
      [null, 'shutdown'],
      ['b', 'shut-down'],
      ['c', 'shut-down'],
    ],
  )
  assert.equal(state.shutdown, true)
  const summary = summarize(state)
  assert.equal(summary.started, 1)
  assert.deepEqual(
    summary.interruptions.map((entry) => [entry.kind, entry.note, entry.at]),
    [['shutdown', 'operator stop', 2_010]],
  )
  assert.equal(summary.triggered, 0)
  assert.equal(summary.externalWrites, 0)
})

test('shutdown without a readable reason is still honored', () => {
  const state = submit(createRehearsal(), policy, { type: 'shutdown', reason: '' }, ticking())
  assert.equal(state.history[0]?.note, 'unspecified')
  assert.equal(decide(state, policy, task('x'), 2_000), 'shut-down')
})

test('reverting to recommendations preserves history and refuses new starts', () => {
  const clock = ticking()
  const before = runQueue(policy, [queued('a')], clock)
  const reverted = revertToRecommendations(before, clock)
  assert.equal(reverted.mode, 'recommend')
  assert.deepEqual(reverted.history.slice(0, before.history.length), before.history)
  assert.equal(reverted.history.at(-1)?.kind, 'reverted')
  const after = runQueue(policy, [queued('b')], clock, reverted)
  assert.equal(after.history.at(-1)?.kind, 'recommend-only')
  assert.deepEqual(after.started, ['a'])
  assert.equal(before.history.length, 1)
  assert.ok(Object.isFrozen(after.history))
  assert.deepEqual(
    summarize(after).interruptions.map((entry) => entry.kind),
    ['reverted'],
  )
})

test('broken, invalid or regressing clocks deny the start', () => {
  const throwing = () => {
    throw new Error('clock down')
  }
  const fractional = () => 2_000.5
  let calls = 0
  const regressing = () => (calls++ === 0 ? 3_000 : 2_000)
  for (const clock of [throwing, fractional]) {
    const state = submit(createRehearsal(), policy, queued('a'), clock)
    assert.equal(state.history[0]?.kind, 'clock-invalid')
    assert.equal(state.spent, 0)
  }
  const state = runQueue(policy, [queued('a'), queued('b')], regressing)
  assert.deepEqual(
    state.history.map((entry) => [entry.kind, entry.at]),
    [
      ['started', 3_000],
      ['clock-invalid', null],
    ],
  )
})
