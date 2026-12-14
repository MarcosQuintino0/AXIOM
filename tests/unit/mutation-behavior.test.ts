import assert from 'node:assert/strict'
import test from 'node:test'

import { policy } from '../../src/core/policy.js'
import type { Mission } from '../../src/core/types.js'
import {
  classifyFormSignals,
  type FormElementFacts,
  type FormMeasurements,
} from '../../src/tools/form-signals.js'

const mission: Mission = {
  mode: 'explore',
  environment: 'lab',
  authorized: true,
  url: 'http://localhost:3000/lab',
  prompt: 'Check invoice totals',
}

test('a missing mission URL reports a configuration error before parsing the URL', () => {
  const { url: _url, ...missingUrl } = mission
  assert.throws(() => policy(missingUrl), {
    name: 'Error',
    message: 'Mission URL is required for execution',
  })
})

test('a missing prompt reports the same mission error as an empty prompt', () => {
  const { prompt: _prompt, ...missingPrompt } = mission
  assert.throws(() => policy(missingPrompt), { name: 'Error', message: 'Modo ou missão inválidos' })
})

test('a negative tab index is a keyboard finding only for interactive elements', () => {
  const label: FormElementFacts = {
    type: 'label',
    interactive: false,
    text: true,
    large: false,
    custom: false,
    hidden: false,
  }
  const measurements: FormMeasurements = {
    visible: true,
    disabled: false,
    contrast: 5,
    centerReceivesPointer: true,
    clippedX: false,
    clippedY: false,
    tabIndex: -1,
  }
  assert.deepEqual(classifyFormSignals(3, label, measurements), [])
  const control = { ...label, interactive: true, type: 'button' }
  assert.deepEqual(classifyFormSignals(3, control, measurements), [
    { position: 3, type: 'button', reason: 'keyboard', measured: -1 },
  ])
  assert.deepEqual(classifyFormSignals(3, control, { ...measurements, tabIndex: undefined }), [])
})
