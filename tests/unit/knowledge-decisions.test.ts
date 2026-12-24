import assert from 'node:assert/strict'
import test from 'node:test'

import { summarizeDecisions } from '../../scripts/knowledge-usage/decisions.js'

const base = {
  slot: 1,
  available: true,
  automatic: false,
  requests: 0,
  responses: 0,
  empty: 0,
  reads: 0,
  decision: 'proven',
  tokens: 100,
  ms: 10,
}

/** Number the slots in order unless a patch sets its own. */
function trial(patches: object[], expected = patches.length) {
  return { expected, rows: patches.map((patch, index) => ({ ...base, slot: index + 1, ...patch })) }
}

function refuses(value: unknown, message: string) {
  assert.throws(() => summarizeDecisions(value), { message })
}

test('a mixed arm yields aggregates only', () => {
  const summary = summarizeDecisions(
    trial(
      [
        { automatic: true, requests: 3, responses: 2, empty: 1, reads: 2 },
        { decision: 'incorrect', tokens: null },
        { available: false, reads: 1, decision: 'error', ms: null },
        { automatic: true, decision: 'budget', tokens: 50 },
      ],
      6,
    ),
  )
  assert.deepEqual(summary, {
    missions: { expected: 6, received: 4, missing: 2 },
    available: 3,
    automatic: 2,
    lookups: {
      missionsWithLookup: 1,
      availableWithoutLookup: 2,
      requests: 3,
      responses: 2,
      empty: 1,
      lost: 1,
    },
    originals: { missionsWithRead: 2, reads: 3 },
    outcomes: { proven: 1, incorrect: 1, unproven: 0, unknown: 0, budget: 1, error: 1 },
    tokens: { knownTotal: 250, known: 3, missing: 1 },
    ms: { knownTotal: 30, known: 3, missing: 1 },
    tokensPerProven: null,
  })
})

test('every decision is counted under its own name', () => {
  const names = ['proven', 'incorrect', 'unproven', 'unknown', 'budget', 'error']
  const { outcomes } = summarizeDecisions(trial(names.map((decision) => ({ decision }))))
  assert.deepEqual(outcomes, Object.fromEntries(names.map((name) => [name, 1])))
})

test('tokens per proven mission include failed attempts', () => {
  const rows = [{}, { decision: 'incorrect', tokens: 200 }, { tokens: 0 }]
  assert.equal(summarizeDecisions(trial(rows)).tokensPerProven, 150)
})

test('tokens per proven mission need every row, every token count and a proven mission', () => {
  for (const value of [
    trial([{}], 2),
    trial([{}, { decision: 'error', tokens: null }]),
    trial([{ decision: 'unproven' }]),
    trial([], 1),
  ])
    assert.equal(summarizeDecisions(value).tokensPerProven, null)
  assert.equal(summarizeDecisions(trial([{ ms: null }])).tokensPerProven, 100)
})

test('unknown measurements stay distinct from a measured zero', () => {
  const unknown = summarizeDecisions(trial([{ tokens: null, ms: null }]))
  const absent = { knownTotal: null, known: 0, missing: 1 }
  assert.deepEqual([unknown.tokens, unknown.ms], [absent, absent])
  const zero = summarizeDecisions(trial([{ tokens: 0, ms: 0 }]))
  const measured = { knownTotal: 0, known: 1, missing: 0 }
  assert.deepEqual([zero.tokens, zero.ms], [measured, measured])
})

test('the trial envelope is exact and bounded', () => {
  for (const value of [undefined, null, 'text', [], {}, { expected: 1 }, { rows: [] }])
    refuses(value, 'Invalid decision trial')
  refuses({ ...trial([{}]), prompt: 'private text' }, 'Invalid decision trial')
  for (const expected of [0, -1, 1.5, 10_001, NaN, Infinity, '1', null])
    refuses({ expected, rows: [] }, 'Expected between 1 and 10000 missions')
  for (const rows of [null, {}, 'text']) refuses({ expected: 1, rows }, 'Invalid decision rows')
  refuses(trial([{}, {}], 1), 'More rows than expected missions')
})

test('rows refuse missing fields and extra fields without quoting them', () => {
  const extra = { ...base, prompt: 'private text' }
  for (const row of [null, 'private text', [], {}, extra])
    refuses({ expected: 1, rows: [row] }, 'Invalid decision row')
  refuses({ expected: 1, rows: new Array<unknown>(1) }, 'Invalid decision row')
  for (const field of Object.keys(base)) {
    const row = Object.fromEntries(Object.entries(base).filter(([name]) => name !== field))
    refuses({ expected: 1, rows: [row] }, 'Invalid decision row')
  }
})

test('slots are unique and within the expected range', () => {
  for (const slot of [0, -1, 1.5, 3, '1', null]) refuses(trial([{ slot }], 2), 'Invalid slot')
  refuses(trial([{}, { slot: 1 }]), 'Duplicate slot')
})

test('values of the wrong type or beyond the caps are refused', () => {
  for (const field of ['requests', 'responses', 'empty', 'reads'])
    for (const value of [-1, 0.5, 1_000_001, NaN, '0', null])
      refuses(trial([{ [field]: value }]), 'Invalid lookup counts')
  for (const field of ['tokens', 'ms'])
    for (const value of [-1, 0.5, 1_000_000_001, Infinity, '0', undefined])
      refuses(trial([{ [field]: value }]), 'Invalid measurement')
  for (const field of ['available', 'automatic'])
    for (const value of [0, 'true', null])
      refuses(trial([{ [field]: value }]), 'Invalid availability flags')
  for (const decision of ['private text', 'Proven', 0, null])
    refuses(trial([{ decision }]), 'Invalid decision')
})

test('the exact caps are accepted', () => {
  const count = 1_000_000
  const measure = 1_000_000_000
  const counts = { requests: count, responses: count, empty: count, reads: count }
  const row = { ...counts, slot: 10_000, tokens: measure, ms: measure }
  const summary = summarizeDecisions(trial([row], 10_000))
  assert.deepEqual([summary.lookups.empty, summary.originals.reads], [count, count])
  assert.deepEqual([summary.tokens.knownTotal, summary.ms.knownTotal], [measure, measure])
})

test('contradictory rows are refused', () => {
  refuses(trial([{ requests: 1, responses: 2 }]), 'Inconsistent lookup counts')
  refuses(trial([{ requests: 2, responses: 1, empty: 2 }]), 'Inconsistent lookup counts')
  const unavailable = { available: false }
  refuses(trial([{ ...unavailable, automatic: true }]), 'Automatic delivery without availability')
  refuses(trial([{ ...unavailable, requests: 1 }]), 'Lookup without availability')
})
