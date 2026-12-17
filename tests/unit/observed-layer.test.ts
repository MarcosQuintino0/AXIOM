import assert from 'node:assert/strict'
import test from 'node:test'

import { observedLayer } from '../../src/modules/product-map/evidence/comparison.js'

function layer(action: string, path: string[]) {
  const steps = [
    { action, saveAs: 'item' },
    { action: 'assert', actual: { ref: 'item', path } },
  ]
  return observedLayer({ steps }, 2)
}

test('a controlled network event is not a server response', () => {
  for (const name of ['rule', 'state', 'effect', 'method', 'url']) {
    assert.equal(layer('networkWait', [name]), undefined)
  }
  assert.equal(layer('networkWait', []), undefined)
  assert.equal(layer('networkWait', ['status']), 'backend')
})

test('an ambiguous capture or an unknown origin grants neither layer', () => {
  for (const action of ['download', 'future', 'assert']) assert.equal(layer(action, []), undefined)
  assert.equal(observedLayer({ steps: [] }, 1), undefined)
})

test('each assertion uses the last earlier source for its own operand', () => {
  const compare = { action: 'assert', actual: { ref: 'record' } }
  const steps = [
    compare,
    { action: 'database', saveAs: 'record' },
    compare,
    { action: 'text', saveAs: 'record' },
    compare,
    { action: 'api', saveAs: 'record' },
    compare,
  ]
  assert.deepEqual(
    [1, 3, 5, 7].map((index) => observedLayer({ steps }, index)),
    [undefined, 'backend', 'frontend', 'backend'],
  )
})

test('supported UI captures belong to the frontend and an ordinary wait has no value', () => {
  for (const action of [
    'snapshot',
    'formAudit',
    'inspect',
    'geometry',
    'select',
    'text',
    'controls',
    'cells',
  ]) {
    assert.equal(layer(action, []), 'frontend', action)
  }
  assert.equal(layer('wait', []), undefined)
  const steps = [
    { action: 'text', target: 'output', saveAs: 'before' },
    { action: 'wait', target: 'output', changedFrom: { ref: 'before' }, saveAs: 'after' },
    { action: 'assert', actual: { ref: 'after' } },
  ]
  assert.equal(observedLayer({ steps }, 3), 'frontend')
})
