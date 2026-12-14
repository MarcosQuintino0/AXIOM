import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
const normal: FormMeasurements = {
  visible: true,
  disabled: false,
  contrast: 5,
  centerReceivesPointer: true,
  clippedX: false,
  clippedY: false,
  tabIndex: 0,
}
const cases = [
  { measurements: normal, expected: [] },
  { measurements: { ...normal, contrast: 4.5 }, expected: [] },
  { measurements: { ...normal, contrast: 4.49 }, expected: ['contrast'] },
  {
    measurements: { ...normal, centerReceivesPointer: false, tabIndex: -1 },
    expected: ['pointer', 'keyboard'],
  },
  { measurements: { ...normal, tabIndex: -1, disabled: true }, expected: [] },
  { measurements: { ...normal, clippedY: true }, expected: ['clipping'] },
  { measurements: { ...normal, contrast: 2, visible: false }, expected: [] },
  {
    measurements: { ...normal, contrast: 2, clippedX: true, tabIndex: -1 },
    expected: ['contrast', 'clipping', 'keyboard'],
  },
]

function run(volume: number) {
  const startedAt = new Date(performance.timeOrigin).toISOString()
  const startupMs = performance.now()
  const signals = []
  let passed = 0
  for (let index = 0; index < volume; index++) {
    const scenario = cases[index % cases.length]
    if (!scenario) throw new Error('Missing synthetic form scenario.')
    const found = classifyFormSignals(index, button, scenario.measurements)
    if (found.map((signal) => signal.reason).join(',') === scenario.expected.join(',')) passed++
    signals.push(...found)
  }
  const processingMs = performance.now() - startupMs
  const dir = mkdtempSync(join(tmpdir(), 'qa-form-scale-'))
  try {
    const file = join(dir, 'signals.json')
    writeFileSync(file, JSON.stringify(signals))
    return {
      volume,
      startedAt,
      startupMs,
      processingMs,
      durationMs: performance.now(),
      peakRssBytes: process.resourceUsage().maxRSS * 1024,
      storageBytes: statSync(file).size,
      passed,
      signals: signals.length,
    }
  } finally {
    rmSync(dir, { force: true, recursive: true })
  }
}

const volume = Number(process.argv[2])
if (!Number.isSafeInteger(volume) || volume < 1 || volume > 100000)
  throw new Error('Invalid benchmark volume.')
console.log(JSON.stringify(run(volume)))
