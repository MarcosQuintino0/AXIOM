import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import { parseBenchmark } from '../../src/modules/automation/maintenance/benchmark/input.js'
import { loadLaboratory } from '../../src/modules/automation/maintenance/benchmark/load.js'
import type { LaboratoryRequest } from '../../src/modules/automation/maintenance/benchmark/model.js'
import { capture, CASE, match, mismatch, workspace } from '../support/maintenance-fixtures.js'

type Capture = ReturnType<typeof capture>

interface Native {
  status?: string
  retry?: number
  title?: string
  config?: object
  duration?: number
}

function native(options: Native = {}) {
  const { status = 'passed', retry = 0, duration = 100 } = options
  const { title = 'cancels [' + CASE + ']', config = { workers: 1, fullyParallel: false } } =
    options
  const startTime = '2026-01-02T03:04:05.000Z'
  const result = { workerIndex: 0, parallelIndex: 0, status, retry, startTime, duration: 5 }
  const tests = [{ projectName: '', expectedStatus: 'passed', results: [result] }]
  return {
    config,
    errors: [],
    stats: { startTime, duration },
    suites: [{ specs: [{ title, file: 'orders.spec.ts', tests }] }],
  }
}

/** Save the files of each run and return a parsed laboratory that cites them. */
function bench(t: TestContext) {
  const { root, save } = workspace(t)
  let serial = 0
  const files = (id: string, run: Capture) => ({
    plan: save('bench/' + id + '-plan.json', run.plan),
    report: save('bench/' + id + '-capture.json', run.report),
  })
  const run = (id: string, captured: Capture | null, report: object = {}, extra: object = {}) => {
    serial += 1
    return {
      id,
      profile: 'serial',
      pair: serial,
      executor: { id: 'machine', kind: 'local' },
      playwright: save('bench/' + id + '.json', { ...native({ duration: serial }), ...report }),
      ...(captured && files(id, captured)),
      ...extra,
    }
  }
  const laboratory = (runs: object[], extra: object = {}): LaboratoryRequest => {
    const [lab] = parseBenchmark({
      schema: 1,
      purpose: 'diagnostic',
      laboratories: [
        {
          id: 'lab',
          product: 'reservas',
          version: 'v1',
          environment: 'local',
          capacity: { cores: 4, maxWorkers: 4 },
          reference: 'serial',
          profiles: [{ id: 'serial', workers: 1, fullyParallel: false }],
          runs,
          ...extra,
        },
      ],
    }).laboratories
    assert.ok(lab)
    return lab
  }
  return { root, save, files, run, laboratory }
}

const passing = (run: string, identity: { delivery?: string; testRevision?: string } = {}) =>
  capture([{ readings: [match()] }], { run, ...identity })

test('loads consistent evidence without issues, with history, controls and defects', async (t) => {
  const { root, save, files, run, laboratory } = bench(t)
  const converted = passing('run-d')
  const saved = convertApiCapture({ ...converted.plan, report: converted.report })
  const lab = laboratory([run('a', passing('run-a')), run('b', passing('run-b'))], {
    history: [save('bench/old.json', native({ duration: 999 }))],
    controls: [{ id: 'c', profile: 'serial', ...files('c', passing('run-c', { delivery: 'v2' })) }],
    defects: [
      {
        id: 'd',
        profile: 'serial',
        case: CASE,
        criterion: 'RES-01',
        subject: { stage: 'persistence', target: 'reserva', field: 'status' },
        normalized: save('bench/d.json', saved),
      },
    ],
  })
  const loaded = await loadLaboratory(root, lab)
  assert.equal(loaded.request, lab)
  assert.deepEqual(
    loaded.runs.map(({ issues }) => issues),
    [[], []],
  )
  assert.equal(loaded.runs[0]?.evidence?.id, 'a')
  assert.equal(loaded.runs[0]?.native.results.length, 1)
  assert.deepEqual(
    loaded.history.map(({ durationMs }) => durationMs),
    [999],
  )
  assert.equal(loaded.controls[0]?.evidence.batch.delivery, 'v2')
  assert.equal(loaded.defects[0]?.evidence.id, 'd')
  assert.equal(loaded.defects[0]?.request.case, CASE)
})

test('marks a run without capture and every weak native setting', async (t) => {
  const { root, run, laboratory } = bench(t)
  const lab = laboratory([
    run('unknown', null, { config: {} }),
    run(
      'differs',
      null,
      { config: { workers: 2, fullyParallel: true } },
      { executor: { id: 'generator', kind: 'synthetic' } },
    ),
    run('empty', null, { suites: [] }),
    run('unnamed', null, {
      suites: native({ title: 'no identity' }).suites,
      errors: [{ message: 'global setup failed' }],
    }),
  ])
  const loaded = await loadLaboratory(root, lab)
  assert.deepEqual(
    loaded.runs.map(({ issues }) => issues),
    [
      ['capture-missing', 'parallel-unknown', 'workers-unknown'],
      ['capture-missing', 'executor-synthetic', 'parallel-differ', 'workers-differ'],
      ['capture-missing', 'no-results'],
      ['capture-missing', 'no-results', 'runner-error', 'unidentified-tests'],
    ],
  )
})

test('marks captures of another scope, delivery, project or test revision', async (t) => {
  const { root, run, laboratory } = bench(t)
  const scoped = (id: string, change: object) => {
    const value = passing('run-' + id)
    const scope = { ...value.plan.scope, ...change }
    return { plan: { ...value.plan, scope }, report: { ...value.report, scope } }
  }
  const named = capture([{ readings: [match()], native: { project: 'api' } }], { run: 'run-p' })
  const declared = { ...named.plan, nativeProject: 'api' }
  const lab = laboratory([
    run('ref', passing('run-ref')),
    run('product', scoped('product', { product: 'orders' })),
    run('environment', scoped('environment', { environment: 'ci' })),
    run('delivery', passing('run-v2', { delivery: 'v2' })),
    run('revision', passing('run-r2', { testRevision: 'suite-2' })),
    run('project', { ...named, plan: declared }),
  ])
  const loaded = await loadLaboratory(root, lab)
  assert.deepEqual(
    loaded.runs.map(({ issues }) => issues),
    [
      [],
      ['capture-scope-differs'],
      ['capture-scope-differs'],
      ['capture-delivery-differs'],
      ['test-revision-differs'],
      ['capture-project-differs'],
    ],
  )
})

test('takes the test revision from the first captured reference run', async (t) => {
  const { root, run, laboratory } = bench(t)
  const profiles = [
    { id: 'serial', workers: 1, fullyParallel: false },
    { id: 'other', workers: 1, fullyParallel: false },
  ]
  const lab = laboratory(
    [
      run('x', passing('run-x', { testRevision: 'suite-2' }), {}, { profile: 'other' }),
      run('y', null),
      run('z', passing('run-z')),
    ],
    { profiles },
  )
  const loaded = await loadLaboratory(root, lab)
  assert.deepEqual(
    loaded.runs.map(({ issues }) => issues),
    [['test-revision-differs'], ['capture-missing'], []],
  )
  const noReference = laboratory([run('w', passing('run-w'), {}, { profile: 'other' })], {
    profiles,
  })
  assert.deepEqual((await loadLaboratory(root, noReference)).runs[0]?.issues, [])
})

test('flags every run that shares a capture run name, also with a control', async (t) => {
  const { root, files, run, laboratory } = bench(t)
  const lab = laboratory(
    [run('a', passing('same')), run('b', passing('same')), run('c', passing('trial'))],
    { controls: [{ id: 'k', profile: 'serial', ...files('k', passing('trial')) }] },
  )
  const loaded = await loadLaboratory(root, lab)
  assert.deepEqual(
    loaded.runs.map(({ issues }) => issues),
    [['capture-run-repeated'], ['capture-run-repeated'], ['capture-run-repeated']],
  )
})

test('marks a capture whose results differ from the native report', async (t) => {
  const { root, run, laboratory } = bench(t)
  const failed = capture([{ readings: [mismatch()] }], { run: 'run-f' })
  const lab = laboratory([
    run('status', failed),
    run('same', capture([{ readings: [mismatch()] }], { run: 'run-g' }), {
      suites: native({ status: 'failed' }).suites,
    }),
    run('case', passing('run-h'), { suites: native({ title: 'x [RES-02]' }).suites }),
    run('extra', passing('run-i'), { suites: [] }),
  ])
  const loaded = await loadLaboratory(root, lab)
  assert.deepEqual(
    loaded.runs.map(({ issues }) => issues),
    [
      ['capture-native-differs'],
      [],
      ['capture-native-differs'],
      ['capture-native-differs', 'no-results'],
    ],
  )
})

test('separates a missing planned attempt from an unplanned retry', async (t) => {
  const { root, run, laboratory } = bench(t)
  const absent = passing('run-m')
  absent.plan.expected.push({ run: 'run-m', caseId: 'RES-02', repeat: 0, retry: 0 })
  const unplanned = passing('run-u')
  unplanned.plan.expected = [{ run: 'run-u', caseId: CASE, repeat: 1, retry: 0 }]
  const retried = passing('run-t')
  const [first] = retried.report.attempts
  assert.ok(first)
  retried.report.attempts.push({ ...first, id: 'native-2', retry: 1, packets: [] })
  const lab = laboratory([
    run('absent', absent),
    run('unplanned', unplanned),
    run('retry', retried),
  ])
  const loaded = await loadLaboratory(root, lab)
  assert.deepEqual(
    loaded.runs.map(({ issues }) => issues),
    [
      ['planned-attempt-missing'],
      ['attempt-unplanned', 'planned-attempt-missing'],
      ['capture-native-differs', 'retry-unplanned'],
    ],
  )
})

test('names an extra first try without reporting a planned attempt as missing', async (t) => {
  const { root, run, laboratory } = bench(t)
  const extra = capture([{ readings: [match()] }, { caseId: 'RES-02', readings: [match()] }], {
    run: 'run-x',
  })
  extra.plan.expected = extra.plan.expected.slice(0, 1)
  const loaded = await loadLaboratory(root, laboratory([run('extra', extra)]))
  assert.deepEqual(loaded.runs[0]?.issues, ['attempt-unplanned', 'capture-native-differs'])
})

test('counts an attempt captured twice and refuses one planned twice', async (t) => {
  const { root, run, laboratory } = bench(t)
  const twice = () => capture([{ readings: [match()] }, { readings: [match()] }], { run: 'run-d' })
  const captured = twice()
  captured.plan.expected = captured.plan.expected.slice(0, 1)
  const loaded = await loadLaboratory(root, laboratory([run('captured', captured)]))
  assert.deepEqual(loaded.runs[0]?.issues, ['attempt-repeated', 'capture-native-differs'])
  await assert.rejects(
    loadLaboratory(root, laboratory([run('planned', twice())])),
    /expected attempts/,
  )
})

test('compares organization and project with the reference, wherever it is listed', async (t) => {
  const { root, run, laboratory } = bench(t)
  const profiles = [
    { id: 'serial', workers: 1, fullyParallel: false },
    { id: 'other', workers: 1, fullyParallel: false },
  ]
  for (const change of [{ organization: 'elsewhere' }, { project: 'orders-api' }]) {
    const value = passing('run-divergent')
    const scope = { ...value.plan.scope, ...change }
    const divergent = { plan: { ...value.plan, scope }, report: { ...value.report, scope } }
    const lab = laboratory(
      [
        run('divergent', divergent, {}, { profile: 'other' }),
        run('reference', passing('run-reference')),
        run('candidate', passing('run-candidate'), {}, { profile: 'other' }),
      ],
      { profiles },
    )
    const loaded = await loadLaboratory(root, lab)
    assert.deepEqual(
      loaded.runs.map(({ issues }) => issues),
      [['capture-scope-differs'], [], []],
    )
  }
})

test('refuses one native execution declared twice, among runs or in history', async (t) => {
  const { root, save, run, laboratory } = bench(t)
  const report = native()
  const copy = save('bench/copy.json', report)
  const again = save('bench/again.json', JSON.stringify(report, null, 2))
  const twice = laboratory([run('a', null)], { history: [copy, again] })
  await assert.rejects(loadLaboratory(root, twice), /declared twice/)
  const shared = laboratory([run('b', null, report)], { history: [copy] })
  await assert.rejects(loadLaboratory(root, shared), /declared twice/)
})

test('refuses private state, outside paths and malformed files', async (t) => {
  const { root, save, run, laboratory } = bench(t)
  const lab = laboratory([run('a', null)])
  const [first] = lab.runs
  assert.ok(first)
  const at = (playwright: string) => ({ ...lab, runs: [{ ...first, playwright }] })
  const refused: [string, RegExp][] = [
    [save('.qa/native.json', native()), /declared relative source path/],
    ['../native.json', /declared relative source path/],
    [save('bench/native.txt', native()), /JSON manifest/],
    ['bench/absent.json', /ENOENT/],
    [save('bench/broken.json', '{"PRIVATE'), /Invalid automation JSON$/],
    [save('bench/repeated.json', '{"suites":[],"suites":[]}'), /Repeated automation JSON/],
  ]
  for (const [path, message] of refused)
    await assert.rejects(loadLaboratory(root, at(path)), message, path)
  const hidden = { id: 'a', normalized: save('.qa/saved.json', {}) }
  await assert.rejects(
    loadLaboratory(root, { ...lab, runs: [{ ...first, capture: hidden }] }),
    /declared relative source path/,
  )
  await assert.rejects(
    loadLaboratory(root, { ...lab, runs: [{ ...first, profile: 'nine' }] }),
    /unknown profile/,
  )
})

test('a global duration cannot qualify a single project or a test expected to fail', async (t) => {
  const { root, run, laboratory } = bench(t)
  const report = native()
  const tests = report.suites[0]?.specs[0]?.tests
  const original = tests?.[0]
  assert.ok(tests && original)
  tests.push({ ...original, projectName: 'other' })
  const mixed = run('mixed', passing('mixed'), report)
  const single = native({ duration: 70 })
  const item = single.suites[0]?.specs[0]?.tests[0]
  assert.ok(item)
  item.expectedStatus = 'failed'
  const unexpected = run('unexpected', passing('unexpected'), single)
  const { runs } = await loadLaboratory(root, laboratory([mixed, unexpected]))
  assert.deepEqual(
    runs.map(({ issues }) => issues),
    [['mixed-projects'], ['unexpected-test-contract']],
  )
})
