import assert from 'node:assert/strict'
import test from 'node:test'

import type {
  JobCost,
  LoadedLaboratory,
  LoadedRun,
  NativeResult,
  NativeStatus,
  PhaseTimes,
} from '../../src/modules/automation/maintenance/benchmark/model.js'
import { pairRuns, viewPair } from '../../src/modules/automation/maintenance/benchmark/pairs.js'
import { measurePerformance } from '../../src/modules/automation/maintenance/benchmark/performance.js'

const noJob: JobCost = {
  setup: null,
  runner: null,
  artifacts: null,
  calls: null,
  cpuMs: null,
  peakMemoryMb: null,
  tokens: null,
}
const noPhases: PhaseTimes = {
  preparation: null,
  transport: null,
  readback: null,
  cleanup: null,
}

interface Spec {
  id: string
  profile: string
  pair: number
  durationMs: number
  cases?: [string, number, NativeStatus?][]
  startedAt?: number
  warmup?: boolean
  workers?: number | null
  job?: Partial<JobCost>
  phases?: Partial<PhaseTimes>
}

function result([caseId, durationMs, status]: [string, number, NativeStatus?]): NativeResult {
  return {
    caseId,
    file: 'reservations.spec.ts',
    repeat: 0,
    retry: 0,
    status: status ?? 'passed',
    expectedStatus: 'passed',
    workerIndex: 0,
    parallelIndex: 0,
    startedAt: 0,
    durationMs,
  }
}

function run(spec: Spec): LoadedRun {
  return {
    request: {
      id: spec.id,
      profile: spec.profile,
      pair: spec.pair,
      warmup: spec.warmup ?? false,
      executor: { id: 'machine', kind: 'synthetic' },
      playwright: spec.id + '.json',
      capture: null,
      job: { ...noJob, ...spec.job },
      phases: { ...noPhases, ...spec.phases },
      residue: null,
    },
    native: {
      fingerprint: spec.id,
      startedAt: spec.startedAt ?? 0,
      durationMs: spec.durationMs,
      workers: spec.workers === undefined ? null : spec.workers,
      fullyParallel: null,
      globalErrors: 0,
      results: (spec.cases ?? []).map(result),
      unidentified: 0,
      foreign: 0,
    },
    evidence: null,
    issues: [],
  }
}

function laboratory(specs: Spec[], profiles = ['serial', 'quad']): LoadedLaboratory {
  const runs = specs.map(run)
  return {
    request: {
      id: 'lab',
      product: 'reservations',
      version: 'v1',
      environment: 'local',
      nativeProject: '',
      capacity: { cores: 8, maxWorkers: 4, memoryMb: null, workerMemoryMb: null },
      reference: 'serial',
      profiles: profiles.map((id) => ({
        id,
        workers: id === 'serial' ? 1 : 4,
        fullyParallel: id !== 'serial',
      })),
      runs: runs.map(({ request }) => request),
      history: [],
      groups: [],
      controls: [],
      defects: [],
    },
    runs,
    history: [],
    controls: [],
    defects: [],
  }
}

/** `count` pairs in which each case takes the given reference and candidate times. */
function paired(cases: [string, number, number][], count = 6): Spec[] {
  return Array.from({ length: count }, (_, index) => index + 1).flatMap((pair) => [
    {
      id: 'r' + pair,
      profile: 'serial',
      pair,
      durationMs: 1000,
      cases: cases.map(([id, base]): [string, number] => [id, base]),
    },
    {
      id: 'c' + pair,
      profile: 'quad',
      pair,
      durationMs: 500,
      cases: cases.map(([id, , other]): [string, number] => [id, other]),
    },
  ])
}

const changes = (specs: Spec[]) => measurePerformance(laboratory(specs)).comparisons[0]?.cases ?? []

test('pairs measured runs by number and leaves out unusable ones', () => {
  const runs = laboratory([
    { id: 'r2', profile: 'serial', pair: 2, durationMs: 100 },
    { id: 'r1', profile: 'serial', pair: 1, durationMs: 100 },
    { id: 'c1', profile: 'quad', pair: 1, durationMs: 50 },
    { id: 'c2', profile: 'quad', pair: 2, durationMs: 50 },
    { id: 'r3', profile: 'serial', pair: 3, durationMs: 100 },
    { id: 'r4', profile: 'serial', pair: 4, durationMs: 0 },
    { id: 'c4', profile: 'quad', pair: 4, durationMs: 50 },
    { id: 'r5', profile: 'serial', pair: 5, durationMs: 100 },
    { id: 'c5', profile: 'quad', pair: 5, durationMs: 50, warmup: true },
    { id: 'r6', profile: 'serial', pair: 6, durationMs: 100 },
    { id: 'c6', profile: 'quad', pair: 6, durationMs: 50 },
    { id: 'd6', profile: 'quad', pair: 6, durationMs: 60 },
    { id: 'e6', profile: 'quad', pair: 6, durationMs: 70 },
    { id: 'c7', profile: 'quad', pair: 7, durationMs: 50 },
    { id: 'r8', profile: 'serial', pair: 8, durationMs: 100 },
    { id: 'c8', profile: 'quad', pair: 8, durationMs: 0 },
  ]).runs
  const ids = pairRuns(runs, 'serial', 'quad').map(({ pair, reference, candidate }) => [
    pair,
    reference.request.id,
    candidate.request.id,
  ])
  assert.deepEqual(ids, [
    [1, 'r1', 'c1'],
    [2, 'r2', 'c2'],
  ])
})

test('reads the order of a pair from the observed times', () => {
  const view = (referenceStart: number, candidateStart: number, candidateMs = 75) => {
    const runs = laboratory([
      { id: 'r', profile: 'serial', pair: 1, durationMs: 100, startedAt: referenceStart },
      { id: 'c', profile: 'quad', pair: 1, durationMs: candidateMs, startedAt: candidateStart },
    ]).runs
    const [pair] = pairRuns(runs, 'serial', 'quad')
    assert.ok(pair)
    return viewPair(pair)
  }
  assert.deepEqual(view(0, 100), {
    pair: 1,
    reference: 'r',
    candidate: 'c',
    first: 'reference',
    referenceMs: 100,
    candidateMs: 75,
    gainPercent: 25,
  })
  assert.equal(view(200, 0).first, 'candidate')
  assert.equal(view(75, 0).first, 'candidate')
  assert.equal(view(0, 99).first, 'overlap')
  assert.equal(view(50, 0).first, 'overlap')
  assert.equal(view(0, 0, 1).first, 'overlap')
  assert.equal(view(0, 50, 1).first, 'overlap')
  assert.equal(view(0, 100, 150).gainPercent, -50)
})

test('summarizes each profile without turning absence into zero', () => {
  const lab = laboratory([
    {
      id: 'r1',
      profile: 'serial',
      pair: 1,
      durationMs: 100,
      cases: [['RES-1', 80]],
      job: { calls: 4 },
      phases: { cleanup: 0 },
    },
    { id: 'r2', profile: 'serial', pair: 2, durationMs: 200, cases: [['RES-1', 100]] },
    { id: 'w', profile: 'serial', pair: 3, durationMs: 9000, warmup: true },
    { id: 'c1', profile: 'quad', pair: 1, durationMs: 100, cases: [['RES-1', 100]], workers: 2 },
    { id: 'c2', profile: 'quad', pair: 2, durationMs: 100, cases: [['RES-1', 100]] },
    { id: 'c3', profile: 'quad', pair: 3, durationMs: 0, cases: [['RES-1', 100]] },
    { id: 'c4', profile: 'quad', pair: 4, durationMs: 100 },
  ])
  const [serial, quad] = measurePerformance(lab).profiles
  assert.deepEqual(serial, {
    id: 'serial',
    workers: 1,
    fullyParallel: false,
    runs: 2,
    duration: { samples: 2, median: 150, p95: 200, min: 100, max: 200 },
    utilizationPercent: 65,
    phases: {
      preparation: null,
      transport: null,
      readback: null,
      cleanup: { samples: 1, median: 0, p95: 0, min: 0, max: 0 },
    },
    job: {
      setup: null,
      runner: null,
      artifacts: null,
      calls: { samples: 1, median: 4, p95: 4, min: 4, max: 4 },
      cpuMs: null,
      peakMemoryMb: null,
      tokens: null,
    },
  })
  assert.equal(quad?.runs, 4)
  assert.equal(quad?.utilizationPercent, 37.5)
})

test('leaves a profile without runs empty and compares nothing', () => {
  const view = measurePerformance(laboratory([]))
  assert.equal(view.profiles[0]?.duration, null)
  assert.equal(view.profiles[0]?.utilizationPercent, null)
  assert.deepEqual(view.comparisons, [{ candidate: 'quad', pairs: [], gain: null, cases: [] }])
  assert.deepEqual(view.bottlenecks, [])
  assert.deepEqual(view.unstable, [])
  assert.deepEqual(view.infrastructure, [])
})

test('summarizes the gain with an interval only from six pairs', () => {
  const [few] = measurePerformance(laboratory(paired([], 5))).comparisons
  assert.deepEqual(few?.gain, {
    samples: 5,
    median: 50,
    p95: 50,
    min: 50,
    max: 50,
    interval: null,
  })
  const [enough] = measurePerformance(laboratory(paired([], 6))).comparisons
  assert.deepEqual(enough?.gain?.interval, { low: 50, high: 50 })
  assert.equal(enough?.pairs.length, 6)
})

test('classifies case changes by interval and both thresholds, slowest first', () => {
  const view = changes(
    paired([
      ['RES-slow', 250, 300],
      ['RES-fast', 300, 240],
      ['RES-small-ms', 100, 149],
      ['RES-small-percent', 1000, 1199],
      ['RES-zero', 0, 50],
      ['RES-same', 100, 100],
      ['RES-slight-gain', 1000, 900],
    ]),
  )
  assert.deepEqual(
    view.map(({ caseId, deltaMs, deltaPercent, state }) => [caseId, deltaMs, deltaPercent, state]),
    [
      ['RES-small-percent', 199, 19.9, 'within-noise'],
      ['RES-slow', 50, 20, 'regressed'],
      ['RES-zero', 50, null, 'regressed'],
      ['RES-small-ms', 49, 49, 'within-noise'],
      ['RES-same', 0, 0, 'within-noise'],
      ['RES-fast', -60, -20, 'improved'],
      ['RES-slight-gain', -100, -10, 'within-noise'],
    ],
  )
  assert.equal(view[1]?.pairs, 6)
  assert.equal(view[1]?.referenceMs, 250)
  assert.equal(view[1]?.candidateMs, 300)
})

test('does not call a change when the interval includes zero', () => {
  const specs = paired([['RES-1', 100, 300]])
  for (const spec of specs.filter(({ id }) => id === 'c1' || id === 'c2'))
    spec.cases = [['RES-1', 100]]
  const [change] = changes(specs)
  assert.equal(change?.deltaMs, 200)
  assert.equal(change?.state, 'within-noise')
})

test('marks fewer than six differences as insufficient', () => {
  const [change] = changes(paired([['RES-1', 100, 900]], 5))
  assert.equal(change?.state, 'insufficient')
  assert.equal(change?.pairs, 5)
})

test('sums all attempts and counts only pairs in which the case ran on both sides', () => {
  const view = changes([
    {
      id: 'r1',
      profile: 'serial',
      pair: 1,
      durationMs: 1000,
      cases: [
        ['RES-1', 30, 'failed'],
        ['RES-1', 70],
        ['RES-skip', 0, 'skipped'],
        ['RES-only-ref', 10],
      ],
    },
    {
      id: 'c1',
      profile: 'quad',
      pair: 1,
      durationMs: 1000,
      cases: [
        ['RES-1', 40],
        ['RES-skip', 10],
        ['RES-only-candidate', 10],
      ],
    },
  ])
  assert.deepEqual(view, [
    {
      caseId: 'RES-1',
      pairs: 1,
      referenceMs: 100,
      candidateMs: 40,
      deltaMs: -60,
      deltaPercent: -60,
      state: 'insufficient',
    },
  ])
})

test('lists five bottlenecks per profile with their share of the run', () => {
  const cases = ['A', 'B', 'C', 'D', 'E', 'F'].map((id, index): [string, number] => [
    'RES-' + id,
    index === 5 ? 500 : 100,
  ])
  const view = measurePerformance(
    laboratory(
      [
        { id: 'r1', profile: 'serial', pair: 1, durationMs: 1000, cases },
        { id: 'r2', profile: 'serial', pair: 2, durationMs: 0, cases },
        { id: 'r3', profile: 'serial', pair: 3, durationMs: 4000, cases },
      ],
      ['serial'],
    ),
  )
  assert.deepEqual(
    view.bottlenecks.map(({ caseId }) => caseId),
    ['RES-F', 'RES-A', 'RES-B', 'RES-C', 'RES-D'],
  )
  assert.deepEqual(view.bottlenecks[0], {
    profile: 'serial',
    caseId: 'RES-F',
    medianMs: 500,
    sharePercent: 31.25,
  })
  assert.deepEqual(view.comparisons, [])
})

test('does not depend on the order of the loaded runs', () => {
  const specs = paired([
    ['RES-1', 100, 200],
    ['RES-2', 300, 100],
  ])
  const forward = laboratory(specs)
  const backward = laboratory(specs)
  backward.runs.reverse()
  assert.deepEqual(measurePerformance(backward), measurePerformance(forward))
})

test('a 19.9996 percent gain stays below the threshold despite display rounding', () => {
  const runs = paired([], 10).map((run) => ({
    ...run,
    durationMs: run.profile === 'serial' ? 250000 : 200001,
  }))
  const [comparison] = measurePerformance(laboratory(runs)).comparisons
  const interval = comparison?.gain?.interval
  assert.ok(interval && interval.high < 20 && interval.low > 19.999)
})
