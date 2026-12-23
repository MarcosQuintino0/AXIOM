import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import { assessEfficacy } from '../../src/modules/automation/maintenance/efficacy/index.js'
import type { MaintenanceContext } from '../../src/modules/automation/maintenance/model.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  capture,
  CASE,
  type CaseRun,
  catalog,
  match,
  mismatch,
  requirement,
  requirements,
  rule,
  workspace,
} from '../support/maintenance-fixtures.js'

type Run = ReturnType<typeof capture>

const green = (delivery = 'v1') => capture([{ readings: [match()] }], { delivery })
const red = (delivery = 'v0') => capture([{ readings: [mismatch()] }], { delivery })
const trial = {
  requirement: 'RES-01-A',
  correct: 'correct',
  defective: 'defective',
  control: 'control',
}
const good = { correct: green(), defective: red(), control: green('v2') }

interface Setup {
  runs?: Record<string, Run>
  trials?: object[]
  items?: object[]
  transitions?: object[]
  rules?: object[]
  extra?: object
}

async function load(t: TestContext, setup: Setup = {}) {
  const { root, save, saveRun, request } = workspace(t)
  const runs = { ...good, ...setup.runs }
  save(
    'suite/docs/requisitos.json',
    requirements(setup.items ?? [requirement()], { transitions: setup.transitions ?? [] }),
  )
  if (setup.rules) save('suite/docs/regras.json', catalog(setup.rules))
  const path = request({
    evidence: Object.entries(runs).map(([id, run]) => saveRun(id, run)),
    current: 'correct',
    trials: setup.trials ?? [trial],
    ...setup.extra,
  })
  return { root, path, context: await loadMaintenance(root, path) }
}

async function assess(t: TestContext, setup: Setup = {}) {
  return assessEfficacy((await load(t, setup)).context)
}

async function judged(t: TestContext, setup: Setup) {
  const [view] = (await assess(t, setup)).trials
  assert.ok(view)
  return [view.state, view.reason, view.falsePositiveControl]
}

test('demonstrates a rule with a detected defect and a passing control', async (t) => {
  const report = await assess(t)
  assert.equal(report.status, 'complete')
  assert.deepEqual(report.rules, [
    { code: 'RES-01', state: 'demonstrated', demonstrated: 1, requirements: 1, pending: [] },
  ])
  assert.deepEqual(report.trials, [
    {
      requirement: 'RES-01-A',
      rule: 'RES-01',
      state: 'demonstrated',
      reason: 'confirmed',
      evidence: { correct: 'correct', defective: 'defective', control: 'control' },
      falsePositiveControl: 'passed',
    },
  ])
  assert.doesNotMatch(JSON.stringify(report), /cancelada|ativa|r-1|0000-4000/u)
  assert.deepEqual(await assess(t), report)
})

const failing = (readings: Reading[], delivery = 'v0') => capture([{ readings }], { delivery })
const total = { stage: 'api' as const, target: 'reserva', field: 'total' }
const earlier: Reading = { ...mismatch(), subject: total }

test('judges both sides of a trial from the original comparisons', async (t) => {
  const table: [string, Record<string, Run>, string, string][] = [
    ['defect passed', { defective: green('v0') }, 'not-detected', 'defective-passed'],
    [
      'passed without the effect',
      { defective: failing([match({ subject: total })]) },
      'not-detected',
      'defective-passed',
    ],
    [
      'failed before the effect',
      { defective: failing([earlier]) },
      'not-detected',
      'failed-outside-effect',
    ],
    [
      'other criterion',
      { defective: failing([{ ...mismatch(), criterion: 'OUTRO' }]) },
      'pending',
      'effect-comparison-unconfirmed',
    ],
    ['sides swapped', { correct: red(), defective: green() }, 'pending', 'correct-side-unproven'],
    [
      'repeated subject',
      { correct: failing([match(), match()], 'v1') },
      'pending',
      'repeated-subject',
    ],
    ['same delivery', { defective: red('v1') }, 'pending', 'same-delivery'],
    [
      'other test revision',
      {
        defective: capture([{ readings: [mismatch()] }], {
          delivery: 'v0',
          testRevision: 'suite-2',
        }),
      },
      'pending',
      'test-revision-differs',
    ],
    [
      'unplanned case',
      { defective: capture([{ caseId: 'OTHER', readings: [mismatch()] }], { delivery: 'v0' }) },
      'pending',
      'case-not-planned',
    ],
    [
      'interrupted',
      {
        defective: capture([{ readings: [mismatch()], native: { assertionToken: null } }], {
          delivery: 'v0',
        }),
      },
      'pending',
      'attempt-interrupted',
    ],
    [
      'skipped',
      {
        defective: capture([{ readings: [], native: { status: 'skipped', packets: [] } }], {
          delivery: 'v0',
        }),
      },
      'pending',
      'attempt-skipped',
    ],
  ]
  for (const [name, runs, state, reason] of table) {
    const [actualState, actualReason] = await judged(t, { runs })
    assert.deepEqual([actualState, actualReason], [state, reason], name)
  }
})

test('does not scope another case into the comparison', async (t) => {
  const defective = capture([{ readings: [mismatch()] }, { caseId: 'OTHER', readings: [] }], {
    delivery: 'v0',
  })
  assert.deepEqual(await judged(t, { runs: { defective } }), [
    'demonstrated',
    'confirmed',
    'passed',
  ])
})

test('keeps unreconciled and unpaired attempts pending', async (t) => {
  const missing = red()
  missing.report.attempts = []
  assert.equal((await judged(t, { runs: { defective: missing } }))[1], 'attempts-unreconciled')
  const twice = twoAttempts([[mismatch()], [mismatch()]], 'v0')
  assert.equal((await judged(t, { runs: { defective: twice } }))[1], 'unpaired-attempts')
  const control = twoAttempts([[match()], [match()]], 'v2')
  assert.deepEqual(await judged(t, { runs: { control } }), [
    'pending',
    'unpaired-attempts',
    'pending',
  ])
})

test('requires evidence of the declared delivery and test revision', async (t) => {
  const under = (delivery: string) => ({ extra: { under: { delivery, testRevision: 'suite-1' } } })
  assert.deepEqual(await judged(t, under('v1')), ['demonstrated', 'confirmed', 'passed'])
  assert.equal((await judged(t, under('v9')))[1], 'correct-evidence-not-current')
})

test('requires a comparable control and reports false positives', async (t) => {
  const table: [string, Run, string, string, string][] = [
    ['failed', red('v2'), 'false-positive', 'control-failed', 'failed'],
    ['same as correct', green(), 'pending', 'control-same-delivery', 'pending'],
    ['same as defective', green('v0'), 'pending', 'control-same-delivery', 'pending'],
    [
      'other revision',
      capture([{ readings: [match()] }], { delivery: 'v2', testRevision: 'suite-2' }),
      'pending',
      'control-test-revision-differs',
      'pending',
    ],
    [
      'other case',
      capture([{ caseId: 'OTHER', readings: [match()] }], { delivery: 'v2' }),
      'pending',
      'control-case-not-planned',
      'pending',
    ],
    [
      'inconclusive',
      capture([{ readings: [match()], phases: [] }], { delivery: 'v2' }),
      'pending',
      'control-inconclusive',
      'pending',
    ],
  ]
  for (const [name, control, ...expected] of table)
    assert.deepEqual(await judged(t, { runs: { control } }), expected, name)
  const { control: _unused, ...uncontrolled } = trial
  const report = await assess(t, { trials: [uncontrolled] })
  assert.equal(report.trials[0]?.evidence.control, null)
  assert.deepEqual(report.rules[0]?.pending, ['RES-01-A: control-not-informed'])
  assert.equal(report.rules[0]?.state, 'pending')
  assert.equal(report.status, 'review')
})

test('lets a contradicting trial withdraw the demonstration', async (t) => {
  const report = await assess(t, {
    runs: { weak: green('v3') },
    trials: [trial, { ...trial, defective: 'weak' }],
  })
  assert.deepEqual(
    report.trials.map(({ state }) => state),
    ['demonstrated', 'not-detected'],
  )
  assert.deepEqual(report.rules[0], {
    code: 'RES-01',
    state: 'not-demonstrated',
    demonstrated: 0,
    requirements: 1,
    pending: ['RES-01-A: defective-passed'],
  })
})

test('summarizes rules by their mandatory requirements', async (t) => {
  const items = [
    requirement(),
    requirement({ id: 'RES-01-B' }),
    requirement({ id: 'RES-01-C', mandatory: false }),
  ]
  const second = rule({ code: 'ABC-01', name: 'outra' })
  const report = await assess(t, { items, rules: [rule(), second] })
  assert.deepEqual(report.rules, [
    {
      code: 'ABC-01',
      state: 'pending',
      demonstrated: 0,
      requirements: 0,
      pending: ['no-requirement'],
    },
    {
      code: 'RES-01',
      state: 'partial',
      demonstrated: 1,
      requirements: 2,
      pending: ['RES-01-B: no-trial'],
    },
  ])
})

test('reports unknown and stale requirements', async (t) => {
  const unknown = await assess(t, { trials: [{ ...trial, requirement: 'NADA' }] })
  assert.equal(unknown.trials[0]?.reason, 'unknown-requirement')
  assert.equal(unknown.trials[0]?.rule, '')
  assert.deepEqual(
    unknown.findings.map(({ code, severity, requirement: id }) => [code, severity, id]),
    [['unknown-requirement', 'review', 'NADA']],
  )
  const stale = await assess(t, { items: [requirement({ revision: '2' })] })
  assert.equal(stale.trials[0]?.reason, 'stale-requirement')
  assert.equal(stale.status, 'review')
})

test('keeps a trial pending when its evidence was not loaded', async (t) => {
  const { context } = await load(t)
  const report = assessEfficacy({ ...context, evidence: new Map() })
  assert.equal(report.trials[0]?.reason, 'evidence-not-loaded')
})

const transition = (extra: object = {}) => ({
  id: 'T',
  rule: 'RES-01',
  revision: '3',
  case: CASE,
  target: 'reserva',
  field: 'status',
  entity: 'reserva',
  sequence: ['paga', 'cancelada', 'estornada'],
  ...extra,
})

function seen(state: string, extra: Partial<Extract<Reading, { outcome: 'match' }>> = {}) {
  return match({ expected: state, ...extra })
}

const PATH = [seen('paga'), seen('cancelada'), seen('estornada')]

/** Two repetitions of the same case, each with its own native attempt. */
function twoAttempts(readings: Reading[][], delivery = 'v1'): Run {
  const run = capture(
    readings.map((item) => ({ readings: item })),
    { delivery },
  )
  run.plan.expected.forEach((entry, index) => (entry.repeat = index))
  run.report.attempts.forEach((attempt, index) => {
    attempt.repeat = index
    attempt.packets = attempt.packets.map((packet) =>
      JSON.stringify({ ...JSON.parse(packet), repeat: index }),
    )
  })
  return run
}

async function followed(t: TestContext, run: Run, extra: Setup = {}) {
  const report = await assess(t, {
    runs: { correct: run },
    transitions: [transition()],
    ...extra,
  })
  const [view] = report.transitions
  assert.ok(view)
  return view
}

const attemptsOf = (cases: CaseRun[]) => capture(cases)

test('follows a transition only through observed states of one attempt', async (t) => {
  const other = { alias: 'reserva', field: 'id', actual: 'r-2', expected: 'r-2' }
  const stranger = { alias: 'outra', field: 'id', actual: 'r-1', expected: 'r-1' }
  const api = { stage: 'api' as const, target: 'reserva', field: 'status' }
  const [paid, canceled, refunded] = [seen('paga'), seen('cancelada'), seen('estornada')]
  const table: [string, Reading[], string, number][] = [
    ['in order', PATH, 'observed', 3],
    [
      'collapsed',
      [seen('paga', { subject: api }), paid, canceled, canceled, refunded],
      'observed',
      3,
    ],
    [
      'last state failed',
      [paid, canceled, { ...mismatch('estornada'), expected: 'x' }],
      'observed',
      3,
    ],
    ['swapped', [canceled, paid, refunded], 'out-of-order', 0],
    ['skipped state', [paid, refunded], 'out-of-order', 1],
    ['extra state', [...PATH, seen('paga')], 'out-of-order', 3],
    ['prefix', [paid, canceled], 'incomplete', 2],
    ['assumed start', [canceled, refunded], 'out-of-order', 0],
    // The capture itself refuses a second identity under one alias and interrupts the attempt.
    ['two entities', [paid, canceled, seen('estornada', { entity: other })], 'not-executed', 0],
    ['other alias', [paid, canceled, seen('estornada', { entity: stranger })], 'incomplete', 2],
    ['other criterion', [paid, canceled, seen('estornada', { criterion: 'X' })], 'incomplete', 2],
  ]
  for (const [name, readings, state, reached] of table) {
    const view = await followed(t, attemptsOf([{ readings }]))
    assert.deepEqual([view.state, view.attempts[0]?.reached], [state, reached], name)
    assert.equal(view.steps, 3)
  }
})

test('refuses to join two identities even if the evidence carries them', async (t) => {
  const { context } = await load(t, {
    runs: { correct: attemptsOf([{ readings: PATH }]) },
    transitions: [transition()],
  })
  const other = { alias: 'reserva', field: 'id', actual: 'r-2', expected: 'r-2' }
  const current = context.current
  assert.ok(current)
  const attempts = current.attempts.map((item) => ({
    ...item,
    readings: [...PATH.slice(0, 2), seen('estornada', { entity: other })],
  }))
  const [view] = assessEfficacy({ ...context, current: { ...current, attempts } }).transitions
  assert.deepEqual([view?.state, view?.attempts[0]?.reached], ['incomplete', 0])
})

test('never joins states of two attempts or two cases', async (t) => {
  const start = [seen('paga'), seen('cancelada')]
  const end = [seen('estornada')]
  const split = await followed(t, twoAttempts([start, end]))
  assert.equal(split.state, 'out-of-order')
  assert.deepEqual(
    split.attempts.map(({ state }) => state),
    ['incomplete', 'out-of-order'],
  )
  const partial = await followed(t, twoAttempts([PATH, start]))
  assert.equal(partial.state, 'incomplete')
  const cases = await followed(
    t,
    attemptsOf([{ readings: start }, { caseId: 'OTHER', readings: end }]),
  )
  assert.equal(cases.state, 'incomplete')
  assert.equal(cases.attempts.length, 1)
})

test('does not execute a transition without current and finished evidence', async (t) => {
  const run = attemptsOf([{ readings: PATH }])
  const stopped = attemptsOf([{ readings: PATH, native: { status: 'timedOut' } }])
  assert.equal((await followed(t, stopped)).state, 'not-executed')
  const missing = attemptsOf([{ readings: PATH }])
  missing.report.attempts = []
  assert.equal((await followed(t, missing)).state, 'not-executed')
  const under = { extra: { under: { delivery: 'v9', testRevision: 'suite-1' } } }
  assert.equal((await followed(t, run, under)).state, 'not-executed')
  const unplanned = { transitions: [transition({ case: 'OTHER' })] }
  assert.equal((await followed(t, run, unplanned)).state, 'not-executed')
  const none = { extra: { current: undefined } }
  assert.deepEqual((await followed(t, run, none)).attempts, [])
})

test('holds the rule back until its transitions are observed and current', async (t) => {
  const items = [requirement({ criterion: 'EFEITO' })]
  const named = (reading: Reading): Reading => ({ ...reading, criterion: 'EFEITO' })
  const runs = {
    correct: failing([named(match())], 'v1'),
    defective: failing([named(mismatch())]),
    control: failing([named(match())], 'v2'),
  }
  const setup = (sequence: string[], revision = '3') => ({
    items,
    runs,
    transitions: [transition({ sequence, revision })],
  })
  const report = await assess(t, setup(['cancelada', 'estornada']))
  assert.deepEqual(report.rules[0]?.state, 'partial')
  assert.deepEqual(report.rules[0]?.pending, ['transition T: incomplete'])
  const open = await followed(t, runs.correct, setup(['cancelada', 'estornada']))
  assert.equal(open.attempts[0]?.reached, 1)
  const stale = await assess(t, setup(['cancelada', 'estornada'], '2'))
  assert.deepEqual(stale.rules[0]?.pending, ['transition T: stale-requirement'])
})

test('is reachable through the maintenance command', async (t) => {
  const { root, path, context } = await load(t)
  const expected: MaintenanceContext = context
  assert.deepEqual(
    await automationCommand(root, ['maintenance', 'efficacy', path]),
    assessEfficacy(expected),
  )
})
