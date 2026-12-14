import assert from 'node:assert/strict'
import test from 'node:test'

import { isRecord } from '../../src/contracts/record.js'
import { missing, observed, project } from '../../src/modules/comparison/observed.js'
import { interruptedChecks } from '../../src/tools/browser-diagnostics.js'
import { errorMessage } from '../../src/tools/browser-operation.js'
import { assertionComparator, isObjectLike, savedValue } from '../../src/tools/browser-values.js'

test('an indexed observation accepts arrays while a JSON record excludes them', () => {
  const rows = [{ price: 4 }, { price: 6 }]
  assert.equal(isRecord(rows), false)
  assert.equal(isObjectLike(rows), true)
  assert.equal(project(rows, [0, 'price']), 4)
  assert.equal(project(rows, [2]), missing)
  assert.equal(project(null, ['price']), missing)
  const equal = assertionComparator('sameMultiset')
  assert.ok(equal)
  assert.equal(equal([null, rows], [null, [{ price: 4 }, { price: 6 }]]), true)
  assert.equal(equal([{ b: 1, a: 2 }], [{ a: 2, b: 1 }]), true)
})

test('saved observations distinguish missing fields, invalid rows and zero', () => {
  const saved = new Map<string, unknown>([
    ['catalog', [null]],
    ['totals', [{ amount: 0 }]],
  ])
  assert.throws(() => savedValue({ ref: 'catalog', column: 'amount' }, saved), /Missing column/)
  assert.throws(() => savedValue({ ref: 'totals', column: 'other' }, saved), /Missing column/)
  assert.throws(
    () => savedValue({ ref: 'catalog', path: [0, 'value'] }, saved),
    /path does not exist/,
  )
  assert.throws(() => savedValue({ ref: 'catalog', path: [5] }, saved), /path does not exist/)
  assert.equal(savedValue({ ref: 'totals', column: 'amount', aggregate: 'sum' }, saved), 0)
})

test('replay projections preserve incomplete observations and explicit assertion success', () => {
  const read = (action: string, value: unknown) =>
    observed(
      {
        side: 'baseline',
        indexes: [1],
        result: { status: 'passed', observations: [{ step: 1, action, value }] },
      },
      1,
    )
  assert.deepEqual(read('assert', null), { passed: true })
  assert.deepEqual(read('assert', { actual: 4 }), { passed: true, actual: 4 })
  assert.equal(read('database', null), missing)
  assert.equal(read('database', { hasMore: true }), missing)
  assert.equal(read('networkWait', undefined), missing)
})

test('malformed steps never fabricate pending checks or hide non-Error causes', () => {
  const error = { status: 'error', error: { step: 1, action: 'click' } }
  assert.deepEqual(interruptedChecks({ steps: [null] }, error), [])
  assert.deepEqual(interruptedChecks({ steps: [{ action: 'read' }] }, error), [])
  assert.deepEqual(interruptedChecks({ steps: [{ action: 'click' }, null] }, error), [])
  assert.equal(errorMessage('missing field'), 'missing field')
  assert.equal(errorMessage({ message: 'invalid row' }), 'invalid row')
  assert.equal(errorMessage({ code: 404 }), '[object Object]')
})
