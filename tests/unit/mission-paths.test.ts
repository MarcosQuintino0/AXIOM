import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  type PathFault,
  type PathInjection,
  type PathReceipt,
  type PathSeed,
  type PathVerdict,
  runPath,
  verifyPath,
} from '../../scripts/observatory/missions/paths.js'

const seed: PathSeed = {
  system: 'ledger',
  object: 'invoice-7',
  before: 10,
  neighbor: 40,
  change: 5,
  actions: ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'],
}
const ACTIONS = [1, 2, 3, 4, 5, 6]
const FAULTS: PathFault[] = ['lost', 'duplicate', 'neighbor']
const RECEIPT_KEYS = ['action', 'after', 'before', 'object', 'path', 'reread', 'system', 'tick']
const CONDITION_HINTS =
  /lost|duplicate|neighbor|fault|inject|error|expected|effect|healthy|oracle|seed/i

function pathOf(action: number): string {
  return seed.actions.at(action - 1) ?? ''
}

function healthyReceipt(action: number): PathReceipt {
  return {
    system: 'ledger',
    object: 'invoice-7',
    action,
    path: pathOf(action),
    before: [10, 40],
    after: [15, 40],
    reread: [15, 40],
    tick: 2,
  }
}

function verdictsFor(injection: PathInjection | null): PathVerdict[] {
  return ACTIONS.map((action) => verifyPath(seed, runPath(seed, action, injection)))
}

function call(...args: unknown[]): unknown {
  return Reflect.apply(runPath, undefined, args)
}

test('control run returns the exact healthy receipt for every flow', () => {
  for (const action of ACTIONS) {
    const receipt = runPath(seed, action, null)

    assert.deepEqual(receipt, healthyReceipt(action))
    assert.equal(verifyPath(seed, receipt), 'healthy')
  }
})

test('each fault reveals itself in exactly one flow, the injected one', () => {
  for (const fault of FAULTS) {
    for (const position of ACTIONS) {
      const verdicts = verdictsFor({ position, fault })

      assert.equal(
        verdicts.filter((verdict) => verdict === 'effect').length,
        1,
        `${fault}@${position}`,
      )
      assert.equal(
        verdicts.filter((verdict) => verdict === 'healthy').length,
        5,
        `${fault}@${position}`,
      )
      assert.equal(verdicts[position - 1], 'effect', `${fault}@${position}`)
    }
  }
})

test('injected flows persist the observable state of their fault', () => {
  const lost = runPath(seed, 3, { position: 3, fault: 'lost' })
  const duplicate = runPath(seed, 3, { position: 3, fault: 'duplicate' })
  const neighbor = runPath(seed, 3, { position: 3, fault: 'neighbor' })

  assert.deepEqual(
    [lost.after, lost.reread],
    [
      [15, 40],
      [10, 40],
    ],
  )
  assert.deepEqual(
    [duplicate.after, duplicate.reread],
    [
      [20, 40],
      [20, 40],
    ],
  )
  assert.deepEqual(
    [neighbor.after, neighbor.reread],
    [
      [10, 45],
      [10, 45],
    ],
  )
})

test('flows other than the injected one match the control receipts', () => {
  for (const fault of FAULTS) {
    for (const action of ACTIONS.filter((candidate) => candidate !== 4)) {
      assert.deepEqual(runPath(seed, action, { position: 4, fault }), runPath(seed, action, null))
    }
  }
})

test('receipts expose the same eight fields and no condition hint', () => {
  const injections: (PathInjection | null)[] = [
    null,
    ...FAULTS.map((fault) => ({ position: 2, fault })),
  ]

  for (const injection of injections) {
    for (const action of ACTIONS) {
      const receipt = runPath(seed, action, injection)

      assert.deepEqual(Object.keys(receipt).sort(), RECEIPT_KEYS)
      assert.doesNotMatch(JSON.stringify(receipt), CONDITION_HINTS)
      assert.equal(receipt.tick, 2)
    }
  }
})

test('runs preserve inputs and rebuild state on every call', () => {
  const frozenSeed = Object.freeze({ ...seed, actions: Object.freeze([...seed.actions]) })
  const injection = Object.freeze({ position: 5, fault: 'duplicate' as const })
  const snapshot = structuredClone({ seed: frozenSeed, injection })

  const first = runPath(frozenSeed, 5, injection)
  const healthyAfterwards = runPath(frozenSeed, 5, null)
  const second = runPath(frozenSeed, 5, injection)

  assert.deepEqual({ seed: frozenSeed, injection }, snapshot)
  assert.deepEqual(first, second)
  assert.deepEqual(healthyAfterwards, healthyReceipt(5))
})

test('mutating a receipt never leaks into later runs or the seed', () => {
  const receipt = runPath(seed, 1, null)
  receipt.before[0] = 999
  receipt.after[1] = 999
  receipt.reread[0] = 999

  assert.deepEqual(runPath(seed, 1, null), healthyReceipt(1))
  assert.equal(seed.before, 10)
  assert.equal(seed.neighbor, 40)
  assert.notEqual(receipt.before, receipt.reread)
})

test('oracle accepts only a complete additive receipt as healthy', () => {
  assert.equal(verifyPath(seed, healthyReceipt(2)), 'healthy')
  assert.equal(verifyPath(seed, { ...healthyReceipt(2), extra: 'ignored' }), 'healthy')
})

test('oracle recognises each persisted deviation as an effect', () => {
  const base = healthyReceipt(6)
  const lost = { ...base, reread: [10, 40] }
  const doubled = { ...base, after: [20, 40], reread: [20, 40] }
  const neighbor = { ...base, after: [10, 45], reread: [10, 45] }
  const silentLoss = { ...base, after: [10, 40], reread: [10, 40] }

  for (const receipt of [lost, doubled, neighbor, silentLoss]) {
    assert.equal(verifyPath(seed, receipt), 'effect')
  }
})

test('oracle stays inconclusive when identity, action or deadline do not match', () => {
  const base = healthyReceipt(2)
  const mismatches: Record<string, unknown>[] = [
    { ...base, system: 'other' },
    { ...base, object: 'invoice-8' },
    { ...base, action: 0 },
    { ...base, action: 7 },
    { ...base, action: 1.5 },
    { ...base, action: 3 },
    { ...base, path: 'unknown' },
    { ...base, tick: 1 },
    { ...base, tick: 3 },
    { ...base, before: [11, 40] },
    { ...base, before: [10, 41] },
  ]

  for (const receipt of mismatches) {
    assert.equal(verifyPath(seed, receipt), 'inconclusive', JSON.stringify(receipt))
  }
})

test('oracle stays inconclusive for unexplained or contradictory states', () => {
  const base = healthyReceipt(2)
  const unexplained: Record<string, unknown>[] = [
    { ...base, after: [99, 99], reread: [99, 99] },
    { ...base, reread: [99, 40] },
    { ...base, after: [99, 40] },
    { ...base, after: [10, 45], reread: [20, 40] },
    { ...base, after: [20, 40], reread: [10, 40] },
    { ...base, reread: [15, 45] },
  ]

  for (const receipt of unexplained) {
    assert.equal(verifyPath(seed, receipt), 'inconclusive', JSON.stringify(receipt))
  }
})

test('oracle stays inconclusive when any field is missing', () => {
  const base = healthyReceipt(4)

  for (const key of Object.keys(base)) {
    const incomplete = Object.fromEntries(Object.entries(base).filter(([name]) => name !== key))

    assert.equal(verifyPath(seed, incomplete), 'inconclusive', key)
  }
})

test('oracle stays inconclusive for malformed receipts', () => {
  const base = healthyReceipt(4)
  const malformed: unknown[] = [
    null,
    undefined,
    'receipt',
    42,
    [],
    {},
    { ...base, after: 'x' },
    { ...base, after: [15] },
    { ...base, after: [15, 40, 0] },
    { ...base, reread: [Number.NaN, 40] },
    { ...base, reread: [15, '40'] },
    { ...base, reread: [-15, 40] },
    { ...base, tick: '2' },
    { ...base, action: '4' },
    { ...base, system: 7 },
  ]

  for (const receipt of malformed) {
    assert.equal(verifyPath(seed, receipt), 'inconclusive', JSON.stringify(receipt))
  }
})

test('oracle leaves the receipt untouched', () => {
  const receipt = healthyReceipt(3)
  const snapshot = structuredClone(receipt)

  verifyPath(seed, receipt)

  assert.deepEqual(receipt, snapshot)
})

test('invalid actions are rejected', () => {
  for (const action of [0, 7, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
    assert.throws(() => runPath(seed, action, null), /Invalid action/, String(action))
  }
  for (const action of ['1', null, undefined, [1], {}]) {
    assert.throws(() => call(seed, action, null), /Invalid action/)
  }
})

test('invalid seeds are rejected by the simulation and the oracle', () => {
  const invalid: unknown[] = [
    { ...seed, actions: seed.actions.slice(0, 5) },
    { ...seed, actions: [...seed.actions, 'golf'] },
    { ...seed, actions: ['alpha', 'alpha', 'charlie', 'delta', 'echo', 'foxtrot'] },
    { ...seed, actions: ['alpha', 'bravo', 'charlie', 'delta', 'echo', ''] },
    { ...seed, actions: ['alpha', 'bravo', 'charlie', 'delta', 'echo', ' foxtrot'] },
    { ...seed, actions: ['alpha', 'bravo', 'charlie', 'delta', 'echo', 6] },
    { ...seed, actions: 'alpha' },
    { ...seed, system: '' },
    { ...seed, system: 5 },
    { ...seed, object: '  ' },
    { ...seed, before: -1 },
    { ...seed, before: 1.5 },
    { ...seed, neighbor: Number.NaN },
    { ...seed, neighbor: 2 ** 53 },
    { ...seed, change: 0 },
    { ...seed, change: -6 },
    { ...seed, change: '5' },
    { ...seed, before: Number.MAX_SAFE_INTEGER - 1 },
    { ...seed, neighbor: Number.MAX_SAFE_INTEGER },
    null,
    [],
    'seed',
  ]

  for (const candidate of invalid) {
    assert.throws(() => call(candidate, 1, null), /Invalid seed/, JSON.stringify(candidate))
    assert.throws(
      () => Reflect.apply(verifyPath, undefined, [candidate, healthyReceipt(1)]),
      /Invalid seed/,
    )
  }
})

test('invalid injections are rejected', () => {
  const invalid: unknown[] = [
    undefined,
    'lost',
    [],
    {},
    { position: 0, fault: 'lost' },
    { position: 7, fault: 'lost' },
    { position: 1.5, fault: 'lost' },
    { position: Number.NaN, fault: 'duplicate' },
    { position: '1', fault: 'duplicate' },
    { position: 1, fault: 'other' },
    { position: 1 },
    { fault: 'neighbor' },
  ]

  for (const injection of invalid) {
    assert.throws(() => call(seed, 1, injection), /Invalid injection/, JSON.stringify(injection))
  }
})

test('withdrawals preserve the same persistence contract', () => {
  const debit = { ...seed, change: -5 }
  const receipt = runPath(debit, 2, { position: 2, fault: 'duplicate' })
  assert.deepEqual(receipt.reread, [0, 40])
  assert.equal(verifyPath(debit, receipt), 'effect')
})
