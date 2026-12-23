import assert from 'node:assert/strict'
import { test } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import type {
  DefectRequest,
  LoadedLaboratory,
  LoadedRun,
  LoadedTrial,
} from '../../src/modules/automation/maintenance/benchmark/model.js'
import {
  assessControls,
  assessDefects,
  assessResidue,
  conclude,
} from '../../src/modules/automation/maintenance/benchmark/quality.js'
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
    ...(nativeProject === undefined ? {} : { nativeProject }),
    foreignAttempts: 0,
    freshness: 'not-declared',
    attempts: attempts.map(({ checkpoints, ...rest }) => ({ ...rest, readings: checkpoints })),
  }
}

const good = (readings: Reading[] = [match()]) => [{ readings }]

function loaded(id: string, extra: Partial<LoadedRun['request']> = {}): LoadedRun {
  return {
    request: {
      id,
      profile: 'quatro',
      pair: 1,
      warmup: false,
      executor: { id: 'm', kind: 'local' },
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
      residue: { checked: 3, remaining: 0 },
      ...extra,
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
    evidence: evidence(good(), 'v1', id),
    issues: [],
  }
}

const trial = (id: string, run: EvidenceRun, profile = 'quatro'): LoadedTrial => ({
  request: { id, profile, capture: { id, normalized: id + '.json' } },
  evidence: run,
})

const defect = (run: EvidenceRun, extra: Partial<DefectRequest> = {}) => ({
  ...trial('d', run),
  request: {
    ...trial('d', run).request,
    case: CASE,
    criterion: 'RES-01',
    subject: { stage: 'persistence' as const, target: 'reserva', field: 'status' },
    ...extra,
  },
})

function laboratory(extra: Partial<LoadedLaboratory> = {}): LoadedLaboratory {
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
    runs: [loaded('base')],
    history: [],
    controls: [],
    defects: [],
    ...extra,
  }
}

const control = (run: EvidenceRun, lab: Partial<LoadedLaboratory> = {}) =>
  assessControls(laboratory({ controls: [trial('c', run)], ...lab }), 'quatro')

const controlState = (run: EvidenceRun, lab: Partial<LoadedLaboratory> = {}) => {
  const [view] = control(run, lab)
  return [view?.state, view?.reason]
}

const correct = () => evidence(good(), 'v2', 'ctl')

test('an equivalent correct delivery is accepted', () => {
  assert.deepEqual(control(correct()), [
    { id: 'c', profile: 'quatro', state: 'accepted', reason: 'confirmed' },
  ])
})

test('a failing control is a false positive and unfinished ones are pending', () => {
  assert.deepEqual(controlState(evidence(good([mismatch()]), 'v2', 'ctl')), [
    'false-positive',
    'control-failed',
  ])
  const timed = evidence([{ readings: [match()], native: { status: 'timedOut' } }], 'v2', 'ctl')
  assert.deepEqual(controlState(timed), ['pending', 'control-interrupted'])
  const skipped = evidence(
    [{ readings: [], native: { status: 'skipped', packets: [] } }],
    'v2',
    'ctl',
  )
  assert.deepEqual(controlState(skipped), ['pending', 'control-skipped'])
  assert.deepEqual(controlState(evidence(good([match({ criterion: 'X' })]), 'v2', 'ctl')), [
    'pending',
    'comparisons-differ: ' + CASE,
  ])
})

test('a control is pending without a comparable baseline', () => {
  const none = { ...loaded('base'), evidence: null }
  const warm = loaded('warm', { warmup: true })
  const other = loaded('other', { profile: 'serial' })
  assert.deepEqual(controlState(correct(), { runs: [none, warm, other] }), [
    'pending',
    'baseline-missing',
  ])
})

test('the baseline is the first candidate pair with evidence', () => {
  const later = loaded('late', { pair: 2 })
  const first = loaded('early', { pair: 1 })
  assert.ok(later.evidence)
  later.evidence.batch.scope = { ...later.evidence.batch.scope, product: 'outro' }
  const runs = [later, first, loaded('ref', { profile: 'serial' })]
  assert.deepEqual(controlState(correct(), { runs }), ['accepted', 'confirmed'])
})

test('scope, test revision, project, delivery and planned attempts must be valid', () => {
  const changed = (scope: object) => {
    const run = correct()
    run.batch.scope = { ...run.batch.scope, ...scope }
    return controlState(run)
  }
  for (const name of ['organization', 'product', 'environment', 'project'])
    assert.deepEqual(changed({ [name]: 'outro' }), ['pending', 'scope-differs'])
  assert.deepEqual(changed({ testRevision: 'suite-2' }), ['pending', 'test-revision-differs'])
  assert.deepEqual(controlState({ ...correct(), nativeProject: 'api' }), [
    'pending',
    'project-differs',
  ])
  const unnamed = correct()
  delete unnamed.nativeProject
  assert.deepEqual(controlState(unnamed), ['accepted', 'confirmed'])
  assert.deepEqual(controlState(evidence(good(), 'v1', 'ctl')), ['pending', 'same-delivery'])
  assert.deepEqual(controlState({ ...correct(), attempts: [] }), ['pending', 'attempts-missing'])
})

test('two trials of one execution are pending and views are filtered and sorted', () => {
  const controls = [trial('b', correct()), trial('a', correct()), trial('z', correct(), 'serial')]
  const views = assessControls(laboratory({ controls }), 'quatro')
  assert.deepEqual(
    views.map(({ id, reason }) => [id, reason]),
    [
      ['a', 'run-repeated'],
      ['b', 'run-repeated'],
    ],
  )
  const shared = laboratory({ controls: [trial('a', correct())], defects: [defect(correct())] })
  assert.equal(assessControls(shared, 'quatro')[0]?.reason, 'run-repeated')
  assert.equal(assessDefects(shared, 'quatro')[0]?.reason, 'run-repeated')
})

const judged = (run: EvidenceRun, extra: Partial<DefectRequest> = {}, lab = laboratory()) => {
  const [view] = assessDefects({ ...lab, defects: [defect(run, extra)] }, 'quatro')
  return [view?.state, view?.reason]
}

const broken = (cases: CaseRun[] = good([mismatch()])) => evidence(cases, 'bad', 'def')

test('a defect is detected on the declared comparison proven by the baseline', () => {
  assert.deepEqual(assessDefects(laboratory({ defects: [defect(broken())] }), 'quatro'), [
    { id: 'd', profile: 'quatro', caseId: CASE, state: 'detected', reason: 'confirmed' },
  ])
})

test('a passing or unrelated failure does not detect the defect', () => {
  assert.deepEqual(judged(broken(good())), ['not-detected', 'defect-passed'])
  for (const extra of [
    { criterion: 'RES-02' },
    { subject: { stage: 'api' as const, target: 'reserva', field: 'status' } },
  ])
    assert.deepEqual(judged(broken(), extra), ['not-detected', 'failed-outside-effect'])
})

test('the baseline must match the same comparison with an equivalent expected value', () => {
  const unproven = ['pending', 'baseline-unproven']
  const withBase = (readings: Reading[]) => {
    const run = loaded('base')
    run.evidence = evidence(good(readings), 'v1', 'base')
    return laboratory({ runs: [run] })
  }
  const unbound = match()
  delete unbound.entity
  for (const reading of [
    match({ criterion: 'RES-02' }),
    match({ expected: 'outra' }),
    unbound,
    match({ subject: { stage: 'persistence', target: 'reserva', field: 'total' } }),
    mismatch(),
  ])
    assert.deepEqual(judged(broken(), {}, withBase([reading])), unproven)
  const other = loaded('base')
  other.evidence = evidence([{ caseId: 'RES-09', readings: [match()] }], 'v1', 'base')
  assert.deepEqual(judged(broken(), {}, laboratory({ runs: [other] })), unproven)
})

test('dynamic expected IDs are accepted between baseline and defect', () => {
  const bound = (id: string) => ({ alias: 'reserva', field: 'id', actual: id, expected: id })
  const subject = { stage: 'api' as const, target: 'reserva', field: 'reservaId' }
  const run = loaded('base')
  run.evidence = evidence(
    good([match({ subject, expected: 'r-1', entity: bound('r-1') })]),
    'v1',
    'base',
  )
  const wrong: Reading = {
    criterion: 'RES-01',
    subject,
    expected: 'r-2',
    actual: 'x',
    entity: bound('r-2'),
    outcome: 'mismatch',
    token: '00000000-0000-4000-8000-000000000001',
  }
  const lab = laboratory({ runs: [run] })
  assert.deepEqual(judged(broken(good([wrong])), { subject }, lab), ['detected', 'confirmed'])
})

test('interrupted, skipped and unplanned attempts stay pending', () => {
  const failedPhase = allPhases.map((item) =>
    item.phase === 'preparation' ? { ...item, status: 'failed' as const } : item,
  )
  assert.deepEqual(judged(broken([{ readings: [mismatch()], phases: failedPhase }])), [
    'pending',
    'preparation-failed',
  ])
  const skipped = broken([{ readings: [], native: { status: 'skipped', packets: [] } }])
  assert.deepEqual(judged(skipped), ['pending', 'attempt-skipped'])
  assert.deepEqual(judged(broken(), { case: 'RES-09' }), ['pending', 'case-not-planned'])
  assert.deepEqual(judged(evidence(good([mismatch()]), 'v1', 'def')), ['pending', 'same-delivery'])
})

test('a failure after an unconfirmed earlier step or phase is not a detection', () => {
  const unclean = ['pending', 'effect-comparison-unconfirmed']
  const earlier = broken()
  earlier.attempts[0]?.readings.unshift(mismatch())
  assert.deepEqual(judged(earlier), unclean)
  const phase = broken()
  const [attempt] = phase.attempts
  assert.ok(attempt)
  attempt.phases = [{ phase: 'readback', status: 'failed' }]
  assert.deepEqual(judged(phase), unclean)
  const silent = broken()
  silent.attempts.forEach((item) => (item.readings = []))
  assert.deepEqual(judged(silent), ['not-detected', 'failed-outside-effect'])
})

test('a missed attempt wins over pending, and pending wins over detected', () => {
  const retried = (kind: 'passed' | 'skipped') => {
    const run = broken()
    const [first] = run.attempts
    assert.ok(first)
    const attempt = { ...first.attempt, retry: 1 }
    const terminal = kind === 'passed' ? { kind } : { kind, code: 'native-skipped' }
    run.batch.expected.push(attempt)
    run.attempts.push({ ...first, attempt, terminal })
    return run
  }
  assert.deepEqual(judged(retried('passed')), ['not-detected', 'defect-passed'])
  assert.deepEqual(judged(retried('skipped')), ['pending', 'attempt-skipped'])
  const both = retried('passed')
  const [first] = both.attempts
  assert.ok(first)
  first.terminal = { kind: 'interrupted', code: 'native-timeout' }
  assert.deepEqual(judged(both), ['not-detected', 'defect-passed'])
})

test('defects are sorted and limited to the candidate profile', () => {
  const second = defect(evidence(good([mismatch()]), 'bad', 'def2'), { id: 'a' })
  const elsewhere = defect(evidence(good([mismatch()]), 'bad', 'def3'), { profile: 'serial' })
  const lab = laboratory({ defects: [defect(broken()), second, elsewhere] })
  const views = assessDefects(lab, 'quatro')
  assert.deepEqual(
    views.map(({ id }) => id),
    ['a', 'd'],
  )
})

test('residue is met only with a positive count, nothing left and clean phases', () => {
  assert.deepEqual(assessResidue([loaded('r1')]), { verdict: 'met', reasons: [] })
  assert.deepEqual(assessResidue([{ ...loaded('r1'), evidence: null }]), {
    verdict: 'met',
    reasons: [],
  })
  assert.deepEqual(assessResidue([]), { verdict: 'pending', reasons: ['no-runs'] })
})

test('residue reports left resources, cleanup failures and unknown counts', () => {
  const dirty = loaded('dirty')
  const [attempt] = dirty.evidence?.attempts ?? []
  assert.ok(attempt)
  attempt.phases = [{ phase: 'cleanup', status: 'failed' }]
  const runs = [
    loaded('left', { residue: { checked: 3, remaining: 1 } }),
    loaded('unknown', { residue: null }),
    loaded('unchecked', { residue: { checked: 0, remaining: 0 } }),
    dirty,
  ]
  assert.deepEqual(assessResidue(runs), {
    verdict: 'not-met',
    reasons: [
      'cleanup-failed: dirty',
      'residue-found: left',
      'residue-unchecked: unchecked',
      'residue-unknown: unknown',
    ],
  })
  assert.equal(assessResidue([loaded('u', { residue: null })]).verdict, 'pending')
})

test('findings collapse into sorted unique reasons', () => {
  assert.deepEqual(
    conclude([
      { verdict: 'pending', reason: 'b' },
      { verdict: 'pending', reason: 'a' },
      { verdict: 'pending', reason: 'b' },
    ]),
    { verdict: 'pending', reasons: ['a', 'b'] },
  )
})
