import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'

import { countMutants, summarizePilot } from '../../scripts/mutation/summary.js'

const core = 'src/core/policy.ts'
const tool = 'src/tools/form-signals.ts'
const rows = (file: string, ...statuses: string[]) =>
  statuses.map((status) => ({ fileName: join(process.cwd(), file), status }))

test('timeouts, ignored mutants and missing coverage remain in the generated denominator', () => {
  const sample = rows(
    core,
    'Killed',
    'Survived',
    'NoCoverage',
    'Timeout',
    'Ignored',
    'RuntimeError',
  )
  assert.deepEqual(countMutants(sample, 90), {
    generated: 6,
    killed: 1,
    survived: 1,
    noCoverage: 1,
    timeout: 1,
    other: 2,
    killedPercent: 16.67,
    calibrationTarget: 90,
    meetsTarget: false,
  })
})

test('the overall mutation target cannot conceal a critical file below its own threshold', () => {
  const sample = [...rows(core, 'Killed', 'Killed', 'Survived'), ...rows(tool, 'Killed', 'Killed')]
  const { files, total } = summarizePilot(sample, [core, tool])
  assert.equal(total.killedPercent, 80)
  assert.equal(total.meetsTarget, true)
  assert.deepEqual(
    files.map((row) => [row.calibrationTarget, row.meetsTarget]),
    [
      [90, false],
      [80, true],
    ],
  )
  assert.throws(() => summarizePilot(sample, [core]), /Unplanned source/)
  assert.throws(() => summarizePilot(rows(tool, 'Killed'), [core, tool]), /No mutants/)
})
