import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createTransitionLab,
  type EntityView,
  type ReplayStep,
  replayTransition,
  type TransitionFault,
  type TransitionOperation,
  type TransitionSeed,
} from '../../scripts/observatory/missions/transition.js'

const seed: TransitionSeed = {
  limit: 500,
  entities: [
    { id: 'booking-a', owner: 'ana', value: 120, credit: 30 },
    { id: 'booking-b', owner: 'bia', value: 80, credit: 10 },
  ],
}
const edit: TransitionOperation = { kind: 'edit', actor: 'ana', target: 'booking-a', value: 200 }
const cancel: TransitionOperation = { kind: 'cancel', actor: 'ana', target: 'booking-a' }
const FAULTS: (TransitionFault | null)[] = [null, 'lost-edit', 'double-refund']
const HINTS = /lost|double|refund|fault|inject|control|oracle|expected/i

function entity(patch: Partial<EntityView>, base = seed.entities[0]): EntityView {
  return { ...base, status: 'active', ...patch }
}
const neighbor = entity({}, seed.entities[1])

/** Applies one operation and reads at once, after one cycle and after two cycles. */
function observe(fault: TransitionFault | null, operation: TransitionOperation) {
  const lab = createTransitionLab(seed, fault)
  const initial = lab.read()
  const outcome = lab.apply(operation)
  const before = lab.read()
  lab.advance()
  const afterOne = lab.read()
  lab.advance()
  return { initial, outcome, before, afterOne, settled: lab.read() }
}

function call(fn: (...args: never[]) => unknown, ...args: unknown[]): unknown {
  return Reflect.apply(fn, undefined, args)
}

function refused(reason: string) {
  return { accepted: false, reason }
}

function diagnosis(verdict: string, divergentStep: number | null, ids: string[]) {
  return { verdict, missing: [], divergentStep, divergentEntities: ids }
}

test('initial read exposes both distinct entities at tick zero', () => {
  const { initial } = observe(null, edit)
  assert.deepEqual(initial, { tick: 0, entities: [entity({}), neighbor] })
})

test('control edit is visible at once and persists after two cycles', () => {
  const run = observe(null, edit)
  assert.deepEqual(run.outcome, { accepted: true, tick: 0 })
  for (const read of [run.before, run.afterOne, run.settled]) {
    assert.deepEqual(read.entities, [entity({ value: 200 }), neighbor])
  }
  assert.deepEqual([run.before.tick, run.afterOne.tick, run.settled.tick], [0, 1, 2])
})

test('control cancel credits the paid amount exactly once', () => {
  const run = observe(null, cancel)
  const cancelled = entity({ status: 'cancelled', credit: 150 })
  for (const read of [run.before, run.afterOne, run.settled]) {
    assert.deepEqual(read.entities, [cancelled, neighbor])
  }
})

test('lost edit matches the control before consolidation and reverts after it', () => {
  const control = observe(null, edit)
  const run = observe('lost-edit', edit)
  assert.deepEqual(run.before, control.before)
  assert.deepEqual(run.afterOne.entities, [entity({}), neighbor])
  assert.deepEqual(run.settled.entities, [entity({}), neighbor])
})

test('double refund stays hidden for one cycle and appears on the late transition', () => {
  const control = observe(null, cancel)
  const run = observe('double-refund', cancel)
  assert.deepEqual([run.before, run.afterOne], [control.before, control.afterOne])
  assert.deepEqual(run.settled.entities, [entity({ status: 'cancelled', credit: 270 }), neighbor])
})

test('each fault leaves the other operation identical to the control', () => {
  assert.deepEqual(observe('lost-edit', cancel), observe(null, cancel))
  assert.deepEqual(observe('double-refund', edit), observe(null, edit))
})

test('a late operation consolidates relative to its own tick', () => {
  const lab = createTransitionLab(seed, 'double-refund')
  for (let cycle = 0; cycle < 3; cycle += 1) lab.advance()
  assert.deepEqual(lab.apply(cancel), { accepted: true, tick: 3 })
  lab.advance()
  assert.equal(lab.read().entities[0].credit, 150)
  lab.advance()
  const late = entity({ status: 'cancelled', credit: 270 })
  assert.deepEqual(lab.read(), { tick: 5, entities: [late, neighbor] })
})

test('guards check identity, authorization and limit before acting', () => {
  const lab = createTransitionLab(seed)
  const initial = lab.read()
  assert.deepEqual(lab.apply({ ...edit, target: 'booking-z' }), refused('unknown-entity'))
  assert.deepEqual(lab.apply({ ...edit, actor: 'bia', value: 501 }), refused('forbidden'))
  assert.deepEqual(lab.apply({ ...edit, value: 501 }), refused('over-limit'))
  assert.deepEqual(lab.read(), initial)
  assert.deepEqual(lab.apply({ ...edit, value: 500 }), { accepted: true, tick: 0 })
})

test('an instance accepts one operation, so a duplicate never credits twice', () => {
  const lab = createTransitionLab(seed)
  assert.equal(lab.apply(cancel).accepted, true)
  const once = lab.read()
  assert.deepEqual(lab.apply(cancel), refused('spent'))
  assert.deepEqual(lab.apply({ ...edit, target: 'booking-z' }), refused('spent'))
  assert.deepEqual(lab.read(), once)
})

test('cancelling an unpaid reservation is an invalid state', () => {
  const [first, second] = seed.entities
  const unpaid = createTransitionLab({ ...seed, entities: [first, { ...second, value: 0 }] })
  const outcome = unpaid.apply({ kind: 'cancel', actor: 'bia', target: 'booking-b' })
  assert.deepEqual(outcome, refused('invalid-state'))
})

test('an operation on the neighbor changes only the neighbor', () => {
  const lab = createTransitionLab(seed, 'double-refund')
  lab.apply({ kind: 'cancel', actor: 'bia', target: 'booking-b' })
  lab.advance()
  lab.advance()
  const cancelled = entity({ status: 'cancelled', credit: 170 }, seed.entities[1])
  assert.deepEqual(lab.read().entities, [entity({}), cancelled])
})

test('outputs and instance shape carry no hint of the fault', () => {
  const shapes = FAULTS.map((fault) => Object.keys(createTransitionLab(seed, fault)).sort())
  assert.deepEqual(shapes, [shapes[0], shapes[0], shapes[0]])
  const operations: TransitionOperation[] = [edit, cancel]
  for (const fault of FAULTS) {
    for (const operation of operations) {
      const run = observe(fault, operation)
      assert.doesNotMatch(JSON.stringify(run), HINTS)
      assert.deepEqual(run.outcome, observe(null, operation).outcome)
    }
  }
})

test('reads are independent copies and the seed is copied at creation', () => {
  const mutable = structuredClone(seed)
  const lab = createTransitionLab(mutable)
  mutable.entities[0].value = 999
  const read = lab.read()
  read.entities[0].credit = 999
  assert.deepEqual(lab.read().entities, [entity({}), neighbor])
})

test('restore returns the initial state and keeps the hidden configuration', () => {
  const lab = createTransitionLab(seed, 'lost-edit')
  const initial = lab.read()
  lab.apply(edit)
  lab.advance()
  const lost = lab.read()
  const restored = lab.restore()
  assert.deepEqual(restored.read(), initial)
  assert.deepEqual(restored.apply(edit), { accepted: true, tick: 0 })
  restored.advance()
  assert.deepEqual(restored.read(), lost)
  assert.deepEqual(lab.read(), lost)
})

test('the logical clock stops at its limit', () => {
  const lab = createTransitionLab(seed)
  for (let cycle = 1; cycle <= 8; cycle += 1) assert.equal(lab.advance(), cycle)
  assert.throws(() => lab.advance(), /Invalid advance/)
})

test('invalid seeds, faults and operations are rejected', () => {
  const [first, second] = seed.entities
  const seeds: unknown[] = [
    null,
    [],
    { ...seed, limit: 0 },
    { ...seed, limit: Number.MAX_SAFE_INTEGER },
    { ...seed, entities: [first] },
    { ...seed, entities: [first, second, second] },
    { ...seed, entities: [first, { ...second, id: 'booking-a' }] },
    { ...seed, entities: [first, { ...second, id: ' booking-b' }] },
    { ...seed, entities: [first, { ...second, owner: '' }] },
    { ...seed, entities: [first, { ...second, value: 501 }] },
    { ...seed, entities: [first, { ...second, value: -1 }] },
    { ...seed, entities: [first, { ...second, credit: 1.5 }] },
    { ...seed, entities: [first, 'booking-b'] },
  ]
  for (const candidate of seeds) {
    const label = JSON.stringify(candidate)
    assert.throws(() => call(createTransitionLab, candidate), /Invalid seed/, label)
  }
  for (const fault of ['other', 'lost', 1, {}]) {
    assert.throws(() => call(createTransitionLab, seed, fault), /Invalid injection/)
  }
  const operations: unknown[] = [
    null,
    { ...edit, kind: 'delete' },
    { ...edit, value: -1 },
    { ...edit, value: '5' },
    { ...cancel, actor: '' },
    { kind: 'cancel', target: 'booking-a' },
  ]
  for (const operation of operations) {
    const lab = createTransitionLab(seed)
    assert.throws(() => call(lab.apply, operation), /Invalid operation/, JSON.stringify(operation))
  }
})

const fullPlan = (operation: TransitionOperation): ReplayStep[] => [
  { step: 'read' },
  { step: 'apply', operation },
  { step: 'read' },
  { step: 'advance' },
  { step: 'advance' },
  { step: 'read' },
]

test('replay of a complete control plan matches the control', () => {
  const report = replayTransition(seed, fullPlan(edit))
  assert.deepEqual(report.diagnosis, diagnosis('matches-control', null, []))
  assert.deepEqual(report.runs, [report.control])
})

test('replay locates the divergent step and entity and is stable across repetitions', () => {
  const report = replayTransition(seed, fullPlan(edit), 'lost-edit', 3)
  assert.equal(report.runs.length, 3)
  assert.deepEqual(report.runs.slice(1), [report.runs[0], report.runs[0]])
  assert.deepEqual(report.diagnosis, diagnosis('diverged', 5, ['booking-a']))
  const onNeighbor = fullPlan({ kind: 'cancel', actor: 'bia', target: 'booking-b' })
  const neighborReport = replayTransition(seed, onNeighbor, 'double-refund')
  assert.deepEqual(neighborReport.diagnosis, diagnosis('diverged', 5, ['booking-b']))
})

test('replay without a settled reread is insufficient and misses the late transition', () => {
  const report = replayTransition(seed, fullPlan(cancel).slice(0, 4), 'double-refund')
  const expected = { ...diagnosis('insufficient', null, []), missing: ['settled-read'] }
  assert.deepEqual(report.diagnosis, expected)
})

test('replay flags a missing initial read and a plan without an accepted operation', () => {
  const noInitial = replayTransition(seed, fullPlan(edit).slice(1))
  assert.deepEqual(noInitial.diagnosis.missing, ['initial-read'])
  const rejected = replayTransition(seed, fullPlan({ ...edit, actor: 'bia' }))
  const all = ['initial-read', 'pre-consolidation-read', 'settled-read']
  assert.deepEqual(rejected.diagnosis.missing, all)
})

test('replay judges the segment after the last restore', () => {
  const plan: ReplayStep[] = [...fullPlan(edit), { step: 'restore' }, ...fullPlan(edit)]
  const twice = replayTransition(seed, plan, 'lost-edit')
  assert.deepEqual(twice.diagnosis, diagnosis('diverged', 12, ['booking-a']))
  assert.deepEqual(twice.runs[0]?.[7]?.observation, twice.control[0]?.observation)
  const dangling = replayTransition(seed, [...fullPlan(edit), { step: 'restore' }])
  assert.equal(dangling.diagnosis.verdict, 'insufficient')
})

test('replay validates plans, repetitions and the clock limit', () => {
  const tooLong = Array.from({ length: 65 }, () => ({ step: 'read' }))
  for (const plan of [[], tooLong, [{ step: 'wait' }], [null], 'read']) {
    assert.throws(() => call(replayTransition, seed, plan), /Invalid (plan|step)/)
  }
  for (const repetitions of [0, 11, 1.5, '2']) {
    const run = () => call(replayTransition, seed, fullPlan(edit), null, repetitions)
    assert.throws(run, /Invalid repetitions/)
  }
  const advances: ReplayStep[] = Array.from({ length: 9 }, () => ({ step: 'advance' }))
  assert.throws(() => replayTransition(seed, advances), /Invalid advance/)
})
