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
  const base = { id, eventId: 'e1', mission: 'mission-1', operation: 'lab-read', target: 'lab' }
  return { ...base, cost: 1, ...scope, ...extra }
}

function queued(id: string, extra: Record<string, unknown> = {}): QueueItem {
  return { type: 'task', task: task(id, extra) }
}

function ticking(start = 2_000, step = 10) {
  let current = start - step
  return () => (current += step)
}

/** Phase B output that every rehearsal must start from. */
const phaseB = recommendEvents([event('e1', 1)], scope)

function rehearsal() {
  return createRehearsal(phaseB)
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

test('equal sequence is out of order and change text is compared exactly', () => {
  const report = recommendEvents(
    [
      event('a', 1),
      event('b', 1),
      event('c', 2, { change: 'Change-X' }),
      event('d', 3, { change: ' change-x ' }),
    ],
    scope,
  )
  assert.deepEqual(
    report.excluded.map((item) => [item.eventId, item.reason]),
    [['b', 'out-of-order']],
  )
  assert.deepEqual(
    report.recommendations.map((item) => item.eventId),
    ['a', 'c', 'd'],
  )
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
    rehearsal(),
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
  const empty = rehearsal()
  assert.equal(decide(empty, undefined, task('a'), 2_000), 'no-policy')
  assert.equal(decide(empty, null, task('a'), 2_000), 'no-policy')
  const writable = { ...policy, operation: 'lab-write' }
  assert.equal(decide(empty, writable, task('a'), 2_000), 'invalid-policy')
  assert.equal(decide(empty, policy, task('a'), 999), 'not-yet-valid')
  assert.equal(decide(empty, policy, task('a'), 5_000), 'expired')
  assert.equal(decide(empty, policy, task('a'), null), 'clock-invalid')
  assert.equal(decide(empty, policy, task('a'), 4_999), 'started')
  const expired = runQueue(policy, [queued('a'), queued('b')], ticking(4_990, 10), rehearsal())
  assert.deepEqual(
    expired.history.map((entry) => entry.kind),
    ['started', 'expired'],
  )
  assert.equal(empty.history.length, 0)
})

test('policy is judged before the clock and the task, as documented', () => {
  const state = rehearsal()
  const writable = { ...policy, operation: 'lab-write' }
  assert.equal(decide(state, writable, { id: 'x' }, 2_000), 'invalid-policy')
  assert.equal(decide(state, writable, { id: 'x' }, null), 'invalid-policy')
  assert.equal(decide(state, policy, { id: 'x' }, null), 'clock-invalid')
  assert.equal(decide(state, policy, { id: 'x' }, 2_000), 'invalid-task')
  assert.equal(decide(state, null, { id: 'x' }, null), 'no-policy')
})

test('queue reports invalid and premature policies and starts nothing', () => {
  const invalid = runQueue({ ...policy, budget: -1 }, [queued('a')], ticking(), rehearsal())
  const early = runQueue(policy, [queued('a')], ticking(500), rehearsal())
  assert.equal(invalid.history[0]?.kind, 'invalid-policy')
  assert.equal(early.history[0]?.kind, 'not-yet-valid')
  assert.deepEqual([invalid.spent, early.spent, invalid.started, early.started], [0, 0, [], []])
})

test('rehearsal starts only after phase B and only for recommended events', () => {
  assert.throws(() => createRehearsal(undefined), TypeError)
  assert.throws(() => createRehearsal({ ...phaseB }), TypeError)
  assert.throws(() => createRehearsal({ recommendations: [{ eventId: 'e1' }] }), TypeError)
  const items = [queued('a', { eventId: 'e9' }), queued('b', { eventId: undefined }), queued('c')]
  const state = runQueue(policy, items, ticking(), rehearsal())
  assert.deepEqual(
    state.history.map((entry) => [entry.taskId, entry.kind]),
    [
      ['a', 'not-recommended'],
      ['b', 'invalid-task'],
      ['c', 'started'],
    ],
  )
  const otherPolicy = { ...policy, product: 'other' }
  const otherTask = queued('d', { product: 'other' })
  const crossed = runQueue(otherPolicy, [otherTask], ticking(), rehearsal())
  assert.equal(crossed.history[0]?.kind, 'out-of-scope')
  const none = createRehearsal(recommendEvents([], scope))
  assert.equal(decide(none, policy, task('e'), 2_000), 'not-recommended')
})

test('forged or tampered states are rejected', () => {
  const forged = { ...rehearsal(), spent: -100 }
  assert.equal(decide(forged, policy, task('a'), 2_000), 'invalid-state')
  assert.throws(() => runQueue(policy, [queued('a')], ticking(), forged), TypeError)
  assert.throws(() => submit(forged, policy, queued('a'), ticking()), TypeError)
  assert.throws(() => revertToRecommendations(forged, ticking()), TypeError)
  assert.throws(() => summarize(forged), TypeError)
})

test('decimal costs are summed in exact units', () => {
  const items = [
    queued('a', { cost: 0.1 }),
    queued('b', { cost: 0.2 }),
    queued('c', { cost: 0.01 }),
  ]
  const state = runQueue({ ...policy, budget: 0.3 }, items, ticking(), zeroEstimate())
  assert.deepEqual(
    state.history.map((entry) => entry.kind),
    ['started', 'started', 'budget-exhausted'],
  )
  assert.equal(state.spent, 0.3)
})

test('malformed queue items are classified at runtime without throwing', () => {
  const items: unknown[] = [null, 42, { type: 'x' }, { type: 'task' }, { type: 'task', task: null }]
  const state = runQueue(policy, items, ticking(), rehearsal())
  assert.deepEqual(
    state.history.map((entry) => [entry.taskId, entry.kind]),
    Array.from({ length: 5 }, () => [null, 'invalid-task']),
  )
  assert.equal(state.spent, 0)
  assert.throws(() => runQueue(policy, 'items', ticking(), rehearsal()), TypeError)
})

test('over-budget task is denied and spends nothing; a task within the remainder may start', () => {
  const items = [queued('a'), queued('b', { cost: 0 })]
  const state = runQueue({ ...policy, budget: 0.5 }, items, ticking(), zeroEstimate())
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
    rehearsal(),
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
  const state = submit(rehearsal(), policy, { type: 'shutdown', reason: '' }, ticking())
  assert.equal(state.history[0]?.note, 'unspecified')
  assert.equal(decide(state, policy, task('x'), 2_000), 'shut-down')
})

test('reverting to recommendations preserves history and refuses new starts', () => {
  const clock = ticking()
  const before = runQueue(policy, [queued('a')], clock, rehearsal())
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

test('shutdown after revert is logged and keeps the rehearsal in recommendations', () => {
  const clock = ticking()
  const reverted = revertToRecommendations(rehearsal(), clock)
  const items = [{ type: 'shutdown', reason: 'late stop' }, queued('a')]
  const state = runQueue(policy, items, clock, reverted)
  assert.deepEqual(
    state.history.map((entry) => entry.kind),
    ['reverted', 'shutdown', 'recommend-only'],
  )
  assert.equal(state.mode, 'recommend')
  assert.deepEqual(state.started, [])
})

test('broken, invalid or regressing clocks deny the start', () => {
  const throwing = () => {
    throw new Error('clock down')
  }
  const fractional = () => 2_000.5
  const negative = () => -1
  let calls = 0
  const regressing = () => (calls++ === 0 ? 3_000 : 2_000)
  for (const clock of [throwing, fractional, negative]) {
    const state = submit(rehearsal(), policy, queued('a'), clock)
    assert.equal(state.history[0]?.kind, 'clock-invalid')
    assert.equal(state.spent, 0)
  }
  const state = runQueue(policy, [queued('a'), queued('b')], regressing, rehearsal())
  assert.deepEqual(
    state.history.map((entry) => [entry.kind, entry.at]),
    [
      ['started', 3_000],
      ['clock-invalid', null],
    ],
  )
})

test('no callback other than the injected clock runs, once per item', () => {
  let executed = 0
  const run = () => {
    executed += 1
  }
  const events = recommendEvents([event('e1', 1, { run, execute: run })], scope)
  let ticks = 0
  const base = ticking()
  const clock = () => {
    ticks += 1
    return base()
  }
  const items = [
    queued('a', { run, start: run }),
    { type: 'shutdown', reason: 'stop', run },
    queued('b', { run }),
  ]
  const state = runQueue(policy, items, clock, createRehearsal(events))
  const reverted = revertToRecommendations(state, clock)
  assert.equal(executed, 0)
  assert.equal(ticks, 4)
  assert.deepEqual(reverted.started, ['a'])
  assert.equal(Object.hasOwn(events.recommendations[0] ?? {}, 'run'), false)
})

test('an old state cannot fork a queue or resume it after shutdown or reversion', () => {
  const start = rehearsal()
  const next = submit(start, policy, queued('a'), ticking())
  assert.throws(() => submit(start, policy, queued('b'), ticking()), TypeError)
  const stopped = submit(next, policy, { type: 'shutdown', reason: 'pause' }, ticking())
  assert.throws(() => submit(next, policy, queued('b'), ticking()), TypeError)
  revertToRecommendations(stopped, ticking())
  assert.throws(() => submit(stopped, policy, queued('b'), ticking()), TypeError)
})
test('the task cost is read once before authorization and accounting', () => {
  let reads = 0
  const changing = {
    ...task('a'),
    get cost() {
      reads++
      return reads === 1 ? 1 : 999
    },
  }
  const result = submit(rehearsal(), policy, { type: 'task', task: changing }, ticking())
  assert.equal(result.spent, 1)
  assert.equal(reads, 1)
})

test('the first start binds the budget and mission for the rest of the rehearsal', () => {
  const state = submit(rehearsal(), policy, queued('first'), ticking())
  const next = submit(state, { ...policy, budget: 100 }, queued('second'), ticking())
  assert.equal(next.history.at(-1)?.kind, 'invalid-policy')
  assert.equal(next.spent, 1)
})
test('an unreadable task cannot discard previous queue entries', () => {
  const bad = {
    get type() {
      throw new Error('malformed')
    },
  }
  const state = runQueue(policy, [queued('first'), bad, queued('last')], ticking(), rehearsal())
  assert.deepEqual(state.started, ['first', 'last'])
  assert.equal(state.history[1]?.kind, 'invalid-task')
})

test('shutdown still wins when the reason and grant cannot be read', () => {
  const unreadable = {
    get mission() {
      throw new Error('policy')
    },
  }
  const stop = {
    type: 'shutdown',
    get reason() {
      throw new Error('reason')
    },
  }
  const stopped = submit(rehearsal(), unreadable, stop, ticking())
  assert.ok(stopped.shutdown)
  const result = submit(stopped, policy, queued('later'), ticking())
  assert.equal(result.history.at(-1)?.kind, 'shut-down')
  assert.equal(
    submit(rehearsal(), unreadable, queued('a'), ticking()).history[0]?.kind,
    'invalid-policy',
  )
})

test('a task cannot understate the cost of a recommendation by changing its id', () => {
  const queue = Array.from({ length: 100 }, (_, i) => queued('task-' + i, { cost: 0 }))
  const state = runQueue(policy, queue, ticking(), rehearsal())
  assert.equal(state.started.length, 4)
  assert.equal(state.spent, 2)
  assert.equal(summarize(state).matrix['budget-exhausted'], 96)
  const denied = runQueue(
    { ...policy, budget: 0 },
    [queued('free', { cost: 0 })],
    ticking(),
    rehearsal(),
  )
  assert.deepEqual(denied.started, [])
  assert.equal(denied.history[0]?.kind, 'budget-exhausted')
})

function zeroEstimate() {
  return createRehearsal(recommendEvents([event('e1', 1, { cost: 0 })], scope))
}
