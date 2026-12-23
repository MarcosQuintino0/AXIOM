import assert from 'node:assert/strict'
import { test } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import type {
  LoadedLaboratory,
  LoadedRun,
  LoadedTrial,
} from '../../src/modules/automation/maintenance/benchmark/model.js'
import {
  assessControls,
  assessDefects,
} from '../../src/modules/automation/maintenance/benchmark/quality.js'
import type {
  AttemptEvidence,
  EvidenceRun,
} from '../../src/modules/automation/maintenance/model.js'
import {
  allPhases,
  capture,
  CASE,
  type CaseRun,
  match,
  mismatch,
} from '../support/maintenance-fixtures.js'

const OTHER = 'RES-09'
const subject = { stage: 'persistence' as const, target: 'reserva', field: 'status' }

function evidence(cases: CaseRun[], delivery: string, name: string): EvidenceRun {
  const { plan, report } = capture(cases, { delivery, run: name })
  const { batch, attempts } = convertApiCapture({ ...plan, report })
  return {
    id: name,
    batch,
    foreignAttempts: 0,
    freshness: 'not-declared',
    attempts: attempts.map(({ checkpoints, ...rest }) => ({ ...rest, readings: checkpoints })),
  }
}

const cases = (readings: Reading[]): CaseRun[] => [
  { readings },
  { caseId: OTHER, readings: [match()] },
]

const baseline = (readings: Reading[] = [match()]) => evidence(cases(readings), 'v1', 'base')
const correct = (readings: Reading[] = [match()]) => evidence(cases(readings), 'v2', 'ctl')
const broken = (readings: Reading[] = [mismatch()]) => evidence(cases(readings), 'bad', 'def')

function loaded(id: string, profile: string, captured: EvidenceRun): LoadedRun {
  const phases = { preparation: null, transport: null, readback: null, cleanup: null }
  const job = { setup: null, runner: null, artifacts: null, calls: null }
  return {
    request: {
      id,
      profile,
      pair: 1,
      warmup: false,
      executor: { id: 'm', kind: 'local' },
      playwright: id + '.json',
      capture: null,
      job: { ...job, cpuMs: null, peakMemoryMb: null, tokens: null },
      phases,
      residue: null,
    },
    native: {
      fingerprint: id,
      startedAt: 0,
      durationMs: 1,
      workers: 1,
      fullyParallel: false,
      globalErrors: 0,
      results: [],
      unidentified: 0,
      foreign: 0,
    },
    evidence: captured,
    issues: [],
  }
}

const trial = (id: string, captured: EvidenceRun): LoadedTrial => ({
  request: { id, profile: 'quatro', capture: { id, normalized: id + '.json' } },
  evidence: captured,
})

interface Scenario {
  control?: EvidenceRun
  defect?: EvidenceRun
  base?: EvidenceRun
  reference?: EvidenceRun
}

function laboratory(scenario: Scenario): LoadedLaboratory {
  const { control = correct(), defect = broken(), base = baseline() } = scenario
  const planted = trial('d', defect)
  const request = { ...planted.request, case: CASE, criterion: 'RES-01', subject }
  return {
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
    runs: [
      loaded('ref', 'serial', scenario.reference ?? baseline()),
      loaded('base', 'quatro', base),
    ],
    history: [],
    controls: [trial('c', control)],
    defects: [{ ...planted, request }],
  }
}

function verdicts(scenario: Scenario) {
  const lab = laboratory(scenario)
  const [control] = assessControls(lab, 'quatro')
  const [defect] = assessDefects(lab, 'quatro')
  return { control: [control?.state, control?.reason], defect: [defect?.state, defect?.reason] }
}

/** Capture once more an attempt of one case, changing its retry or repeat. */
function recapture(run: EvidenceRun, caseId: string, change: object = {}) {
  const found = run.attempts.find(({ attempt }) => attempt.caseId === caseId)
  assert.ok(found)
  const copy: AttemptEvidence = {
    ...found,
    attempt: { ...found.attempt, ...change },
    terminal: { kind: 'passed' },
  }
  run.attempts.push(copy)
  return run
}

test('complete trials are accepted and detected', () => {
  assert.deepEqual(verdicts({}), {
    control: ['accepted', 'confirmed'],
    defect: ['detected', 'confirmed'],
  })
})

test('an unplanned passing retry after a correct failure is not a detection', () => {
  const defect = recapture(broken(), CASE, { retry: 1 })
  assert.deepEqual(verdicts({ defect }).defect, ['pending', 'retry-unplanned'])
})

test('an extra attempt of any case of the batch keeps the trial pending', () => {
  const extras = [
    [{ retry: 1 }, 'retry-unplanned'],
    [{ repeat: 1 }, 'attempt-unplanned'],
    [{}, 'attempt-repeated'],
  ] as const
  for (const [change, reason] of extras)
    for (const caseId of [CASE, OTHER]) {
      const control = recapture(correct(), caseId, change)
      const defect = recapture(broken(), caseId, change)
      // The copy passed under a planned key, so the defect was missed and not merely unproven.
      const missed = reason === 'attempt-repeated' && caseId === CASE
      assert.deepEqual(verdicts({ control, defect }), {
        control: ['pending', reason],
        defect: missed ? ['not-detected', 'defect-passed'] : ['pending', reason],
      })
    }
})

test('an extra attempt never softens a rejected control or a missed defect', () => {
  const control = recapture(correct([mismatch()]), CASE, { retry: 1 })
  const defect = recapture(broken([match()]), CASE, { retry: 1 })
  assert.deepEqual(verdicts({ control, defect }), {
    control: ['false-positive', 'control-failed'],
    defect: ['not-detected', 'defect-passed'],
  })
})

test('a planned attempt named twice keeps the trial pending', () => {
  const twice = (run: EvidenceRun) => {
    const [first] = run.batch.expected
    assert.ok(first)
    run.batch.expected.push({ ...first })
    return run
  }
  assert.deepEqual(verdicts({ control: twice(correct()), defect: twice(broken()) }), {
    control: ['pending', 'attempt-repeated'],
    defect: ['pending', 'attempt-repeated'],
  })
})

test('a candidate and its trials cannot share a scope other than the reference one', () => {
  const changes = [
    [{ organization: 'outro' }, 'scope-differs'],
    [{ project: 'outro' }, 'scope-differs'],
    [{ testRevision: 'suite-2' }, 'test-revision-differs'],
  ] as const
  for (const [change, reason] of changes) {
    const moved = (run: EvidenceRun) => {
      run.batch.scope = { ...run.batch.scope, ...change }
      return run
    }
    const expected = { control: ['pending', reason], defect: ['pending', reason] }
    const shared = { base: moved(baseline()), control: moved(correct()), defect: moved(broken()) }
    assert.deepEqual(verdicts(shared), expected)
    assert.deepEqual(verdicts({ base: moved(baseline()) }), expected)
  }
})

test('repeated readings are proven only in the order that the baseline observed', () => {
  const paid = match({ expected: 'paga' })
  const defect = broken([paid, mismatch()])
  assert.deepEqual(verdicts({ base: baseline([paid, match()]), defect }).defect, [
    'detected',
    'confirmed',
  ])
  assert.deepEqual(verdicts({ base: baseline([match(), paid]), defect }).defect, [
    'pending',
    'baseline-unproven',
  ])
})

test('a baseline whose final attempt did not pass proves nothing', () => {
  const base = baseline()
  const [first] = base.attempts
  assert.ok(first)
  first.terminal = { kind: 'interrupted', code: 'native-timeout' }
  assert.deepEqual(verdicts({ base }).defect, ['pending', 'baseline-unproven'])
})

const conflict = ['pending', 'delivery-role-conflict']

/** Capture one trial of a delivery under its own run name. */
const delivered = (delivery: string, name: string, readings: Reading[] = [match()]) =>
  evidence(cases(readings), delivery, name)

test('a delivery declared as correct and as defective invalidates both trials', () => {
  const control = delivered('same', 'ctl')
  const defect = delivered('same', 'def', [mismatch()])
  assert.deepEqual(verdicts({ control, defect }), { control: conflict, defect: conflict })
})

test('the delivery role conflict crosses profiles', () => {
  const lab = laboratory({
    control: delivered('same', 'ctl'),
    defect: delivered('same', 'def', [mismatch()]),
  })
  const [planted] = lab.defects
  assert.ok(planted)
  planted.request.profile = 'dois'
  assert.equal(assessControls(lab, 'quatro')[0]?.reason, 'delivery-role-conflict')
  lab.runs.push(loaded('dois', 'dois', baseline()))
  assert.equal(assessDefects(lab, 'dois')[0]?.reason, 'delivery-role-conflict')
})

test('trials of the same role may share one delivery', () => {
  const lab = laboratory({
    control: delivered('fixed', 'ctl'),
    defect: delivered('bad', 'def', [mismatch()]),
  })
  lab.controls.push(trial('c2', delivered('fixed', 'ctl2')))
  const [planted] = lab.defects
  assert.ok(planted)
  lab.defects.push({
    request: { ...planted.request, id: 'e' },
    evidence: delivered('bad', 'def2', [mismatch()]),
  })
  const views = [...assessControls(lab, 'quatro'), ...assessDefects(lab, 'quatro')]
  assert.deepEqual(
    views.map(({ state }) => state),
    ['accepted', 'accepted', 'detected', 'detected'],
  )
})

const withoutReadback = allPhases.filter(({ phase }) => phase !== 'readback')
const changed = ['pending', 'phases-differ']

/** The defective delivery with other phases in the case that fails. */
const phased = (phases: typeof allPhases, readings: Reading[] = [mismatch()]) =>
  evidence(
    [
      { readings, phases },
      { caseId: OTHER, readings: [match()] },
    ],
    'bad',
    'def',
  )

test('a persistence failure without the readback of the baseline is not a detection', () => {
  const paid = match({ expected: 'paga' })
  const defect = phased(withoutReadback, [paid, mismatch()])
  assert.deepEqual(verdicts({ base: baseline([paid, match()]), defect }).defect, changed)
})

test('a failure may stop before later phases but cannot add one', () => {
  const extra = [...allPhases, ...allPhases.slice(1, 2)]
  assert.deepEqual(verdicts({ defect: phased(extra) }).defect, changed)
  const stopped = phased(allPhases.slice(0, 3))
  assert.deepEqual(verdicts({ defect: stopped }).defect, ['detected', 'confirmed'])
})

test('a failure in the first of two readbacks is detected, but it needs one', () => {
  const [preparation, transport, readback, cleanup] = allPhases
  assert.ok(preparation && transport && readback && cleanup)
  const base = evidence(
    [
      {
        readings: [match(), match({ expected: 'paga' })],
        phases: [preparation, transport, readback, readback, cleanup],
      },
      { caseId: OTHER, readings: [match()] },
    ],
    'v1',
    'base',
  )
  assert.deepEqual(verdicts({ base, defect: broken() }).defect, ['detected', 'confirmed'])
  assert.deepEqual(verdicts({ base, defect: phased(withoutReadback) }).defect, changed)
  const last = phased(allPhases, [match(), { ...mismatch(), expected: 'paga' }])
  assert.deepEqual(verdicts({ base, defect: last }).defect, changed)
})

test('an identity that the baseline binds after the failure does not hide the defect', () => {
  const owner = { ...subject, field: 'clienteId' }
  const later = { alias: 'cliente', field: 'id', actual: 'c-1', expected: 'c-1' }
  const failed: Reading = { ...mismatch(), subject: owner, expected: 'c-1' }
  const base = baseline([match({ subject: owner, expected: 'c-1' }), match({ entity: later })])
  const lab = laboratory({ base, defect: broken([failed]) })
  const [planted] = lab.defects
  assert.ok(planted)
  planted.request.subject = owner
  assert.equal(assessDefects(lab, 'quatro')[0]?.state, 'detected')
})

test('an API failure that stopped before the readback is still detected', () => {
  const api = { stage: 'api' as const, target: 'reserva', field: 'status' }
  const wrong: Reading = {
    criterion: 'RES-01',
    subject: api,
    expected: 'cancelada',
    actual: 'ativa',
    outcome: 'mismatch',
    token: '00000000-0000-4000-8000-000000000001',
  }
  const right: Reading = {
    criterion: 'RES-01',
    subject: api,
    expected: 'cancelada',
    actual: 'cancelada',
    outcome: 'match',
  }
  const lab = laboratory({
    base: baseline([right]),
    defect: phased(allPhases.slice(0, 2), [wrong]),
  })
  const [planted] = lab.defects
  assert.ok(planted)
  planted.request.subject = api
  assert.equal(assessDefects(lab, 'quatro')[0]?.state, 'detected')
})

test('an unproven baseline wins over different phases', () => {
  const defect = phased(withoutReadback)
  assert.deepEqual(verdicts({ base: baseline([mismatch()]), defect }).defect, [
    'pending',
    'baseline-unproven',
  ])
})

test('a control without the readback of the baseline is not accepted', () => {
  const control = evidence(
    [
      { readings: [match()], phases: withoutReadback },
      { caseId: OTHER, readings: [match()] },
    ],
    'v2',
    'ctl',
  )
  assert.deepEqual(verdicts({ control }).control, ['pending', 'phases-differ: ' + CASE])
})
