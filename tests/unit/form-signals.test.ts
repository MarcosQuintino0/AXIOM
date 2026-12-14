import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  classifyFormSignals,
  type FormElementFacts,
  type FormMeasurements,
} from '../../src/tools/form-signals.js'

const button: FormElementFacts = {
  type: 'button',
  interactive: true,
  text: true,
  large: false,
  custom: false,
  hidden: false,
}
const measured: FormMeasurements = {
  visible: true,
  disabled: false,
  contrast: 2.99,
  centerReceivesPointer: false,
  clippedX: true,
  clippedY: true,
  tabIndex: -1,
}

test('reports signals in audit order with the measured values and horizontal clipping precedence', () => {
  assert.deepEqual(classifyFormSignals(5, button, measured), [
    { position: 5, type: 'button', reason: 'contrast', measured: 2.99 },
    { position: 5, type: 'button', reason: 'pointer', measured: false },
    { position: 5, type: 'button', reason: 'clipping', measured: 'horizontal' },
    { position: 5, type: 'button', reason: 'keyboard', measured: -1 },
  ])
})

test('uses the normal and large text contrast thresholds and accepts the boundary', () => {
  const readable = {
    ...measured,
    centerReceivesPointer: null,
    clippedX: false,
    clippedY: false,
    tabIndex: 0,
  }
  const large = { ...button, large: true }
  assert.deepEqual(classifyFormSignals(1, large, { ...readable, contrast: 3 }), [])
  assert.equal(classifyFormSignals(1, large, readable)[0]?.reason, 'contrast')
  assert.deepEqual(classifyFormSignals(1, button, { ...readable, contrast: 4.5 }), [])
  assert.equal(
    classifyFormSignals(1, button, { ...readable, contrast: 4.49 })[0]?.reason,
    'contrast',
  )
  assert.deepEqual(classifyFormSignals(1, button, { ...readable, contrast: null }), [])
})

test('excludes custom controls from contrast and pointer rules', () => {
  const input = { ...button, type: 'input', custom: true }
  assert.deepEqual(classifyFormSignals(1, input, { ...measured, clippedX: false }), [
    { position: 1, type: 'input', reason: 'clipping', measured: 'vertical' },
    { position: 1, type: 'input', reason: 'keyboard', measured: -1 },
  ])
})

test('skips invisible, hidden and disabled elements', () => {
  assert.deepEqual(classifyFormSignals(1, button, { ...measured, visible: false }), [])
  assert.deepEqual(classifyFormSignals(1, { ...button, hidden: true }, measured), [])
  assert.deepEqual(classifyFormSignals(1, button, { ...measured, disabled: true }), [])
})
