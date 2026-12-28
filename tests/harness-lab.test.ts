import assert from 'node:assert/strict'
import test from 'node:test'

import { experiment } from '../scripts/lab/harness.js'

const docs = ['blue', 'orange', 'green'].map((id) => ({ id, title: id, text: id + ' sample' }))
test('retrieves only authorized matching sources', () => {
  const policy = experiment('B', docs, 'orange')
  assert.deepEqual(
    policy.initial.map((doc) => doc.id),
    ['orange'],
  )
  assert.deepEqual(
    policy.consult('green').map((doc) => doc.id),
    ['green'],
  )
  assert.throws(() => policy.consult('blue'))
})
test('denies lookup in the static knowledge conditions', () => {
  for (const arm of ['A', 'C'] as const)
    assert.throws(() => experiment(arm, docs, 'blue').consult('green'))
})
test('keeps action budget constant when splitting the plan', () => {
  for (const arm of ['A', 'B', 'C', 'D'] as const) {
    const { batches } = experiment(arm, docs, 'blue')
    assert.equal(batches.length, arm === 'A' || arm === 'B' ? 1 : 2)
    assert.equal(
      batches.reduce((a, b) => a + b),
      4,
    )
  }
})
test('freezes the snapshot and rejects ambiguous identifiers', () => {
  const input = structuredClone(docs)
  const session = experiment('D', input, 'blue')
  input.push({ id: 'other', title: 'unseen', text: 'unseen' })
  assert.deepEqual(session.consult('unseen'), [])
  assert.throws(() => experiment('A', [...docs, ...docs], 'green'))
})
