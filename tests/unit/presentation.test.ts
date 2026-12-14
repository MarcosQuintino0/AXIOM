import assert from 'node:assert/strict'
import test from 'node:test'

import { concise } from '../../src/core/presentation.js'

test('preserves captured values and projects only the compact observation and risk fields', () => {
  const payload = { status: 200, body: { extra: ['item', 2] }, metadata: null }
  const networkWarning = { message: 'pending response', session: 'secondary', request: 'R1' }
  const result = {
    id: 'E1',
    status: 'failed',
    observations: [
      { step: 1, action: 'api', value: payload, saveAs: 'response', durationMs: 30 },
      { step: 2, action: 'snapshot', value: null },
      { step: 3, action: 'text', value: '' },
      { step: 4, action: 'database', value: 0 },
      { step: 5, action: 'inspect', value: false },
      { step: 6, action: 'cells', value: [1, 'item', null] },
      { step: 7, action: 'click' },
      { step: 8, action: 'assert' },
    ],
    riskEvidence: [{ risk: 'R1', step: 8, outcome: 'passed', failureKey: 'hash' }],
    unsettledNetwork: [networkWarning],
    uncheckedAssertions: [9],
    finalSnapshot: { aria: 'Final view' },
    error: { step: 9, action: 'assert', actual: false, expected: true, extra: 'context' },
    message: 'fallback',
    artifacts: { screenshot: 'screenshot.png' },
    durationMs: 50,
    remainingRuns: 11,
  } as const

  const view = concise(result)
  assert.deepEqual(view, {
    id: 'E1',
    status: 'failed',
    observations: [
      { step: 1, action: 'api', value: payload, saveAs: 'response' },
      { step: 2, action: 'snapshot', value: null, saveAs: undefined },
      { step: 3, action: 'text', value: '', saveAs: undefined },
      { step: 4, action: 'database', value: 0, saveAs: undefined },
      { step: 5, action: 'inspect', value: false, saveAs: undefined },
      { step: 6, action: 'cells', value: [1, 'item', null], saveAs: undefined },
    ],
    riskEvidence: [{ risk: 'R1', step: 8, outcome: 'passed' }],
    unsettledNetwork: [networkWarning],
    uncheckedAssertions: [9],
    passedAssertions: [8],
    finalSnapshot: { aria: 'Final view' },
    error: result.error,
    logs: undefined,
    durationMs: 50,
    remainingRuns: 11,
  })
  assert.equal(view.observations?.[0]?.value, payload)
  assert.equal(result.observations[0].durationMs, 30)
  assert.equal(result.riskEvidence[0].failureKey, 'hash')
})

test('retains values at both character limits and points to omitted steps and the final snapshot', () => {
  const first = 'a'.repeat(5998)
  const second = 'b'.repeat(5998)
  const oversized = 'c'.repeat(5999)
  const finalSnapshot = { status: null, aria: 'loaded' }
  const result = {
    id: 'E1',
    observations: [
      { step: 1, action: 'text', value: oversized },
      { step: 2, action: 'text', value: first },
      { step: 3, action: 'text', value: first },
      { step: 4, action: 'text', value: second },
      { step: 5, action: 'inspect', value: false },
    ],
    finalSnapshot,
  }

  const view = concise(result)
  assert.deepEqual(
    view.observations?.map(({ value }) => value),
    [
      { omitted: true, characters: 6001, read: 'evidence E1 1' },
      first,
      { sameAs: 2 },
      second,
      { omitted: true, characters: 5, read: 'evidence E1 5' },
    ],
  )
  assert.deepEqual(view.finalSnapshot, {
    omitted: true,
    characters: JSON.stringify(finalSnapshot).length,
    read: 'evidence E1',
    status: null,
  })
})

test('uses all recorded actions to decide whether to include the final snapshot', () => {
  const finalSnapshot = { aria: 'Final view' }
  const apiEvidence = { action: 'api', step: 2, value: { status: 200, body: null } }
  const assertion = { action: 'assert', step: 3, value: true }
  const observations = [apiEvidence, assertion]

  const apiOnly = concise({ observations, finalSnapshot })
  assert.equal(apiOnly.finalSnapshot, undefined)
  assert.deepEqual(apiOnly.passedAssertions, [3])
  assert.deepEqual(apiOnly.observations, [{ ...apiEvidence, saveAs: undefined }])
  assert.equal(
    concise({
      observations: [{ action: 'navigate', step: 1 }, ...observations],
      finalSnapshot,
    }).finalSnapshot,
    finalSnapshot,
  )
  assert.equal(concise({ observations: [assertion], finalSnapshot }).finalSnapshot, finalSnapshot)
})

test('keeps the last four diagnostic logs intact and uses the failure message as a fallback', () => {
  const warning = { type: 'proxy-warning', sequence: 3 }
  const error = { type: 'PAGEERROR', sequence: 4 }
  const result = {
    error: null,
    message: 'Experiment stopped',
    unsettledNetwork: [],
    riskEvidence: [],
    logs: [
      { type: 'error', sequence: 1 },
      { type: 'warning', sequence: 2 },
      warning,
      error,
      { type: 'success', sequence: 5 },
      { type: 'warning', sequence: 6 },
      { type: 'error', sequence: 7 },
      { type: 'info', sequence: 8 },
    ],
  }

  const view = concise(result)
  assert.equal(view.error, 'Experiment stopped')
  assert.deepEqual(view.logs, [warning, error, result.logs[5], result.logs[6]])
  assert.equal(view.logs?.[0], warning)
  assert.deepEqual(view.riskEvidence, [])
  assert.equal(Object.hasOwn(view, 'unsettledNetwork'), false)
})

test('keeps the shape of a result with absent observations and diagnostics', () => {
  const view = concise({ observations: null, logs: null, riskEvidence: null, finalSnapshot: null })

  assert.equal(view.observations, undefined)
  assert.equal(view.logs, undefined)
  assert.equal(view.finalSnapshot, null)
  assert.equal(Object.hasOwn(view, 'passedAssertions'), false)
  assert.equal(Object.hasOwn(view, 'riskEvidence'), false)
  assert.deepEqual(concise({ observations: [], logs: [] }).observations, [])
})
