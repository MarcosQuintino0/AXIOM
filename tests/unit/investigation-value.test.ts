import assert from 'node:assert/strict'
import { test } from 'node:test'

import { investigationValue } from '../../scripts/observatory/investigation-value.js'

const quality = {
  control: 4,
  candidate: 5,
  common: 4,
  critical: 2,
  criticalHits: 2,
  reports: 100,
  confirmed: 98,
  reproduced: 98,
}

function cost(amount: number | null, humanMs = amount) {
  return { tokens: amount, ms: amount, usdMicros: amount, humanMs }
}

function sample() {
  return {
    schema: 'investigation-value/1',
    discovery: { ...quality },
    continuity: { ...quality },
    memory: { criticalChecks: 1, criticalErrors: 0 },
    deliveries: Array.from({ length: 10 }, (_, index) => ({
      delivery: index + 1,
      control: cost(100),
      candidate: cost(70, 80),
    })),
  }
}

function pair(input: ReturnType<typeof sample>, delivery: number) {
  const row = input.deliveries[delivery - 1]
  assert.ok(row)
  return row
}

test('counts each goal once at its exact threshold across ten paired deliveries', () => {
  const input = sample()
  pair(input, 1).candidate.tokens = 60
  Object.assign(pair(input, 2).candidate, { tokens: 80, ms: 80 })
  const result = investigationValue(input)
  assert.deepEqual(result.metrics, {
    preservation: true,
    critical: true,
    precision: true,
    reproduction: true,
    secondTokens: true,
    secondTime: true,
    totalTokens: true,
    totalPrice: true,
    humanTime: true,
    memorySafety: true,
    payback: true,
    netTime: true,
  })
  assert.equal(result.met, 12)
  assert.equal(result.total, 12)
  assert.equal(result.qualityPassed, true)
  assert.equal(result.targetReached, true)
  assert.equal(result.breakEven, 1)
})

for (const track of ['discovery', 'continuity'] as const) {
  test(`extra causes cannot offset a lost control cause in ${track}`, () => {
    const input = sample()
    input[track].common = 3
    const result = investigationValue(input)
    assert.equal(result.metrics.preservation, false)
    assert.equal(result.met, 11)
    assert.equal(result.qualityPassed, false)
    assert.equal(result.targetReached, false)
  })

  test(`requires critical hits, precision and reproduction separately in ${track}`, () => {
    for (const [metric, change] of [
      ['critical', { criticalHits: 1 }],
      ['precision', { confirmed: 97 }],
      ['reproduction', { reproduced: 97 }],
    ] as const) {
      const input = sample()
      Object.assign(input[track], change)
      const other = track === 'discovery' ? 'continuity' : 'discovery'
      Object.assign(input[other], { confirmed: 100, reproduced: 100 })
      const result = investigationValue(input)
      assert.equal(result.metrics[metric], false)
      assert.equal(result.met, 11)
      assert.equal(result.qualityPassed, false)
      assert.equal(result.targetReached, false)
    }
  })

  test(`does not infer quality from the other track when ${track} is missing or empty`, () => {
    const empty = {
      control: 0,
      candidate: 0,
      common: 0,
      critical: 0,
      criticalHits: 0,
      reports: 0,
      confirmed: 0,
      reproduced: 0,
    }
    for (const value of [null, empty]) {
      const result = investigationValue({ ...sample(), [track]: value })
      assert.equal(result.metrics.preservation, null)
      assert.equal(result.metrics.critical, null)
      assert.equal(result.metrics.precision, null)
      assert.equal(result.metrics.reproduction, null)
      assert.equal(result.met, 8)
      assert.equal(result.targetReached, false)
    }
  })
}

test('keeps a known loss visible when the other track is unmeasured', () => {
  const result = investigationValue({
    ...sample(),
    discovery: null,
    continuity: { ...quality, common: 3 },
  })
  assert.equal(result.metrics.preservation, false)
  assert.equal(result.metrics.precision, null)
})

test('requires observed memory checks with zero critical errors even at eleven goals', () => {
  for (const [criticalChecks, criticalErrors, expected] of [
    [null, null, null],
    [0, 0, null],
    [100, 1, false],
  ] as const) {
    const result = investigationValue({ ...sample(), memory: { criticalChecks, criticalErrors } })
    assert.equal(result.metrics.memorySafety, expected)
    assert.equal(result.met, 11)
    assert.equal(result.qualityPassed, false)
    assert.equal(result.targetReached, false)
  }
})

test('allows missing human time at eleven goals but rejects ten', () => {
  const input = sample()
  pair(input, 10).control.humanMs = null
  const result = investigationValue(input)
  assert.equal(result.metrics.humanTime, null)
  assert.equal(result.met, 11)
  assert.equal(result.qualityPassed, true)
  assert.equal(result.targetReached, true)
  pair(input, 2).candidate.ms = 81
  const below = investigationValue(input)
  assert.equal(below.metrics.secondTime, false)
  assert.equal(below.met, 10)
  assert.equal(below.targetReached, false)
})

test('checks second-delivery savings independently of cumulative savings', () => {
  const input = sample()
  Object.assign(pair(input, 1).candidate, { tokens: 1, ms: 1 })
  Object.assign(pair(input, 2).candidate, { tokens: 81, ms: 81 })
  const { metrics } = investigationValue(input)
  assert.equal(metrics.secondTokens, false)
  assert.equal(metrics.secondTime, false)
  assert.equal(metrics.totalTokens, true)
  assert.equal(metrics.netTime, true)
})

test('sums raw costs including setup and the last delivery before comparing ratios', () => {
  const input = sample()
  pair(input, 1).control = cost(1_100)
  pair(input, 1).candidate = cost(781, 891)
  pair(input, 10).candidate = cost(60, 70)
  const { metrics, last } = investigationValue(input)
  assert.deepEqual(last.control, cost(2_000))
  assert.deepEqual(last.candidate, cost(1_401, 1_601))
  assert.equal(metrics.totalTokens, false)
  assert.equal(metrics.totalPrice, false)
  assert.equal(metrics.humanTime, false)
  assert.equal(metrics.secondTokens, true)
})

test('requires a strict cumulative advantage by the fifth delivery in at least one technical cost', () => {
  const input = sample()
  pair(input, 1).candidate = cost(220)
  pair(input, 1).candidate.ms = 219
  const onTime = investigationValue(input)
  assert.equal(onTime.breakEven, 5)
  assert.equal(onTime.metrics.payback, true)
  pair(input, 1).candidate.ms = 220
  const late = investigationValue(input)
  assert.equal(late.breakEven, 6)
  assert.equal(late.metrics.payback, false)
})

test('rejects early payback when any technical cost regresses by the final delivery', () => {
  for (const field of ['tokens', 'ms', 'usdMicros'] as const) {
    const input = sample()
    pair(input, 10).candidate[field] = 371
    const result = investigationValue(input)
    assert.equal(result.metrics.payback, false, field)
    assert.equal(result.metrics.netTime, field !== 'ms')
  }
})

test('revokes early payback when the final technical totals tie despite human savings', () => {
  const input = sample()
  pair(input, 10).candidate = cost(370, 80)
  const result = investigationValue(input)
  assert.equal(result.breakEven, 1)
  assert.equal(result.metrics.humanTime, true)
  assert.equal(result.metrics.payback, false)
  assert.equal(result.metrics.netTime, false)
})

test('rejects more distinct causes than reproduced alerts despite passing rates', () => {
  const input = sample()
  Object.assign(input.discovery, { control: 100, candidate: 100, common: 100, confirmed: 100 })
  assert.throws(() => investigationValue(input), /Inconsistent cause counts/)
})

test('does not infer an initial advantage when the first measurement is missing', () => {
  const input = sample()
  pair(input, 1).candidate.ms = null
  const result = investigationValue(input)
  assert.equal(result.breakEven, null)
  assert.equal(result.metrics.payback, null)
  assert.equal(result.targetReached, false)
})

test('ties do not repay setup or improve net time', () => {
  const input = sample()
  for (const row of input.deliveries) row.candidate = cost(100)
  const result = investigationValue(input)
  assert.equal(result.breakEven, null)
  assert.equal(result.metrics.payback, false)
  assert.equal(result.metrics.netTime, false)
})

test('distinguishes zero baselines from regressions for relative savings', () => {
  const input = sample()
  for (const row of input.deliveries) {
    row.control = cost(0)
    row.candidate = cost(0)
  }
  for (const [amount, expected] of [
    [0, null],
    [1, false],
  ] as const) {
    pair(input, 2).candidate = cost(amount)
    const { metrics } = investigationValue(input)
    for (const key of [
      'secondTokens',
      'secondTime',
      'totalTokens',
      'totalPrice',
      'humanTime',
      'netTime',
    ] as const) {
      assert.equal(metrics[key], expected, key)
    }
  }
})

test('never treats missing technical measurements in either arm as zero', () => {
  for (const arm of ['control', 'candidate'] as const) {
    for (const [field, metric] of [
      ['tokens', 'totalTokens'],
      ['usdMicros', 'totalPrice'],
      ['ms', 'netTime'],
    ] as const) {
      const input = sample()
      pair(input, 2)[arm][field] = null
      const { metrics, measured, breakEven, targetReached } = investigationValue(input)
      assert.equal(metrics[metric], null)
      assert.equal(metrics.payback, null)
      assert.equal(measured, false)
      assert.equal(breakEven, 1)
      if (field === 'tokens') assert.equal(metrics.secondTokens, null)
      if (field === 'ms') assert.equal(metrics.secondTime, null)
      assert.equal(targetReached, false)
    }
  }
})

test('requires exactly ten paired deliveries in sequence', () => {
  const input = sample()
  const first = pair(input, 1)
  for (const deliveries of [
    null,
    input.deliveries.slice(0, 9),
    [...input.deliveries, { ...first, delivery: 11 }],
    input.deliveries.toReversed(),
    input.deliveries.with(1, first),
    input.deliveries.with(0, { ...first, delivery: 0 }),
    [{ ...first, control: null }, ...input.deliveries.slice(1)],
  ]) {
    assert.throws(() => investigationValue({ ...input, deliveries }))
  }
})

test('rejects unknown fields and missing required keys at each level', () => {
  const input = sample()
  const first = pair(input, 1)
  for (const [record, required] of [
    [input, 'discovery'],
    [input.continuity, 'reports'],
    [input.memory, 'criticalChecks'],
    [first, 'candidate'],
    [first.control, 'humanMs'],
  ] as const) {
    Reflect.set(record, 'extra', true)
    assert.throws(() => investigationValue(input), required)
    const value = Reflect.get(record, required)
    Reflect.deleteProperty(record, required)
    assert.throws(() => investigationValue(input), required)
    Reflect.deleteProperty(record, 'extra')
    assert.throws(() => investigationValue(input), required)
    Reflect.set(record, required, value)
  }
  for (const invalid of [null, [], { ...input, schema: 'investigation-value/2' }]) {
    assert.throws(() => investigationValue(invalid))
  }
})

test('rejects out-of-range or non-integer measurements without coercion', () => {
  const input = sample()
  for (const value of [-1, 0.5, NaN, Infinity, -Infinity, 1_000_000_000_001, '100', true]) {
    assert.throws(() => investigationValue({ ...input, discovery: { ...quality, reports: value } }))
    assert.throws(() =>
      investigationValue({ ...input, memory: { criticalChecks: value, criticalErrors: 0 } }),
    )
    Reflect.set(pair(input, 1).candidate, 'ms', value)
    assert.throws(() => investigationValue(input))
    pair(input, 1).candidate.ms = 70
  }
  pair(input, 1).candidate.ms = 1_000_000_000_000
  assert.equal(investigationValue(input).metrics.netTime, false)
})

test('rejects inconsistent cause, alert and memory counts', () => {
  const input = sample()
  for (const change of [
    { candidate: 99 },
    { common: 5 },
    { candidate: 3 },
    { criticalHits: 3 },
    { critical: 99, criticalHits: 99 },
    { confirmed: 101 },
    { reproduced: 101 },
    { reports: null },
  ]) {
    assert.throws(() => investigationValue({ ...input, continuity: { ...quality, ...change } }))
  }
  for (const memory of [
    { criticalChecks: null, criticalErrors: 0 },
    { criticalChecks: 1, criticalErrors: null },
    { criticalChecks: 1, criticalErrors: 2 },
  ]) {
    assert.throws(() => investigationValue({ ...input, memory }))
  }
})
