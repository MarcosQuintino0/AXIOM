import assert from 'node:assert/strict'
import test from 'node:test'

import { checkClosure } from '../../scripts/observatory/missions/closure.js'

test('a length rejection identifies fields without disclosing their contents', () => {
  const exact = { summary: 'x'.repeat(240), limit: 'y'.repeat(240) }
  assert.deepEqual(checkClosure(exact, 240), { status: 'valid' })
  const excess = { summary: 'x'.repeat(241), limit: 'y'.repeat(502) }
  assert.deepEqual(checkClosure(excess, 240), {
    status: 'too-long',
    fields: ['summary', 'limit'],
    maximum: 240,
  })
  assert.deepEqual(checkClosure({ summary: 'a', limit: '🚆' }, 1), {
    status: 'too-long',
    fields: ['limit'],
    maximum: 1,
  })
})

test('an invalid closure contract is distinct from a field overflow', () => {
  for (const value of [null, {}, { summary: 'x', limit: 1 }, { summary: 'x', limit: ' ' }])
    assert.deepEqual(checkClosure(value, 5), { status: 'invalid-shape' })
  assert.throws(() => checkClosure({}, 0), RangeError)
  assert.throws(() => checkClosure({}, Number.NaN), RangeError)
})
