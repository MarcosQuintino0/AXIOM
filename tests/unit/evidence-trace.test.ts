import assert from 'node:assert/strict'
import test from 'node:test'

import {
  declarations,
  label,
  missingEvidence,
  productVersion,
  step,
} from '../../src/modules/evidence-trace/contract.js'
import type { Evidence } from '../../src/modules/evidence-trace/index.js'
import { traceCriteria } from '../../src/modules/evidence-trace/runs.js'
import { runFixture } from '../support/fixtures.js'

const sample: Evidence = {
  finding: 'F1',
  title: 'Total',
  origin: 'Spec',
  environment: 'lab',
  version: { status: 'unknown' },
  reproduction: 'Open the receipt',
  setup: null,
  observed: '19',
  expected: '18',
  impact: 'Overcharge',
  alternative: 'Old price',
  limitations: [],
  records: [
    {
      run: 'E1',
      plan: 'E1/plan.json',
      planHash: 'a',
      result: 'E1/result.json',
      resultHash: 'b',
      status: 'failed',
    },
  ],
}

test('the evidence contract distinguishes an absent limitation list from a declared empty one', () => {
  assert.deepEqual(missingEvidence(sample), [])
  for (const field of [
    'title',
    'origin',
    'environment',
    'reproduction',
    'observed',
    'expected',
    'impact',
    'alternative',
  ]) {
    assert.deepEqual(missingEvidence({ ...sample, [field]: '' }), ['missing-' + field])
  }
  assert.deepEqual(missingEvidence({ ...sample, limitations: null, records: [] }), [
    'missing-limitations',
    'missing-records',
  ])
  assert.equal(declarations(['  ']), null)
  assert.equal(declarations(undefined), null)
  assert.deepEqual(declarations([' control ']), ['control'])
})

test('unknown labels are never reported as identified product versions', () => {
  for (const value of ['unknown', 'não verificada', undefined, ' ', 'N/A'])
    assert.deepEqual(productVersion(value), { status: 'unknown' })
  assert.deepEqual(productVersion('1.2.0'), { status: 'known', label: '1.2.0' })
})

test('a trace retains only explicit dates and redacted excerpts', () => {
  assert.equal(step('plan', 'E1', 'invalid date', {}).at, null)
  assert.equal(step('plan', 'E1', '2026-02-31T00:00:00Z', {}).at, null)
  assert.equal(step('plan', 'E1', '2024-02-29T23:45:01-03:00', {}).at, '2024-02-29T23:45:01-03:00')
  assert.equal(step('plan', 'E1', '2026-01-01', {}).at, '2026-01-01')
  assert.equal(label('token=example'), 'token=[REDACTED]')
  assert.equal(label('a'.repeat(5000)).length, 4000)
})

test('a criterion is unlinked until a ticket risk carries the corresponding source', () => {
  const ctx = runFixture({ mission: { ticket: { acceptanceCriteria: ['One'] } } })
  assert.deepEqual(traceCriteria(ctx, new Map())[0]?.issues, ['unmapped-criterion'])
})
