import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { EffectEvent, EffectRule, EffectSnapshot } from '../../src/modules/lifecycle/effect.js'
import { assessEffect, parseEffectRule } from '../../src/modules/lifecycle/effect.js'

const operation = 'op-2'
const rule: EffectRule = {
  source: 'observer-a',
  target: 'subject.target',
  from: 'initial',
  to: 'final',
  protected: ['subject.guard', 'subject.other'],
}
const initialStates = {
  'subject.target': 'initial',
  'subject.guard': 'kept',
  'subject.other': 'steady',
}
const done = { 'subject.target': 'final' }

function event(key: string, before: string, after: string, by = operation): EffectEvent {
  return { key, before, after, operation: by }
}

const created = event('subject.target', 'draft', 'initial', 'op-1')
const guarded = event('subject.guard', 'unset', 'kept', 'op-1')
const history = [created, guarded]
const move = event('subject.target', 'initial', 'final')

function snapshot(
  states: Record<string, string>,
  events: EffectEvent[],
  source = 'observer-a',
): EffectSnapshot {
  return {
    source,
    states: Object.entries(states).map(([key, value]) => ({ key, value })),
    events,
  }
}

function after(appended: EffectEvent[], changes: Record<string, string> = {}): EffectSnapshot {
  return snapshot({ ...initialStates, ...changes }, [...history, ...appended])
}

const before = snapshot(initialStates, history)
const moved = after([move], done)

function assess(next: unknown, previous: unknown = before, by: string = operation) {
  return assessEffect(rule, by, previous, next)
}

function rejectsRule(value: unknown, field: string, marker?: string) {
  assert.throws(
    () => parseEffectRule(value),
    (error: unknown) =>
      error instanceof Error &&
      error.message === `Invalid effect rule: ${field}` &&
      (marker === undefined || !error.message.includes(marker)),
  )
}

test('parseEffectRule returns a detached copy of a valid rule', () => {
  const input = structuredClone(rule)
  const parsed = parseEffectRule(input)
  assert.deepEqual(parsed, rule)
  input.protected.push('subject.late')
  assert.deepEqual(parsed.protected, rule.protected)
  assert.deepEqual(parseEffectRule({ ...rule, protected: [] }).protected, [])
  assert.equal(parseEffectRule({ ...rule, from: '', to: 'set' }).from, '')
})

test('parseEffectRule rejects malformed shapes', () => {
  for (const value of [null, undefined, 'rule', 1, [], [rule], new Map()]) {
    rejectsRule(value, 'shape')
  }
  const partial = { source: rule.source, target: rule.target, from: rule.from, to: rule.to }
  rejectsRule(partial, 'shape')
  rejectsRule({ ...rule, extra: true }, 'shape')
  rejectsRule(Object.assign(Object.create({ inherited: true }) as object, rule), 'shape')
  rejectsRule({ ...rule, [Symbol('hidden')]: 1 }, 'shape')
  const accessor = { ...rule }
  Object.defineProperty(accessor, 'target', { get: () => 'subject.target', enumerable: true })
  rejectsRule(accessor, 'shape')
})

test('parseEffectRule rejects invalid fields without echoing their values', () => {
  const marker = 'MARKER-VALUE'
  rejectsRule({ ...rule, source: '' }, 'source')
  rejectsRule({ ...rule, source: 7 }, 'source')
  rejectsRule({ ...rule, target: ` ${marker}` }, 'target', marker)
  rejectsRule({ ...rule, target: `${marker}\n` }, 'target', marker)
  rejectsRule({ ...rule, target: 'x'.repeat(513) }, 'target')
  rejectsRule({ ...rule, from: null }, 'from')
  rejectsRule({ ...rule, from: 'x'.repeat(513) }, 'from')
  rejectsRule({ ...rule, to: rule.from }, 'to')
  rejectsRule({ ...rule, to: 1 }, 'to')
  rejectsRule({ ...rule, protected: 'subject.guard' }, 'protected')
  rejectsRule({ ...rule, protected: [rule.target] }, 'protected')
  rejectsRule({ ...rule, protected: ['subject.guard', 'subject.guard'] }, 'protected')
  rejectsRule({ ...rule, protected: ['subject.guard', 3] }, 'protected')
  rejectsRule({ ...rule, protected: [marker, ''] }, 'protected', marker)
  rejectsRule({ ...rule, protected: new Array<string>(2) }, 'protected')
  const oversized = Array.from({ length: 10_001 }, (_, index) => `key-${index}`)
  rejectsRule({ ...rule, protected: oversized }, 'protected')
})

test('assessEffect supports the expected transition', () => {
  assert.equal(assess(moved), 'supported')
})

test('assessEffect supports intermediate target states and redundant writes', () => {
  const steps = [
    event('subject.guard', 'kept', 'kept'),
    event('subject.target', 'initial', 'working'),
    event('subject.target', 'working', 'final'),
    event('subject.target', 'final', 'final'),
    event('subject.other', 'steady', 'steady'),
  ]
  assert.equal(assess(after(steps, done)), 'supported')
})

test('assessEffect supports a rule without protected subjects', () => {
  const bare: EffectRule = { ...rule, protected: [] }
  const start = snapshot({ 'subject.target': 'initial' }, [])
  const end = snapshot(done, [move])
  assert.equal(assessEffect(bare, operation, start, end), 'supported')
})

test('assessEffect reports a target that does not reach the final state', () => {
  const elsewhere = event('subject.target', 'initial', 'other')
  assert.equal(assess(after([elsewhere], { 'subject.target': 'other' })), 'violated')
  const reverted = [move, event('subject.target', 'final', 'initial')]
  assert.equal(assess(after(reverted)), 'violated')
  const redundantOnly = [event('subject.target', 'initial', 'initial')]
  assert.equal(assess(after(redundantOnly)), 'violated')
})

test('assessEffect reports persistent and transient protected changes', () => {
  const persistent = [move, event('subject.guard', 'kept', 'lost')]
  assert.equal(assess(after(persistent, { ...done, 'subject.guard': 'lost' })), 'violated')
  const transient = [
    event('subject.other', 'steady', 'moving'),
    move,
    event('subject.other', 'moving', 'steady'),
  ]
  assert.equal(assess(after(transient, done)), 'violated')
})

test('assessEffect is unknown without fresh evidence of the operation', () => {
  assert.equal(assess(before), 'unknown')
  assert.equal(assess(after([], done)), 'unknown')
  assert.equal(assess(snapshot(initialStates, [guarded])), 'unknown')
})

test('assessEffect is unknown when the operation is not unique to the attempt', () => {
  const reused = [...history, event('subject.other', 'steady', 'steady')]
  const previous = snapshot(initialStates, reused)
  const next = snapshot({ ...initialStates, ...done }, [...reused, move])
  assert.equal(assess(next, previous), 'unknown')
})

test('assessEffect is unknown when another operation appended events', () => {
  const foreignTarget = event('subject.target', 'initial', 'final', 'op-other')
  assert.equal(assess(after([foreignTarget], done)), 'unknown')
  const mixed = [move, event('subject.guard', 'kept', 'kept', 'op-other')]
  assert.equal(assess(after(mixed, done)), 'unknown')
  const foreignGuard = [move, event('subject.guard', 'kept', 'lost', 'op-other')]
  assert.equal(assess(after(foreignGuard, { ...done, 'subject.guard': 'lost' })), 'unknown')
})

test('assessEffect is unknown when the earlier history was rewritten', () => {
  const finalStates = { ...initialStates, ...done }
  const rewritten = [{ ...created, operation: 'op-rewritten' }, guarded, move]
  assert.equal(assess(snapshot(finalStates, rewritten)), 'unknown')
  assert.equal(assess(snapshot(finalStates, [guarded, created, move])), 'unknown')
})

test('assessEffect is unknown when snapshots come from another source', () => {
  assert.equal(assess({ ...moved, source: 'observer-b' }), 'unknown')
  assert.equal(assess(moved, { ...before, source: 'observer-b' }), 'unknown')
  const otherRule = { ...rule, source: 'observer-b' }
  assert.equal(assessEffect(otherRule, operation, before, moved), 'unknown')
})

test('assessEffect is unknown when a projection is incomplete or ambiguous', () => {
  const missing = { ...moved, states: moved.states.filter(({ key }) => key !== 'subject.other') }
  assert.equal(assess(missing), 'unknown')
  assert.equal(assess(moved, { ...before, states: before.states.slice(1) }), 'unknown')
  const repeated = { key: 'subject.guard', value: 'kept' }
  assert.equal(assess({ ...moved, states: [...moved.states, repeated] }), 'unknown')
  const extra = { key: 'subject.extra', value: 'x' }
  assert.equal(assess({ ...moved, states: [...moved.states, extra] }), 'unknown')
  const undeclared = event('subject.extra', 'a', 'b')
  assert.equal(assess(after([move, undeclared], done)), 'unknown')
})

test('assessEffect is unknown when replay does not reproduce the final state', () => {
  const gap = event('subject.target', 'elsewhere', 'final')
  assert.equal(assess(after([gap], done)), 'unknown')
  assert.equal(assess(after([move])), 'unknown')
  assert.equal(assess(after([move], { ...done, 'subject.guard': 'lost' })), 'unknown')
})

test('assessEffect is unknown when a snapshot history disagrees with its states', () => {
  const broken = snapshot(initialStates, [
    event('subject.guard', 'unset', 'other', 'op-1'),
    event('subject.guard', 'unset', 'kept', 'op-1'),
  ])
  const next = snapshot({ ...initialStates, ...done }, [...broken.events, move])
  assert.equal(assess(next, broken), 'unknown')
  const staleStates = { ...initialStates, 'subject.guard': 'stale' }
  const stale = snapshot(staleStates, history)
  const staleNext = snapshot({ ...staleStates, ...done }, [...history, move])
  assert.equal(assess(staleNext, stale), 'unknown')
})

test('assessEffect is unknown when the target does not start at the expected state', () => {
  const detour = event('subject.target', 'initial', 'other', 'op-1')
  const start = snapshot({ ...initialStates, 'subject.target': 'other' }, [...history, detour])
  const resume = event('subject.target', 'other', 'final')
  const next = snapshot({ ...initialStates, ...done }, [...history, detour, resume])
  assert.equal(assess(next, start), 'unknown')
})

test('assessEffect prefers unknown over violated when evidence is inconsistent', () => {
  const lost = [move, event('subject.guard', 'kept', 'lost')]
  assert.equal(assess(after(lost, done)), 'unknown')
})

test('assessEffect is unknown for malformed snapshots', () => {
  const malformed: unknown[] = [
    null,
    undefined,
    'snapshot',
    [],
    { ...moved, extra: 1 },
    { source: moved.source, states: moved.states },
    { ...moved, states: 'none' },
    { ...moved, events: {} },
    { ...moved, source: ' observer-a' },
    { ...moved, states: [...moved.states.slice(1), { key: 'subject.target', value: 1 }] },
    { ...moved, states: [...moved.states.slice(1), { key: 'subject.target' }] },
    { ...moved, events: [...history, { ...move, operation: '' }] },
    { ...moved, events: [...history, { ...move, at: 1 }] },
    { ...moved, events: [...history, { ...move, after: 'x'.repeat(513) }] },
    { ...moved, events: [...history, null] },
  ]
  for (const value of malformed) assert.equal(assess(value), 'unknown')
  assert.equal(assess(moved, { ...before, events: null }), 'unknown')
})

test('assessEffect is unknown for sparse, oversized or hostile input', () => {
  const holes = new Array<EffectEvent>(3)
  holes[1] = guarded
  holes[2] = move
  assert.equal(assess({ ...moved, events: holes }), 'unknown')
  const filler = Array.from({ length: 10_001 }, () => event('subject.guard', 'kept', 'kept'))
  assert.equal(assess(after([move, ...filler], done)), 'unknown')
  const hostile = new Proxy(moved, {
    ownKeys() {
      throw new Error('hostile')
    },
  })
  assert.equal(assess(hostile), 'unknown')
  const accessor = { ...moved }
  Object.defineProperty(accessor, 'source', { get: () => 'observer-a', enumerable: true })
  assert.equal(assess(accessor), 'unknown')
})

test('assessEffect is unknown for an invalid operation or rule instead of throwing', () => {
  for (const by of ['', ' op-2', 'op-2 ', 'x'.repeat(513)]) {
    assert.equal(assess(moved, before, by), 'unknown')
  }
  assert.equal(assessEffect(rule, 2 as unknown as string, before, moved), 'unknown')
  const invalid = { ...rule, to: rule.from }
  assert.equal(assessEffect(invalid, operation, before, moved), 'unknown')
  assert.equal(assessEffect(null as unknown as EffectRule, operation, before, moved), 'unknown')
})

test('assessEffect leaves its inputs untouched and is deterministic', () => {
  const frozenBefore = structuredClone(before)
  const frozenAfter = structuredClone(moved)
  for (const value of [frozenBefore, frozenAfter]) {
    Object.freeze(value.states)
    Object.freeze(value.events)
    Object.freeze(value)
  }
  const copy = structuredClone(frozenAfter)
  assert.equal(assess(frozenAfter, frozenBefore), 'supported')
  assert.equal(assess(frozenAfter, frozenBefore), 'supported')
  assert.deepEqual(frozenAfter, copy)
})
