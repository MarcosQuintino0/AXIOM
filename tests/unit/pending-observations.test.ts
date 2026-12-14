import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspectPending, interruptedChecks } from '../../src/tools/browser.js'
import type { ExperimentStep } from '../../src/modules/planning-types.js'

const request = { action: 'api', saveAs: 'receipt' }
const observations = [{ ...request, step: 1, value: { status: 200, body: { total: 12 } } }]
const status = { ref: 'receipt', path: ['status'] }
const total = { ref: 'receipt', path: ['body', 'total'] }
const equals = (actual: unknown, expected: unknown) => ({
  action: 'assert',
  operator: 'equals',
  actual,
  expected,
})

function afterError(...steps: ExperimentStep[]) {
  return interruptedChecks(
    { steps: [request, { action: 'click' }, ...steps] },
    { status: 'error', observations, error: { step: 2, action: 'click' } },
  )
}

function afterFailure(...steps: ExperimentStep[]) {
  return inspectPending(
    { steps: [request, equals(total, 10), ...steps] },
    { status: 'failed', observations, error: { step: 2, action: 'assert' } },
  )
}

test('a status alert requires a direct reference and a valid comparison of the captured response', () => {
  const hints = afterError(
    equals({ ...status, literal: true }, 404),
    equals({ ...status, column: 0 }, 404),
    equals({ ...status, aggregate: 'count' }, 404),
    { ...equals(status, 404), eventuallyMs: 500 },
    equals(status, 404),
  )
  assert.deepEqual(hints, [{ step: 7, source: 1, actual: 200, expected: 404 }])
})

test('a missing or reused reference after interruption cannot identify an earlier response', () => {
  assert.deepEqual(
    afterError(equals({ ...status, ref: 'missing' }, 404), request, equals(status, 404)),
    [],
  )
})

test('a recorded read cannot replace a screen target or accept a wait window', () => {
  const checks = afterFailure(
    equals({ target: '' }, total),
    equals({ target: null }, total),
    { ...equals(total, 12), eventuallyMs: 200 },
    equals(total, 12),
  )
  assert.deepEqual(checks, [{ step: 6, operator: 'equals', pass: true, refs: ['receipt'] }])
})

test('a literal object with the same name as a capture does not become a second reference', () => {
  const checks = afterFailure(equals(total, { ref: 'receipt', literal: true }))
  assert.deepEqual(checks, [{ step: 3, operator: 'equals', pass: false, refs: ['receipt'] }])
})
