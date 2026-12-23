import assert from 'node:assert/strict'
import { test } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import type {
  Comparison,
  LoadedLaboratory,
  LoadedRun,
  PairView,
  QualificationView,
  UnstableCase,
} from '../../src/modules/automation/maintenance/benchmark/model.js'
import { qualify } from '../../src/modules/automation/maintenance/benchmark/qualification.js'
import type { EvidenceRun } from '../../src/modules/automation/maintenance/model.js'
import {
  allPhases,
  capture,
  CASE,
  type CaseRun,
  match,
  mismatch,
} from '../support/maintenance-fixtures.js'

function evidence(cases: CaseRun[], delivery: string, name: string): EvidenceRun {
  const { plan, report } = capture(cases, { delivery, run: name })
  const { batch, attempts, nativeProject } = convertApiCapture({ ...plan, report })
  return {
    id: name,
    batch,
    nativeProject,
    foreignAttempts: 0,
    freshness: 'not-declared',
    attempts: attempts.map(({ checkpoints, ...rest }) => ({ ...rest, readings: checkpoints })),
  }
}

const good = () => [{ readings: [match()] }]

function loaded(id: string, profile: string, pair: number, startedAt: number): LoadedRun {
  return {
    request: {
      id,
      profile,
      pair,
      warmup: false,
      executor: { id: 'm', kind: 'ci' },
      playwright: id + '.json',
      capture: null,
      job: {
        setup: null,
        runner: null,
        artifacts: null,
        calls: null,
        cpuMs: null,
        peakMemoryMb: null,
        tokens: null,
      },
      phases: { preparation: null, transport: null, readback: null, cleanup: null },
      residue: { checked: 2, remaining: 0 },
    },
    native: {
      fingerprint: id,
      startedAt,
      durationMs: 10,
      workers: 1,
      fullyParallel: false,
      globalErrors: 0,
      results: [],
      unidentified: 0,
      foreign: 0,
    },
    evidence: evidence(good(), 'v1', id),
    issues: [],
  }
}

interface Setup {
  laboratory: LoadedLaboratory
  comparison: Comparison
  unstable: UnstableCase[]
}

function setup(count = 10): Setup {
  const runs: LoadedRun[] = []
  const pairs: PairView[] = []
  for (let pair = 1; pair <= count; pair++) {
    const first = pair % 2 ? 'reference' : 'candidate'
    const delay = first === 'reference' ? 0 : 20
    const reference = loaded('r' + pair, 'serial', pair, pair * 100 + delay)
    const candidate = loaded('c' + pair, 'quatro', pair, pair * 100 + 20 - delay)
    runs.push(reference, candidate)
    pairs.push({
      pair,
      reference: 'r' + pair,
      candidate: 'c' + pair,
      first,
      referenceMs: 10,
      candidateMs: 5,
      gainPercent: 50,
    })
  }
  const target = { stage: 'persistence' as const, target: 'reserva', field: 'status' }
  const laboratory: LoadedLaboratory = {
    request: {
      id: 'lab',
      product: 'reservas',
      version: 'v1',
      environment: 'local',
      nativeProject: '',
      capacity: { cores: 4, maxWorkers: 4, memoryMb: null, workerMemoryMb: null },
      reference: 'serial',
      profiles: [],
      runs: [],
      history: [],
      groups: [],
      controls: [],
      defects: [],
    },
    runs,
    history: [],
    controls: [
      {
        request: { id: 'ctl', profile: 'quatro', capture: { id: 'ctl', normalized: 'a.json' } },
        evidence: evidence(good(), 'v2', 'ctl'),
      },
    ],
    defects: [
      {
        request: {
          id: 'def',
          profile: 'quatro',
          capture: { id: 'def', normalized: 'b.json' },
          case: CASE,
          criterion: 'RES-01',
          subject: target,
        },
        evidence: evidence([{ readings: [mismatch()] }], 'bad', 'def'),
      },
    ],
  }
  const gain = {
    samples: count,
    median: 50,
    p95: 50,
    min: 50,
    max: 50,
    interval: { low: 30, high: 60 },
  }
  return {
    laboratory,
    comparison: { candidate: 'quatro', pairs, gain, cases: [] },
    unstable: [],
  }
}

const judge = ({ laboratory, comparison, unstable }: Setup) =>
  qualify(laboratory, comparison, unstable)

function criterion(view: QualificationView, code: string) {
  const found = view.criteria.find((item) => item.code === code)
  return [found?.verdict, found?.reasons]
}

function run(state: Setup, id: string) {
  const found = state.laboratory.runs.find(({ request }) => request.id === id)
  assert.ok(found)
  return found
}

function pairView(state: Setup, index: number) {
  const found = state.comparison.pairs[index]
  assert.ok(found)
  return found
}

test('complete evidence with enough gain is sufficient and lists criteria in order', () => {
  const view = judge(setup())
  assert.equal(view.status, 'evidence-sufficient')
  assert.equal(view.candidate, 'quatro')
  const codes = ['evidence', 'equivalence', 'controls', 'residue', 'defects', 'protocol', 'gain']
  assert.deepEqual(
    view.criteria.map(({ code, verdict, reasons }) => [code, verdict, reasons]),
    codes.map((code) => [code, 'met', []]),
  )
  assert.equal(view.controls[0]?.state, 'accepted')
  assert.equal(view.defects[0]?.state, 'detected')
})

test('issues, missing evidence and unfinished attempts keep evidence pending', () => {
  const state = setup()
  run(state, 'r1').issues.push('capture-missing')
  run(state, 'c2').evidence = null
  run(state, 'c3').evidence = evidence(
    [{ readings: [match()], native: { status: 'timedOut' } }],
    'v1',
    'c3',
  )
  run(state, 'c4').evidence = evidence(
    [{ readings: [], native: { status: 'skipped', packets: [] } }],
    'v1',
    'c4',
  )
  const view = judge(state)
  assert.deepEqual(criterion(view, 'evidence'), [
    'pending',
    [
      'attempt-interrupted: c3',
      'attempt-skipped: c4',
      'capture-missing: r1',
      'evidence-missing: c2',
    ],
  ])
  assert.deepEqual(criterion(view, 'equivalence'), [
    'pending',
    ['comparisons-missing: pair 4', 'evidence-missing: pair 2'],
  ])
  assert.equal(view.status, 'pending')
})

test('a measured run without a pair and a late warmup keep evidence pending', () => {
  const state = setup()
  const warmup = (id: string, profile: string, startedAt: number) => {
    const item = loaded(id, profile, 1, startedAt)
    item.request.warmup = true
    return item
  }
  state.laboratory.runs.push(
    loaded('c11', 'quatro', 11, 2000),
    loaded('r12', 'serial', 12, 2100),
    loaded('d12', 'dois', 12, 2200),
    loaded('r13', 'serial', 13, 2300),
    warmup('early', 'serial', 1),
    warmup('late', 'quatro', 2400),
    warmup('other', 'dois', 2500),
  )
  assert.deepEqual(criterion(judge(state), 'evidence'), [
    'pending',
    ['run-unpaired: c11', 'run-unpaired: r13', 'warmup-late: late'],
  ])
})

test('a failure in a correct delivery and an unstable case reject the profile', () => {
  const state = setup()
  run(state, 'r1').evidence = evidence([{ readings: [mismatch()] }], 'v1', 'r1')
  const unstable = (caseId: string, source: string): UnstableCase => ({
    caseId,
    kinds: ['retry'],
    sources: [source],
    attempts: 2,
    unsuccessful: 1,
  })
  state.unstable = [
    unstable('A', 'quatro'),
    unstable('B', 'serial'),
    unstable('C', 'history'),
    unstable('D', 'dois'),
  ]
  assert.deepEqual(criterion(judge(state), 'evidence'), [
    'not-met',
    ['correct-run-failed: r1', 'unstable-case: A', 'unstable-case: B'],
  ])
})

test('equivalence checks every pair and each reference against the first one', () => {
  const state = setup()
  const changed = [{ readings: [match({ expected: 'outra' })] }]
  run(state, 'r3').evidence = evidence(changed, 'v1', 'r3')
  run(state, 'c3').evidence = evidence(changed, 'v1', 'c3')
  run(state, 'c5').evidence = evidence(changed, 'v1', 'c5')
  assert.deepEqual(criterion(judge(state), 'equivalence'), [
    'not-met',
    ['expected-differs: pair 3', 'expected-differs: pair 5'],
  ])
})

test('equivalence without evidence or pairs is pending', () => {
  const state = setup()
  run(state, 'r1').evidence = null
  const missing = ['pending', ['evidence-missing: pair 1']]
  assert.deepEqual(criterion(judge(state), 'equivalence'), missing)
  const empty = setup(0)
  const view = judge(empty)
  assert.deepEqual(criterion(view, 'equivalence'), ['pending', ['no-pairs']])
  assert.deepEqual(criterion(view, 'evidence'), ['pending', ['no-pairs']])
  assert.deepEqual(criterion(view, 'residue'), ['pending', ['no-runs']])
  assert.deepEqual(criterion(view, 'protocol'), ['pending', ['pairs-insufficient: 0']])
  assert.equal(view.status, 'pending')
})

test('controls and defects are required and their failures reject', () => {
  const absent = setup()
  absent.laboratory.controls = []
  absent.laboratory.defects = []
  const none = judge(absent)
  assert.deepEqual(criterion(none, 'controls'), ['pending', ['no-control']])
  assert.deepEqual(criterion(none, 'defects'), ['pending', ['no-defect']])
  const bad = setup()
  const [control] = bad.laboratory.controls
  const [defect] = bad.laboratory.defects
  assert.ok(control && defect)
  control.evidence = evidence([{ readings: [mismatch()] }], 'v2', 'ctl')
  defect.evidence = evidence(good(), 'bad', 'def')
  const failed = judge(bad)
  assert.deepEqual(criterion(failed, 'controls'), ['not-met', ['control-failed: ctl']])
  assert.deepEqual(criterion(failed, 'defects'), ['not-met', ['defect-passed: def']])
  assert.equal(failed.status, 'rejected')
})

test('unjudgeable controls and defects are pending with the trial ID', () => {
  const state = setup()
  const [control] = state.laboratory.controls
  const [defect] = state.laboratory.defects
  assert.ok(control && defect)
  control.evidence = evidence([{ readings: [match({ criterion: 'X' })] }], 'v2', 'ctl')
  defect.evidence = evidence([{ readings: [mismatch()] }], 'v1', 'def')
  const view = judge(state)
  assert.deepEqual(criterion(view, 'controls'), ['pending', ['comparisons-differ: ctl']])
  assert.deepEqual(criterion(view, 'defects'), ['pending', ['same-delivery: def']])
})

test('a delivery used as control and as defect never yields sufficient evidence', () => {
  const state = setup()
  const [control] = state.laboratory.controls
  assert.ok(control)
  control.evidence = evidence(good(), 'bad', 'ctl')
  const view = judge(state)
  assert.notEqual(view.status, 'evidence-sufficient')
  assert.deepEqual(criterion(view, 'controls'), ['pending', ['delivery-role-conflict: ctl']])
  assert.deepEqual(criterion(view, 'defects'), ['pending', ['delivery-role-conflict: def']])
})

test('a candidate run without the readback of the reference is not equivalent', () => {
  const state = setup()
  const phases = allPhases.filter(({ phase }) => phase !== 'readback')
  run(state, 'c3').evidence = evidence([{ readings: [match()], phases }], 'v1', 'c3')
  assert.deepEqual(criterion(judge(state), 'equivalence'), ['not-met', ['phases-differ: pair 3']])
})

test('residue of both sides is judged', () => {
  const state = setup()
  run(state, 'r2').request.residue = { checked: 1, remaining: 1 }
  assert.deepEqual(criterion(judge(state), 'residue'), ['not-met', ['residue-found: r2']])
})

test('the protocol needs enough alternated pairs on one executor in order', () => {
  assert.deepEqual(criterion(judge(setup(9)), 'protocol'), ['pending', ['pairs-insufficient: 9']])
  const state = setup()
  pairView(state, 1).first = 'overlap'
  pairView(state, 4).first = 'candidate'
  run(state, 'c3').request.executor = { id: 'outra', kind: 'ci' }
  run(state, 'c4').request.executor = { id: 'm', kind: 'local' }
  run(state, 'r7').native.startedAt = 605
  assert.deepEqual(criterion(judge(state), 'protocol'), [
    'pending',
    [
      'executor-differs: 3',
      'executor-differs: 4',
      'order-not-alternated: 5',
      'order-not-alternated: 6',
      'pair-overlap: 2',
      'pairs-out-of-order: 7',
    ],
  ])
})

test('synthetic executors never qualify and pairs are read in pair order', () => {
  const state = setup()
  run(state, 'r1').request.executor = { id: 'm', kind: 'synthetic' }
  run(state, 'c1').request.executor = { id: 'm', kind: 'synthetic' }
  state.comparison.pairs.reverse()
  assert.deepEqual(criterion(judge(state), 'protocol'), ['pending', ['executor-synthetic']])
})

test('gain waits for quality and uses the whole interval', () => {
  const gain = (interval: { low: number; high: number } | null) => {
    const state = setup()
    assert.ok(state.comparison.gain)
    state.comparison.gain.interval = interval
    const view = judge(state)
    return [view.status, ...criterion(view, 'gain')]
  }
  assert.deepEqual(gain({ low: 20, high: 20 }), ['evidence-sufficient', 'met', []])
  assert.deepEqual(gain({ low: 1, high: 19.9 }), ['rejected', 'not-met', ['gain-below-target']])
  assert.deepEqual(gain({ low: 19.9, high: 20 }), ['pending', 'pending', ['gain-uncertain']])
  assert.deepEqual(gain(null), ['pending', 'pending', ['gain-uncertain']])
  const absent = setup()
  absent.comparison.gain = null
  assert.deepEqual(criterion(judge(absent), 'gain'), ['pending', ['gain-uncertain']])
  const poor = setup(9)
  assert.deepEqual(criterion(judge(poor), 'gain'), ['pending', ['quality-first']])
})

test('a pair naming an unloaded run is refused', () => {
  const state = setup()
  pairView(state, 0).candidate = 'nada'
  assert.throws(() => judge(state), /names a run that was not loaded/)
})
