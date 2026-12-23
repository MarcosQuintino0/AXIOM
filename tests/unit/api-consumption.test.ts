import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  assessConsumption,
  parseConsumption,
} from '../../src/modules/automation/api/consumption/index.js'
import {
  divideAmount,
  formatAmount,
  parseAmount,
} from '../../src/modules/automation/api/consumption/money.js'
import { automationCommand } from '../../src/modules/automation/index.js'

function receipt(id: string, extra: object = {}) {
  return {
    id,
    stage: 'authoring',
    agent: 'author',
    attempt: 1,
    kind: 'work',
    outcome: 'ok',
    criteria: ['C1'],
    tokens: { uncachedInput: 10, cacheRead: 20, cacheWrite: 5, output: 1 },
    durationMs: 1000,
    startedAt: '2026-12-23T12:00:00.000Z',
    cost: { amount: '0.1', currency: 'USD', origin: 'reported' },
    evidence: 'artifacts/' + id + '.json',
    ...extra,
  }
}

const proof = { requirement: 'C1', revision: '1', review: 'reviews/c1.json' }
const cost = (amount: string, origin = 'measured', currency = 'USD') => ({
  cost: { amount, currency, origin },
})

function assess(receipts: object[], extra: object = {}) {
  return assessConsumption({ schema: 1, receipts, ...extra })
}

test('adds decimals exactly and rounds the division half up', () => {
  assert.equal(formatAmount(parseAmount('0.1') + parseAmount('0.2')), '0.3')
  assert.equal(formatAmount(parseAmount('12')), '12')
  assert.equal(formatAmount(divideAmount(parseAmount('1'), 3)), '0.333333333')
  assert.equal(formatAmount(divideAmount(1n, 2)), '0.000000001')
  for (const value of [0.1, '-1', '01', '1.0000000001', '1e3', ''])
    assert.throws(() => parseAmount(value), /decimal amount/)
})

test('keeps failures, retries and corrections in the totals and the cost per proof', () => {
  const result = assess(
    [
      receipt('a', { outcome: 'failed', ...cost('0.1') }),
      receipt('b', { kind: 'retry', attempt: 2, ...cost('0.2', 'estimated') }),
      receipt('c', { kind: 'correction', criteria: [], ...cost('0.3', 'reported') }),
    ],
    { acceptedProofs: [proof] },
  )
  assert.equal(result.receipts, 3)
  assert.equal(result.complete, true)
  assert.deepEqual(result.totals.tokens.total, { total: 108, knownSum: 108, missing: 0 })
  assert.deepEqual(result.totals.cost.currencies, [
    {
      currency: 'USD',
      measured: '0.1',
      reported: '0.3',
      estimated: '0.2',
      knownSum: '0.6',
      total: '0.6',
    },
  ])
  assert.deepEqual(result.costPerAcceptedProof, {
    value: {
      currency: 'USD',
      amount: '0.6',
      includesEstimated: true,
      numerator: '0.6',
      acceptedProofs: 1,
    },
    reason: null,
  })
  assert.deepEqual(
    result.byKind.map((item) => [item.key, item.receipts]),
    [
      ['correction', 1],
      ['retry', 1],
      ['work', 1],
    ],
  )
  assert.deepEqual(
    result.byAttempt.map((item) => item.key),
    ['1', '2'],
  )
  assert.equal(result.byOutcome[0]?.key, 'failed')
})

test('reports partial totals as lower bounds and never confuses missing with zero', () => {
  const result = assess([
    receipt('a'),
    receipt('b', { tokens: null, durationMs: null, cost: null, startedAt: null }),
    receipt('c', { tokens: { output: 7 }, durationMs: 0, cost: undefined }),
  ])
  assert.equal(result.complete, false)
  assert.deepEqual(result.totals.tokens.total, { total: null, knownSum: 43, missing: 2 })
  assert.deepEqual(result.totals.tokens.output, { total: null, knownSum: 8, missing: 1 })
  assert.deepEqual(result.totals.durationMs, { total: null, knownSum: 1000, missing: 1 })
  assert.equal(result.totals.cost.missing, 2)
  assert.equal(result.totals.cost.currencies[0]?.total, null)
  assert.equal(result.totals.cost.currencies[0]?.measured, null)
  const zero = assess([receipt('z', { tokens: { total: 0 }, durationMs: 0 })])
  assert.deepEqual(zero.totals.tokens.total, { total: 0, knownSum: 0, missing: 0 })
  assert.deepEqual(zero.totals.tokens.output, { total: null, knownSum: null, missing: 1 })
  assert.equal(zero.complete, true)
  const empty = assess([])
  assert.equal(empty.complete, false)
  assert.deepEqual(empty.totals.durationMs, { total: null, knownSum: null, missing: 0 })
  assert.deepEqual(empty.elapsed.spanMs, { total: null, knownSum: null, missing: 0 })
})

test('separates agent time from elapsed wall time', () => {
  const at = (second: string) => ({ startedAt: '2026-12-23T12:00:' + second + '.000Z' })
  const result = assess([
    receipt('late', { ...at('10'), durationMs: 1000 }),
    receipt('a', { ...at('00'), durationMs: 4000 }),
    receipt('b', { ...at('02'), durationMs: 4000 }),
    receipt('inside', { ...at('03'), durationMs: 1000 }),
  ])
  assert.equal(result.totals.durationMs.total, 10000)
  assert.equal(result.elapsed.spanMs.total, 11000)
  assert.equal(result.elapsed.activeMs.total, 7000)
})

test('deduplicates identical repeats and refuses conflicting ones', () => {
  const repeated = assess([
    receipt('a', { criteria: ['C2', 'C1'] }),
    receipt('a', { criteria: ['C1', 'C2'] }),
  ])
  assert.equal(repeated.receipts, 1)
  assert.deepEqual(repeated.deduplicated, ['a'])
  assert.throws(
    () => assess([receipt('a'), receipt('a', { durationMs: 2 })]),
    /Two different receipts/,
  )
})

test('counts shared and unattributed receipts once and is independent of order', () => {
  const receipts = [
    receipt('one', { model: 'model-a', effort: 'low' }),
    receipt('two', { criteria: ['C1', 'C2'] }),
    receipt('three', { criteria: undefined }),
  ]
  const result = assess(receipts)
  assert.deepEqual(
    result.attribution.criteria.map((item) => [item.key, item.receipts]),
    [['C1', 1]],
  )
  assert.equal(result.attribution.shared.receipts, 1)
  assert.equal(result.attribution.unattributed.receipts, 1)
  assert.deepEqual(
    result.byModel.map((item) => [item.model, item.effort, item.receipts]),
    [
      [null, null, 2],
      ['model-a', 'low', 1],
    ],
  )
  assert.equal(JSON.stringify(assess([...receipts].reverse())), JSON.stringify(result))
})

test('lists expected stages and agents without receipts and withholds totals', () => {
  const result = assess([receipt('a')], {
    expected: { stages: ['review', 'authoring'], agents: ['reviewer'] },
    acceptedProofs: [proof],
  })
  assert.deepEqual(result.missing, { stages: ['review'], agents: ['reviewer'] })
  assert.equal(result.complete, false)
  assert.equal(result.totals.durationMs.total, null)
  assert.equal(result.totals.durationMs.knownSum, 1000)
  assert.equal(result.totals.cost.currencies[0]?.total, null)
  assert.equal(result.costPerAcceptedProof.reason, 'expected_receipts_missing')
  assert.deepEqual(assess([receipt('a')], { expected: {} }).missing, { stages: [], agents: [] })
})

test('explains why there is no cost per accepted proof', () => {
  const reason = (receipts: object[], acceptedProofs?: object[]) =>
    assess(receipts, { acceptedProofs }).costPerAcceptedProof
  assert.deepEqual(reason([receipt('a')]), { value: null, reason: 'proofs_not_declared' })
  assert.equal(reason([receipt('a')], []).reason, 'no_accepted_proofs')
  assert.equal(reason([], [proof]).reason, 'cost_incomplete')
  assert.equal(reason([receipt('a', { cost: null })], [proof]).reason, 'cost_incomplete')
  const mixed = [receipt('a'), receipt('b', cost('1', 'measured', 'BRL'))]
  assert.equal(reason(mixed, [proof]).reason, 'multiple_currencies')
  assert.deepEqual(
    assess(mixed).totals.cost.currencies.map((item) => [item.currency, item.total]),
    [
      ['BRL', '1'],
      ['USD', '0.1'],
    ],
  )
})

test('refuses free text, unknown fields, secrets and inconsistent numbers', () => {
  const invalid: object[] = [
    { prompt: 'SENTINEL' },
    { stage: 'SENTINEL free text' },
    { agent: 'ghp_abcdefghijklmnopqrstuvwxyz' },
    { evidence: undefined },
    { attempt: 0 },
    { kind: 'other' },
    { criteria: ['C1', 'C1'] },
    { durationMs: -1 },
    { durationMs: 1.5 },
    { startedAt: 'yesterday' },
    { tokens: { output: 1, extra: 1 } },
    { tokens: { output: 5, total: 4 } },
    { tokens: { uncachedInput: 1, cacheRead: 1, cacheWrite: 1, output: 1, total: 5 } },
    { tokens: { uncachedInput: Number.MAX_SAFE_INTEGER, cacheRead: 2 } },
    cost('1', 'guessed'),
    cost('1', 'measured', 'usd'),
  ]
  for (const extra of invalid)
    assert.throws(
      () => parseConsumption({ schema: 1, receipts: [receipt('a', extra)] }),
      (error: unknown) => error instanceof Error && !/SENTINEL|ghp_/.test(error.message),
    )
  assert.throws(() => parseConsumption({ schema: 2, receipts: [] }), /schema 1/)
  assert.throws(
    () => parseConsumption({ schema: 1, receipts: [], acceptedProofs: [proof, proof] }),
    /Repeated accepted proof/,
  )
})

test('reads one local file through the CLI route', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'consumption-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'use.json'), JSON.stringify({ schema: 1, receipts: [receipt('a')] }))
  const output = await automationCommand(root, ['api', 'consumption', 'use.json'])
  assert.deepEqual(output, assess([receipt('a')]))
  await assert.rejects(automationCommand(root, ['api', 'consumption']), /consumption FILE\.json/)
})
