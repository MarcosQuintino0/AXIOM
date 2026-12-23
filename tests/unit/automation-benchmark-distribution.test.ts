import assert from 'node:assert/strict'
import { test } from 'node:test'

import { suggestProfile } from '../../src/modules/automation/maintenance/benchmark/adaptive.js'
import {
  assignUnits,
  planDistribution,
  prepareUnits,
} from '../../src/modules/automation/maintenance/benchmark/distribution.js'
import type {
  Capacity,
  Comparison,
  IsolationGroup,
  LoadedLaboratory,
  LoadedRun,
  NativeReport,
  NativeResult,
  PerformanceView,
  Profile,
  UnstableCase,
} from '../../src/modules/automation/maintenance/benchmark/model.js'

function result(caseId: string, durationMs: number, extra: Partial<NativeResult> = {}) {
  return {
    caseId,
    file: 'tests/orders.spec.ts',
    repeat: 0,
    retry: 0,
    status: 'passed',
    expectedStatus: 'passed',
    workerIndex: 0,
    parallelIndex: 0,
    startedAt: 0,
    durationMs,
    ...extra,
  } satisfies NativeResult
}

function report(results: NativeResult[], startedAt = 0): NativeReport {
  return {
    fingerprint: 'f',
    startedAt,
    durationMs: 100,
    workers: null,
    fullyParallel: null,
    globalErrors: 0,
    results,
    unidentified: 0,
    foreign: 0,
  }
}

function run(id: string, profile: string, results: NativeResult[], warmup = false): LoadedRun {
  const nulls = { setup: null, runner: null, artifacts: null, calls: null }
  return {
    request: {
      id,
      profile,
      pair: 1,
      warmup,
      executor: { id: 'machine', kind: 'synthetic' },
      playwright: `${id}.json`,
      capture: null,
      job: { ...nulls, cpuMs: null, peakMemoryMb: null, tokens: null },
      phases: { preparation: null, transport: null, readback: null, cleanup: null },
      residue: null,
    },
    native: report(results),
    evidence: null,
    issues: [],
  }
}

interface Setup {
  runs?: LoadedRun[]
  history?: NativeReport[]
  groups?: IsolationGroup[]
  profiles?: Profile[]
  capacity?: Partial<Capacity>
}

function laboratory(setup: Setup): LoadedLaboratory {
  return {
    request: {
      id: 'lab',
      product: 'orders',
      version: 'v1',
      environment: 'local',
      nativeProject: '',
      capacity: {
        cores: 8,
        maxWorkers: 6,
        memoryMb: null,
        workerMemoryMb: null,
        ...setup.capacity,
      },
      reference: 'serial',
      profiles: setup.profiles ?? [],
      runs: [],
      history: [],
      groups: setup.groups ?? [],
      controls: [],
      defects: [],
    },
    runs: setup.runs ?? [],
    history: setup.history ?? [],
    controls: [],
    defects: [],
  }
}

const inFile = (file: string) => ({ file })
const view = { id: 'p', workers: 2, fullyParallel: true }

test('places the longest units first and breaks ties by name and lane', () => {
  const lab = laboratory({
    runs: [run('r1', 'p', [result('A', 5), result('B', 5), result('C', 4), result('D', 3)])],
  })
  assert.deepEqual(planDistribution(lab, view), {
    profile: 'p',
    workers: 2,
    basis: 'estimate',
    estimatedMs: 9,
    lanes: [
      { lane: 1, estimatedMs: 9, groups: ['A', 'C'] },
      { lane: 2, estimatedMs: 8, groups: ['B', 'D'] },
    ],
    withoutHistory: [],
  })
})

test('weighs a case by the median of its summed attempts per measured report', () => {
  const lab = laboratory({
    runs: [
      run('r1', 'p', [result('A', 10), result('A', 20, { retry: 1 })]),
      run('r2', 'p', [result('A', 50)]),
      run('w', 'p', [result('A', 9000), result('W', 1)], true),
    ],
    history: [
      report([result('A', 40), result('A', 2, { repeat: 1 })]),
      report([result('A', 7000, { status: 'skipped' }), result('S', 1, { status: 'skipped' })]),
      report([result('A', 7000, { workerIndex: -1 })]),
    ],
  })
  const plan = planDistribution(lab, { ...view, workers: 1 })
  assert.equal(plan.estimatedMs, 42)
  assert.deepEqual(plan.withoutHistory, ['S', 'W'])
})

test('averages the two middle values and rounds to three decimals', () => {
  const lab = laboratory({
    history: [report([result('A', 1.0001)]), report([result('A', 2.0006)])],
  })
  assert.equal(planDistribution(lab, view).estimatedMs, 1.5)
})

test('lists every lane and returns null when no case has a duration', () => {
  const lab = laboratory({ groups: [{ id: 'stock', cases: ['B', 'A'] }] })
  assert.deepEqual(planDistribution(lab, view), {
    profile: 'p',
    workers: 2,
    basis: 'estimate',
    estimatedMs: null,
    lanes: [
      { lane: 1, estimatedMs: 0, groups: [] },
      { lane: 2, estimatedMs: 0, groups: [] },
    ],
    withoutHistory: ['A', 'B'],
  })
})

test('keeps a declared group whole and lists its unknown case', () => {
  const lab = laboratory({
    groups: [{ id: 'stock', cases: ['A', 'B', 'X'] }],
    runs: [run('r', 'p', [result('A', 3), result('B', 4), result('C', 5)])],
  })
  const plan = planDistribution(lab, view)
  assert.deepEqual(plan.lanes[0], { lane: 1, estimatedMs: 7, groups: ['stock'] })
  assert.deepEqual(plan.withoutHistory, ['X'])
})

test('groups by file without full parallelism and merges files through groups', () => {
  const lab = laboratory({
    groups: [
      { id: 'stock', cases: ['A', 'C'] },
      { id: 'extra', cases: ['C', 'E'] },
    ],
    runs: [
      run('r', 'p', [
        result('A', 1, inFile('a.spec.ts')),
        result('B', 2, inFile('a.spec.ts')),
        result('C', 3, inFile('c.spec.ts')),
        result('D', 4, inFile('d.spec.ts')),
        result('E', 5, inFile('e.spec.ts')),
      ]),
    ],
  })
  assert.deepEqual(prepareUnits(lab, false).units, [
    { name: 'a.spec.ts + c.spec.ts + e.spec.ts + extra + stock', weightMs: 11 },
    { name: 'd.spec.ts', weightMs: 4 },
  ])
  assert.deepEqual(prepareUnits(lab, true).units, [
    { name: 'extra + stock', weightMs: 9 },
    { name: 'D', weightMs: 4 },
    { name: 'B', weightMs: 2 },
  ])
})

test('takes the file of the latest current run over history', () => {
  const older = run('r1', 'p', [result('A', 1, inFile('old.spec.ts'))])
  const newer = run('r2', 'p', [result('A', 1, inFile('new.spec.ts'))])
  newer.native.startedAt = 10
  const history = [report([result('A', 1, inFile('archive.spec.ts'))], 99)]
  for (const runs of [
    [older, newer],
    [newer, older],
  ])
    assert.equal(prepareUnits(laboratory({ runs, history }), false).units[0]?.name, 'new.spec.ts')
  const tied = [run('r', 'p', [result('A', 1, inFile('b')), result('A', 1, inFile('a'))])]
  assert.equal(prepareUnits(laboratory({ runs: tied }), false).units[0]?.name, 'a')
})

test('does not depend on the order of the input arrays', () => {
  const results = [result('A', 0.1), result('B', 0.2), result('C', 0.3), result('A', 0.7)]
  const groups = [
    { id: 'g2', cases: ['C', 'B'] },
    { id: 'g1', cases: ['A', 'B'] },
  ]
  const first = laboratory({ groups, runs: [run('r', 'p', results)] })
  const second = laboratory({
    groups: [...groups].reverse(),
    runs: [run('r', 'p', [...results].reverse())],
  })
  assert.deepEqual(planDistribution(second, view), planDistribution(first, view))
})

test('assigns units through many lanes like a linear least-loaded scan', () => {
  const units = Array.from({ length: 200 }, (_, index) => ({
    name: `u${index}`,
    weightMs: ((index * 37) % 11) + 1,
  }))
  const loads = Array<number>(13).fill(0)
  for (const { weightMs } of units) {
    const least = loads.indexOf(Math.min(...loads))
    loads[least] = (loads[least] ?? 0) + weightMs
  }
  assert.deepEqual(
    assignUnits(units, 13).map((lane) => lane.estimatedMs),
    loads,
  )
  assert.deepEqual(assignUnits(units, 0), [])
})

const serial = { id: 'serial', workers: 1, fullyParallel: false }
const four = { id: 'four', workers: 4, fullyParallel: true }
const eight = [...'ABCDEFGH'].map((id) => result(id, 10, inFile(`${id}.spec.ts`)))

function performance(extra: Partial<PerformanceView> = {}): PerformanceView {
  return {
    profiles: [],
    comparisons: [],
    bottlenecks: [],
    unstable: [],
    infrastructure: [],
    ...extra,
  }
}

function observed(setup: Setup = {}) {
  return laboratory({
    profiles: [serial, four],
    runs: [run('s', 'serial', eight), run('f', 'four', eight)],
    ...setup,
  })
}

const unstable = (sources: string[]): UnstableCase => ({
  caseId: 'A',
  kinds: ['retry'],
  sources,
  attempts: 2,
  unsuccessful: 1,
})

function slower(high: number): Comparison {
  const gain = { samples: 3, median: high, p95: high, min: high, max: high }
  return { candidate: 'four', pairs: [], cases: [], gain: { ...gain, interval: { low: -9, high } } }
}

test('suggests the fewest workers near the best estimate and prefers file order on a tie', () => {
  assert.deepEqual(suggestProfile(observed(), performance()), {
    basis: 'estimate',
    workers: 4,
    fullyParallel: false,
    ceiling: 6,
    reasons: ['limited-by-max-workers', 'memory-not-measured'],
  })
})

test('accepts a slightly worse estimate that needs fewer workers', () => {
  const results = [result('A', 100), result('B', 52), result('C', 52)]
  const lab = laboratory({ profiles: [four], runs: [run('f', 'four', results)] })
  assert.equal(suggestProfile(lab, performance()).workers, 2)
  assert.equal(suggestProfile(lab, performance()).fullyParallel, true)
})

test('reports every capacity limit that binds equally', () => {
  const capacity = { cores: 2, maxWorkers: 2, memoryMb: 2048, workerMemoryMb: 1000 }
  const view = suggestProfile(observed({ capacity }), performance())
  assert.equal(view.ceiling, 2)
  assert.deepEqual(view.reasons, [
    'limited-by-cores',
    'limited-by-max-workers',
    'limited-by-memory',
  ])
})

test('keeps one worker when memory does not fit a single worker', () => {
  const capacity = { memoryMb: 100, workerMemoryMb: 200 }
  const view = suggestProfile(observed({ capacity }), performance())
  assert.equal(view.ceiling, 1)
  assert.equal(view.workers, 1)
  assert.deepEqual(view.reasons, ['memory-below-one-worker'])
})

test('lowers the ceiling for instability, infrastructure failures and slower runs', () => {
  const view = suggestProfile(
    observed(),
    performance({
      unstable: [unstable(['four'])],
      infrastructure: [{ run: 'f', caseId: 'A', code: 'timed-out' }],
      comparisons: [slower(-1)],
    }),
  )
  assert.equal(view.ceiling, 3)
  assert.deepEqual(view.reasons, [
    'memory-not-measured',
    'unstable-at: 4',
    'infrastructure-at: 4',
    'slower-at: 4',
  ])
})

test('ignores problems the reference also has, inconclusive gains and unmeasured profiles', () => {
  const view = suggestProfile(
    observed(),
    performance({
      unstable: [unstable(['four', 'serial']), unstable(['history'])],
      infrastructure: [
        { run: 'f', caseId: null, code: 'runner-error' },
        { run: 's', caseId: null, code: 'runner-error' },
      ],
      comparisons: [slower(0)],
    }),
  )
  assert.equal(view.ceiling, 6)
  const warm = observed({ runs: [run('s', 'serial', eight), run('f', 'four', eight, true)] })
  const unmeasured = suggestProfile(warm, performance({ unstable: [unstable(['four'])] }))
  assert.equal(unmeasured.ceiling, 6)
  assert.equal(unmeasured.fullyParallel, false)
})

test('does not lower the ceiling for a profile without more workers than the reference', () => {
  const same = { id: 'same', workers: 1, fullyParallel: true }
  const lab = laboratory({ profiles: [serial, same], runs: [run('x', 'same', eight)] })
  const view = suggestProfile(lab, performance({ unstable: [unstable(['same'])] }))
  assert.equal(view.ceiling, 6)
})

test('suggests nothing without observed runs or durations and counts unknown cases', () => {
  const noRuns = laboratory({ profiles: [four], history: [report([result('A', 1)])] })
  assert.deepEqual(suggestProfile(noRuns, performance()), {
    basis: 'estimate',
    workers: null,
    fullyParallel: null,
    ceiling: 6,
    reasons: ['limited-by-max-workers', 'memory-not-measured', 'no-history'],
  })
  const skipped = [result('A', 1, { status: 'skipped' })]
  const noDurations = observed({ runs: [run('f', 'four', skipped)] })
  const view = suggestProfile(noDurations, performance())
  assert.equal(view.workers, null)
  assert.deepEqual(view.reasons.slice(-2), ['no-history', 'cases-without-history: 1'])
})

test('handles the largest supported ceiling and case count quickly', () => {
  const results = Array.from({ length: 5000 }, (_, index) => result(`C${index}`, (index % 97) + 1))
  const lab = laboratory({
    profiles: [four],
    runs: [run('f', 'four', results)],
    capacity: { cores: 1024, maxWorkers: 1024 },
  })
  const view = suggestProfile(lab, performance())
  assert.equal(view.ceiling, 1024)
  assert.ok((view.workers ?? 0) > 900)
})
