import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseBenchmark } from '../../src/modules/automation/maintenance/benchmark/input.js'

const executor = { id: 'machine-1', kind: 'local' }
const run = (extra: object = {}) => ({
  id: 'p01-a',
  profile: 'serial',
  pair: 1,
  executor,
  playwright: 'out/p01-a.json',
  ...extra,
})
const trial = (extra: object = {}) => ({
  id: 'control-1',
  profile: 'four',
  plan: 'out/control-plan.json',
  report: 'out/control.json',
  ...extra,
})
const defect = (extra: object = {}) => ({
  id: 'defect-1',
  profile: 'four',
  case: 'ORD-01',
  criterion: 'order.cancel.stock',
  subject: { stage: 'persistence', target: 'order', field: 'stock' },
  normalized: 'out/defect.json',
  ...extra,
})
const laboratory = (extra: object = {}) => ({
  id: 'orders-local',
  product: 'orders',
  version: 'v1',
  environment: 'local',
  capacity: { cores: 8, maxWorkers: 6 },
  reference: 'serial',
  profiles: [
    { id: 'serial', workers: 1, fullyParallel: false },
    { id: 'four', workers: 4, fullyParallel: true },
  ],
  runs: [run()],
  ...extra,
})
const request = (extra: object = {}) => ({
  schema: 1,
  purpose: 'diagnostic',
  laboratories: [laboratory()],
  ...extra,
})
const withLab = (extra: object) => request({ laboratories: [laboratory(extra)] })
const withRun = (extra: object) => withLab({ runs: [run(extra)] })

const nullJob = {
  setup: null,
  runner: null,
  artifacts: null,
  calls: null,
  cpuMs: null,
  peakMemoryMb: null,
  tokens: null,
}
const nullPhases = { preparation: null, transport: null, readback: null, cleanup: null }

test('fills every absent optional field with its neutral default', () => {
  const parsed = parseBenchmark(request())
  assert.deepEqual(parsed.coverage, [])
  const [lab] = parsed.laboratories
  assert.ok(lab)
  assert.equal(lab.nativeProject, '')
  assert.deepEqual([lab.history, lab.groups, lab.controls, lab.defects], [[], [], [], []])
  assert.deepEqual(lab.capacity, {
    cores: 8,
    maxWorkers: 6,
    memoryMb: null,
    workerMemoryMb: null,
  })
  assert.deepEqual(lab.runs[0], {
    id: 'p01-a',
    profile: 'serial',
    pair: 1,
    warmup: false,
    executor,
    playwright: 'out/p01-a.json',
    capture: null,
    job: nullJob,
    phases: nullPhases,
    residue: null,
  })
})

test('keeps every declared optional value, including measured zeros', () => {
  const parsed = parseBenchmark(
    request({
      purpose: 'qualification',
      coverage: ['orders-local', 'absent-lab'],
      laboratories: [
        laboratory({
          nativeProject: 'api',
          capacity: { cores: 8, maxWorkers: 6, memoryMb: 1024.5, workerMemoryMb: 0.5 },
          runs: [
            run({
              warmup: true,
              plan: 'out\\plan.json',
              report: 'out/capture.json',
              job: { setup: 0, runner: 1.5, calls: 3, tokens: 0 },
              phases: { transport: 2.25 },
              residue: { checked: 4, remaining: 4 },
            }),
            run({ id: 'p01-b', profile: 'four', playwright: 'out/p01-b.json' }),
          ],
          history: ['out/old.json'],
          groups: [{ id: 'stock', cases: ['ORD-01', 'ORD-02'] }],
          controls: [trial()],
          defects: [defect()],
        }),
      ],
    }),
  )
  assert.deepEqual(parsed.coverage, ['orders-local', 'absent-lab'])
  const [lab] = parsed.laboratories
  assert.ok(lab)
  assert.equal(lab.nativeProject, 'api')
  assert.equal(lab.capacity.workerMemoryMb, 0.5)
  const [first] = lab.runs
  assert.ok(first)
  assert.equal(first.warmup, true)
  assert.deepEqual(first.capture, {
    id: 'p01-a',
    plan: 'out/plan.json',
    report: 'out/capture.json',
  })
  assert.deepEqual(first.job, { ...nullJob, setup: 0, runner: 1.5, calls: 3, tokens: 0 })
  assert.deepEqual(first.phases, { ...nullPhases, transport: 2.25 })
  assert.deepEqual(first.residue, { checked: 4, remaining: 4 })
  assert.deepEqual(lab.controls[0]?.capture, {
    id: 'control-1',
    plan: 'out/control-plan.json',
    report: 'out/control.json',
  })
  assert.deepEqual(lab.defects[0], {
    id: 'defect-1',
    profile: 'four',
    capture: { id: 'defect-1', normalized: 'out/defect.json' },
    case: 'ORD-01',
    criterion: 'order.cancel.stock',
    subject: { stage: 'persistence', target: 'order', field: 'stock' },
  })
})

test('accepts an empty native project and a warmup sharing profile and pair', () => {
  const parsed = parseBenchmark(
    withLab({
      nativeProject: '',
      runs: [run(), run({ id: 'w', warmup: true, playwright: 'out/w.json' })],
    }),
  )
  assert.equal(parsed.laboratories[0]?.runs.length, 2)
})

test('accepts laboratories that differ only by version', () => {
  const second = laboratory({ id: 'other', version: 'v2', runs: [] })
  const parsed = parseBenchmark(request({ laboratories: [laboratory(), second] }))
  assert.equal(parsed.laboratories.length, 2)
})

const many = <T>(count: number, make: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => make(index))

const refused: [string, unknown, RegExp][] = [
  ['not an object', [], /benchmark must be an object/],
  ['unknown field', request({ extra: 1 }), /unknown field: extra/],
  ['schema', request({ schema: 2 }), /schema must be 1/],
  ['purpose', request({ purpose: 'other' }), /purpose must be one of/],
  ['no laboratories', request({ laboratories: [] }), /must not be empty/],
  ['coverage repeated', request({ coverage: ['a', 'a'] }), /coverage repeats/],
  ['coverage not text', request({ coverage: [1] }), /coverage\[0\]/],
  [
    'too many laboratories',
    request({ laboratories: many(21, (i) => laboratory({ id: 'l' + i })) }),
    /up to 20/,
  ],
  [
    'repeated laboratory id',
    request({ laboratories: [laboratory(), laboratory({ version: 'v2', runs: [] })] }),
    /laboratories repeats an id/,
  ],
  [
    'same product, version and environment',
    request({ laboratories: [laboratory(), laboratory({ id: 'b', runs: [] })] }),
    /one product, version and environment/,
  ],
  ['unknown laboratory field', withLab({ extra: true }), /unknown field: extra/],
  ['missing capacity', withLab({ capacity: undefined }), /capacity must be an object/],
  ['cores zero', withLab({ capacity: { cores: 0, maxWorkers: 6 } }), /cores must be an integer/],
  ['cores too high', withLab({ capacity: { cores: 1025, maxWorkers: 6 } }), /1 to 1024/],
  ['maxWorkers fraction', withLab({ capacity: { cores: 8, maxWorkers: 1.5 } }), /maxWorkers/],
  [
    'negative memory',
    withLab({ capacity: { cores: 8, maxWorkers: 6, memoryMb: -1 } }),
    /memoryMb must be a finite number/,
  ],
  [
    'null memory',
    withLab({ capacity: { cores: 8, maxWorkers: 6, workerMemoryMb: null } }),
    /workerMemoryMb must be a finite number/,
  ],
  [
    'zero worker memory',
    withLab({ capacity: { cores: 8, maxWorkers: 6, workerMemoryMb: 0 } }),
    /workerMemoryMb must be greater than 0/,
  ],
  ['unknown reference', withLab({ reference: 'nine' }), /reference is not a declared profile/],
  [
    'profile above capacity',
    withLab({ capacity: { cores: 8, maxWorkers: 3 } }),
    /more workers than capacity/,
  ],
  [
    'profile workers zero',
    withLab({ profiles: [{ id: 'serial', workers: 0, fullyParallel: false }] }),
    /workers must be an integer/,
  ],
  [
    'profile fullyParallel text',
    withLab({ profiles: [{ id: 'serial', workers: 1, fullyParallel: 'no' }] }),
    /fullyParallel must be a boolean/,
  ],
  [
    'repeated profile',
    withLab({
      profiles: many(2, () => ({ id: 'serial', workers: 1, fullyParallel: false })),
    }),
    /profiles repeats an id/,
  ],
  [
    'too many profiles',
    withLab({ profiles: many(13, (i) => ({ id: 'p' + i, workers: 1, fullyParallel: false })) }),
    /up to 12/,
  ],
  ['unknown run profile', withRun({ profile: 'nine' }), /cites an unknown profile/],
  [
    'unknown control profile',
    withLab({ controls: [trial({ profile: 'nine' })] }),
    /cites an unknown profile/,
  ],
  [
    'unknown defect profile',
    withLab({ defects: [defect({ profile: 'nine' })] }),
    /cites an unknown profile/,
  ],
  [
    'repeated run id',
    withLab({ runs: [run(), run({ pair: 2, playwright: 'out/b.json' })] }),
    /runs repeats an id/,
  ],
  ['too many runs', withLab({ runs: many(201, (i) => run({ id: 'r' + i })) }), /up to 200/],
  [
    'two measured runs for a pair',
    withLab({ runs: [run(), run({ id: 'b', playwright: 'out/b.json' })] }),
    /two measured runs/,
  ],
  ['pair zero', withRun({ pair: 0 }), /pair must be an integer from 1 to 1000/],
  ['pair too high', withRun({ pair: 1001 }), /pair must be an integer/],
  ['warmup text', withRun({ warmup: 'yes' }), /warmup must be a boolean/],
  ['executor kind', withRun({ executor: { id: 'm', kind: 'cloud' } }), /kind must be one of/],
  ['missing executor', withRun({ executor: undefined }), /executor must be an object/],
  ['private path', withRun({ playwright: '.env' }), /relative path inside the project/],
  ['outside path', withRun({ playwright: '../a.json' }), /relative path inside the project/],
  ['plan without report', withRun({ plan: 'out/a.json' }), /requires plan with report/],
  ['report without plan', withRun({ report: 'out/a.json' }), /requires plan with report/],
  [
    'both capture forms',
    withRun({ plan: 'a.json', report: 'b.json', normalized: 'c.json' }),
    /requires plan with report/,
  ],
  ['unknown job field', withRun({ job: { money: 1 } }), /unknown field: money/],
  ['negative job time', withRun({ job: { setup: -1 } }), /job.setup must be a finite number/],
  ['infinite job time', withRun({ job: { cpuMs: Infinity } }), /job.cpuMs/],
  ['text job time', withRun({ job: { artifacts: '1' } }), /job.artifacts/],
  ['fractional calls', withRun({ job: { calls: 1.5 } }), /job.calls must be an integer/],
  ['unsafe tokens', withRun({ job: { tokens: 2 ** 53 } }), /job.tokens must be an integer/],
  ['unknown phase', withRun({ phases: { runner: 1 } }), /unknown field: runner/],
  ['negative phase', withRun({ phases: { cleanup: -0.1 } }), /phases.cleanup/],
  ['partial residue', withRun({ residue: { checked: 1 } }), /requires the field remaining/],
  [
    'residue above checked',
    withRun({ residue: { checked: 1, remaining: 2 } }),
    /remaining must be an integer from 0 to 1/,
  ],
  [
    'fractional residue',
    withRun({ residue: { checked: 1.5, remaining: 0 } }),
    /checked must be an integer/,
  ],
  ['history repeats a run report', withLab({ history: ['out\\p01-a.json'] }), /declared twice/],
  ['history repeats itself', withLab({ history: ['h.json', 'h.json'] }), /declared twice/],
  [
    'report shared across laboratories',
    request({ laboratories: [laboratory(), laboratory({ id: 'b', version: 'v2' })] }),
    /declared twice/,
  ],
  ['too much history', withLab({ history: many(101, (i) => 'h' + i + '.json') }), /up to 100/],
  [
    'case in two groups',
    withLab({
      groups: [
        { id: 'a', cases: ['ORD-01'] },
        { id: 'b', cases: ['ORD-01'] },
      ],
    }),
    /repeats a case/,
  ],
  ['empty group', withLab({ groups: [{ id: 'a', cases: [] }] }), /must not be empty/],
  ['bad group case', withLab({ groups: [{ id: 'a', cases: ['ORD 01'] }] }), /must be a case ID/],
  [
    'repeated group',
    withLab({
      groups: [
        { id: 'a', cases: ['ORD-01'] },
        { id: 'a', cases: ['ORD-02'] },
      ],
    }),
    /groups repeats an id/,
  ],
  [
    'control without source',
    withLab({ controls: [{ id: 'c', profile: 'four' }] }),
    /controls\[0\] requires plan with report/,
  ],
  [
    'defect without source',
    withLab({ defects: [defect({ normalized: undefined })] }),
    /defects\[0\] requires plan with report/,
  ],
  ['repeated control', withLab({ controls: [trial(), trial()] }), /controls repeats an id/],
  ['repeated defect', withLab({ defects: [defect(), defect()] }), /defects repeats an id/],
  [
    'too many controls',
    withLab({ controls: many(201, (i) => trial({ id: 'c' + i })) }),
    /up to 200/,
  ],
  ['bad defect case', withLab({ defects: [defect({ case: '-1' })] }), /case must be a case ID/],
  [
    'bad defect stage',
    withLab({ defects: [defect({ subject: { stage: 'ui', target: 'a', field: 'b' } })] }),
    /stage must be one of/,
  ],
  [
    'control with a defect field',
    withLab({ controls: [trial({ case: 'ORD-01' })] }),
    /unknown field: case/,
  ],
]

test('refuses every malformed or inconsistent request', () => {
  for (const [name, value, message] of refused)
    assert.throws(() => parseBenchmark(value), message, name)
})
