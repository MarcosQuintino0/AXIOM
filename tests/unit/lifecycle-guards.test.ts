import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { ExperimentStep } from '../../src/contracts/planning.js'
import {
  guardCoverage,
  refreshGuards,
  type SealedVerification,
  verificationGuards,
} from '../../src/modules/lifecycle/guards.js'

const ready = { action: 'assert', actual: { target: '#ready' }, operator: 'equals', expected: 'On' }
const count = { action: 'assert', actual: { target: '#count' }, operator: 'equals', expected: '2' }
const central = {
  action: 'assert',
  actual: { target: '#status' },
  operator: 'equals',
  expected: 'Saved',
}
const prepare = { action: 'click', target: '#prepare' }
const reload = { action: 'reload' }
const next = { action: 'navigate', url: '/next' }

/** Seal a failed verification whose assertions before the last step were observed as passed. */
function sealed(steps: ExperimentStep[], unobserved: number[] = []): SealedVerification {
  const last = steps.length
  const observations = steps.flatMap(({ action }, index) =>
    action === 'assert' && index + 1 < last && !unobserved.includes(index + 1)
      ? [{ step: index + 1, action: 'assert', value: { passed: true } }]
      : [],
  )
  return {
    plan: { steps },
    result: {
      status: 'failed',
      observations,
      error: { step: last, action: 'assert', operator: 'equals', actual: 'Pending' },
    },
    central: last,
  }
}

test('accepts a regression that repeats the guard among extra preparation and navigation', () => {
  const original = sealed([ready, central])
  const candidate = [
    prepare,
    { action: 'wait', target: '#ready[data-loaded]' },
    ready,
    reload,
    central,
  ]
  assert.deepEqual(guardCoverage(original, candidate), { preserved: false, missing: [1] })
  const updated = refreshGuards(original, candidate)
  assert.deepEqual(updated.slice(-3), [reload, ready, central])
  assert.deepEqual(guardCoverage(original, updated), {
    preserved: true,
    guards: [{ original: 1, regression: 5 }],
  })
})

test('rejects a regression that keeps the central assertion but drops the sealed guard', () => {
  assert.deepEqual(guardCoverage(sealed([ready, central]), [prepare, reload, central]), {
    preserved: false,
    missing: [1],
  })
})

test('does not mistake a wait on the guarded element for the guard assertion', () => {
  const waits = [
    { action: 'wait', target: '#ready' },
    { action: 'wait', target: '#ready', state: 'visible' },
  ]
  assert.deepEqual(guardCoverage(sealed([ready, central]), [...waits, central]), {
    preserved: false,
    missing: [1],
  })
})

test('requires the same operator and expected value, not only the same element', () => {
  const weaker = { ...ready, operator: 'notEquals', expected: 'Off' }
  assert.deepEqual(guardCoverage(sealed([ready, central]), [weaker, central]), {
    preserved: false,
    missing: [1],
  })
})

test('matches observation sources while ignoring the saved observation name', () => {
  const read = { action: 'text', target: '#total', saveAs: 'total' }
  const guard = { action: 'assert', actual: { ref: 'total' }, operator: 'equals', expected: '10' }
  const original = sealed([read, guard, central])
  const renamed = [{ ...read, saveAs: 'sum' }, { ...guard, actual: { ref: 'sum' } }, central]
  assert.deepEqual(guardCoverage(original, renamed), {
    preserved: true,
    guards: [{ original: 2, regression: 2 }],
  })
  const otherSource = [{ ...read, target: '#subtotal' }, guard, central]
  assert.deepEqual(guardCoverage(original, otherSource), { preserved: false, missing: [2] })
  assert.deepEqual(guardCoverage(original, [read, ...otherSource]), {
    preserved: false,
    missing: [2],
  })
  const unresolved = [{ ...guard, actual: { ref: 'missing' } }, central]
  assert.deepEqual(guardCoverage(original, unresolved), { preserved: false, missing: [2] })
})

test('requires distinct guards in their original order', () => {
  const original = sealed([ready, count, central])
  assert.deepEqual(guardCoverage(original, [count, ready, central]), {
    preserved: false,
    missing: [2],
  })
  assert.deepEqual(guardCoverage(original, [ready, prepare, count, central]), {
    preserved: true,
    guards: [
      { original: 1, regression: 1 },
      { original: 2, regression: 3 },
    ],
  })
})

test('requires each occurrence of a guard repeated around a navigation', () => {
  const original = sealed([ready, next, ready, central])
  assert.deepEqual(guardCoverage(original, [ready, next, central]), {
    preserved: false,
    missing: [3],
  })
  assert.deepEqual(guardCoverage(original, [prepare, ready, next, ready, central]), {
    preserved: true,
    guards: [
      { original: 1, regression: 2 },
      { original: 3, regression: 4 },
    ],
  })
})

test('rejects a guard observed in a different document before navigation', () => {
  assert.deepEqual(guardCoverage(sealed([next, ready, central]), [ready, next, central]), {
    preserved: false,
    missing: [2],
  })
})

test('counts only regression assertions before the central assertion', () => {
  assert.deepEqual(guardCoverage(sealed([ready, central]), [central, ready], 1), {
    preserved: false,
    missing: [1],
  })
})

test('selects guards by behavioral evidence that held in the sealed run', () => {
  const request = { action: 'api', method: 'GET', url: '/items', saveAs: 'items' }
  const transport = {
    action: 'assert',
    actual: { ref: 'items', path: ['status'] },
    operator: 'equals',
    expected: 200,
  }
  const body = { ...transport, actual: { ref: 'items', path: ['body', 'total'] }, expected: 2 }
  const steps = [request, transport, body, ready, central, count]
  assert.deepEqual(verificationGuards(sealed(steps.slice(0, 5))), [3, 4])
  assert.deepEqual(verificationGuards({ ...sealed(steps.slice(0, 5), [4]), plan: { steps } }), [3])
  const waitOnly = sealed([prepare, { action: 'wait', target: '#ready' }, central])
  assert.deepEqual(verificationGuards(waitOnly), [])
})
