import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import type {
  EntityReading,
  PhaseReading,
  Reading,
} from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import { assessEfficacy } from '../../src/modules/automation/maintenance/efficacy/index.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import { parseRequirements } from '../../src/modules/automation/maintenance/requirements.js'
import {
  allPhases,
  capture,
  CASE,
  catalog,
  match,
  mismatch,
  requirement,
  requirements,
  rule,
  workspace,
} from '../support/maintenance-fixtures.js'

type Run = ReturnType<typeof capture>

const TARGETS = ['reserva', 'consulta', 'historico']
const SEQUENCE = ['paga', 'cancelada', 'cancelada']

const transition = (extra: object = {}) => ({
  id: 'T',
  rule: 'RES-01',
  revision: '3',
  case: CASE,
  target: 'reserva',
  field: 'status',
  entity: 'reserva',
  sequence: SEQUENCE,
  targets: TARGETS,
  ...extra,
})
const simple = (sequence: string[]) => transition({ sequence, targets: undefined })

const at = (target: string, stage: 'api' | 'persistence' = 'persistence', field = 'status') => ({
  stage,
  target,
  field,
})

function seen(target: string, state: string, extra: object = {}): Reading {
  return { ...match({ expected: state, subject: at(target) }), ...extra } as Reading
}

/** A confirmed failure: the right value was read, but the test expected another one. */
function refuted(target: string, state: string): Reading {
  return { ...mismatch(state), subject: at(target), expected: 'x' }
}

const first = seen('reserva', 'paga')
const second = seen('consulta', 'cancelada')
const third = seen('historico', 'cancelada')
const PATH = [first, second, third]

const identity = (extra: Partial<EntityReading> = {}) => ({
  alias: 'reserva',
  field: 'id',
  actual: 'r-1',
  expected: 'r-1',
  ...extra,
})

interface Setup {
  transitions?: object[]
  items?: object[]
  rules?: object[]
  runs?: Record<string, Run>
  extra?: object
}

async function load(t: TestContext, run: Run, setup: Setup = {}) {
  const { root, save, saveRun, request } = workspace(t)
  const transitions = setup.transitions ?? [transition()]
  save('suite/docs/requisitos.json', requirements(setup.items, { transitions }))
  if (setup.rules) save('suite/docs/regras.json', catalog(setup.rules))
  const runs = { correct: run, ...setup.runs }
  const path = request({
    evidence: Object.entries(runs).map(([id, item]) => saveRun(id, item)),
    current: 'correct',
    ...setup.extra,
  })
  return loadMaintenance(root, path)
}

async function followed(t: TestContext, run: Run, setup: Setup = {}) {
  const [view] = assessEfficacy(await load(t, run, setup)).transitions
  assert.ok(view)
  return view
}

const single = (readings: Reading[], phases: PhaseReading[] = allPhases) =>
  capture([{ readings, phases }])

/** Two repetitions of the same case, each with its own native attempt. */
function twoAttempts(readings: Reading[][]): Run {
  const run = capture(readings.map((item) => ({ readings: item })))
  run.plan.expected.forEach((entry, index) => (entry.repeat = index))
  run.report.attempts.forEach((attempt, index) => {
    attempt.repeat = index
    attempt.packets = attempt.packets.map((packet) =>
      JSON.stringify({ ...JSON.parse(packet), repeat: index }),
    )
  })
  return run
}

async function check(t: TestContext, table: [string, Reading[], string, number][], setup?: Setup) {
  for (const [name, readings, state, reached] of table) {
    const view = await followed(t, single(readings), setup)
    assert.deepEqual([view.state, view.attempts[0]?.reached], [state, reached], name)
    assert.equal(view.steps, 3, name)
  }
}

const parse = (item: object) =>
  parseRequirements(requirements([requirement()], { transitions: [item] })).transitions[0]

test('keeps the simple transition as it was when targets are absent', () => {
  const { targets: _unused, ...plain } = transition({ sequence: ['paga', 'cancelada'] })
  const parsed = parse(plain)
  assert.ok(parsed)
  assert.equal('targets' in parsed, false)
  assert.throws(() => parse({ ...plain, sequence: SEQUENCE }), /transitions\[0\]\.sequence/u)
})

test('accepts equal neighbour states only with one distinct target per state', () => {
  const parsed = parse(transition())
  assert.deepEqual([parsed?.targets, parsed?.sequence], [TARGETS, SEQUENCE])
  const table: [string, unknown][] = [
    ['null', null],
    ['empty', []],
    ['not a list', 'reserva'],
    ['null item', ['reserva', null, 'historico']],
    ['number item', ['reserva', 2, 'historico']],
    ['empty text', ['reserva', '', 'historico']],
    ['repeated', ['reserva', 'consulta', 'consulta']],
    ['shorter', ['reserva', 'consulta']],
    ['longer', [...TARGETS, 'extra']],
    ['other first target', ['consulta', 'reserva', 'historico']],
  ]
  for (const [name, targets] of table)
    assert.throws(() => parse(transition({ targets })), /transitions\[0\]\.targets/u, name)
  assert.throws(
    () => parse(transition({ sequence: ['paga'], targets: ['reserva'] })),
    /transitions\[0\]\.sequence/u,
  )
})

test('observes equal neighbour states only when each target was read in order', async (t) => {
  await check(t, [
    ['all targets', PATH, 'observed', 3],
    ['without the last', [first, second], 'incomplete', 2],
    ['without the middle', [first, third], 'out-of-order', 1],
    ['without the first', [second, third], 'out-of-order', 0],
    ['swapped equal states', [first, third, second], 'out-of-order', 1],
    ['other value', [first, seen('consulta', 'paga'), third], 'out-of-order', 1],
    ['target read again', [first, second, second, third], 'out-of-order', 2],
    ['extra read at the end', [...PATH, first], 'out-of-order', 3],
  ])
})

test('reads only the persisted field of the declared targets', async (t) => {
  const api = seen('historico', 'cancelada', { subject: at('historico', 'api') })
  const early = seen('consulta', 'paga', { subject: at('consulta', 'api') })
  const field = seen('consulta', 'paga', { subject: at('consulta', 'persistence', 'total') })
  await check(t, [
    [
      'ignored readings',
      [early, first, field, seen('outro', 'paga'), second, third],
      'observed',
      3,
    ],
    ['api does not replace persistence', [first, second, api], 'incomplete', 2],
  ])
})

test('stops at a reading that is not accepted as proof', async (t) => {
  const { entity: _unused, ...anonymous } = match({ subject: at('consulta') })
  const stranger = seen('consulta', 'cancelada', { entity: identity({ alias: 'outra' }) })
  const otherField = seen('consulta', 'cancelada', { entity: identity({ field: 'codigo' }) })
  await check(t, [
    ['mismatch', [first, refuted('consulta', 'cancelada')], 'incomplete', 1],
    ['criterion', [first, { ...second, criterion: 'X' }, third], 'incomplete', 1],
    ['no alias', [first, anonymous as Reading, third], 'incomplete', 1],
    ['other alias', [first, stranger, third], 'incomplete', 1],
    ['other identity field', [first, otherField, third], 'incomplete', 0],
  ])
})

test('refuses distinct or unconfirmed identities carried by the evidence', async (t) => {
  const context = await load(t, single(PATH))
  const current = context.current
  assert.ok(current)
  const table: [string, EntityReading[]][] = [
    ['other value', [identity(), identity(), identity({ actual: 'r-2', expected: 'r-2' })]],
    [
      'other type',
      [1, 1, '1'].map((value) => identity({ actual: value, expected: value as string })),
    ],
    ['unconfirmed', [identity(), identity(), identity({ expected: 'r-2' })]],
  ]
  const judged = (readings: Reading[]) => {
    const attempts = current.attempts.map((item) => ({ ...item, readings }))
    const report = assessEfficacy({ ...context, current: { ...current, attempts } })
    return report.transitions.map((view) => [view.state, view.attempts[0]?.reached])
  }
  for (const [name, entities] of table) {
    const readings = PATH.map((reading, index) => ({ ...reading, entity: entities[index] }))
    assert.deepEqual(judged(readings as Reading[]), [['incomplete', 0]], name)
  }
  const refused: Reading = {
    criterion: 'RES-01',
    subject: at('consulta'),
    expected: 'cancelada',
    entity: identity({ alias: 'outra', actual: 'r-2' }),
    outcome: 'entity-mismatch',
  }
  assert.deepEqual(judged([first, refused, third]), [['incomplete', 1]])
})

test('credits only criteria of the same rule and case', async (t) => {
  const named = (criterion: string) => [first, { ...second, criterion }, third]
  const items = [
    requirement({ criterion: 'PROPRIO' }),
    requirement({ id: 'RES-01-B', criterion: 'OUTRO-CASO', case: 'OTHER' }),
    requirement({ id: 'ABC-01-A', rule: 'ABC-01', criterion: 'OUTRA-REGRA' }),
  ]
  const rules = [rule(), rule({ code: 'ABC-01', name: 'outra' })]
  await check(
    t,
    [
      ['rule code', PATH, 'observed', 3],
      ['same case', named('PROPRIO'), 'observed', 3],
      ['another case', named('OUTRO-CASO'), 'incomplete', 1],
      ['another rule', named('OUTRA-REGRA'), 'incomplete', 1],
    ],
    { items, rules },
  )
  const readings = [first, seen('reserva', 'cancelada', { criterion: 'OUTRO-CASO' })]
  const transitions = [simple(['paga', 'cancelada'])]
  const plain = await followed(t, single(readings), { items, rules, transitions })
  assert.equal(plain.state, 'observed')
})

test('contrasts a repeated read with the simple mode', async (t) => {
  const run = single([first, seen('reserva', 'cancelada'), seen('reserva', 'cancelada')])
  const plain = await followed(t, run, { transitions: [simple(['paga', 'cancelada'])] })
  assert.deepEqual([plain.state, plain.attempts[0]?.reached], ['observed', 2])
  const strict = await followed(t, run)
  assert.deepEqual([strict.state, strict.attempts[0]?.reached], ['out-of-order', 1])
})

test('requires a passed attempt with an approved readback', async (t) => {
  const total = { ...mismatch(), subject: at('reserva', 'api', 'total') }
  const without = allPhases.filter(({ phase }) => phase !== 'readback')
  const table: [string, Run][] = [
    ['failure in another comparison', single([...PATH, total])],
    ['no readback', single(PATH, without)],
    ['no phases', single(PATH, [])],
    ['failure on the last state', single([first, second, refuted('historico', 'cancelada')])],
  ]
  for (const [name, run] of table) {
    const view = await followed(t, run)
    const reached = name === 'failure on the last state' ? 2 : 3
    assert.deepEqual([view.state, view.attempts[0]?.reached], ['incomplete', reached], name)
  }
})

test('does not execute without one finished attempt of current evidence', async (t) => {
  const missing = single(PATH)
  missing.report.attempts = []
  const native = (status: 'skipped' | 'timedOut' | 'interrupted') =>
    capture([{ readings: PATH, native: { status } }])
  const under = { extra: { under: { delivery: 'v9', testRevision: 'suite-1' } } }
  const table: [string, Run, Setup?][] = [
    ['missing', missing],
    ['skipped', native('skipped')],
    ['timed out', native('timedOut')],
    ['interrupted', native('interrupted')],
    ['other delivery', single(PATH), under],
    ['stale revision', single(PATH), { transitions: [transition({ revision: '2' })] }],
  ]
  for (const [name, run, setup] of table) {
    const view = await followed(t, run, setup)
    assert.deepEqual([view.state, view.attempts[0]?.reached], ['not-executed', 0], name)
  }
  const context = await load(t, single(PATH))
  const current = context.current
  assert.ok(current)
  const attempts = [...current.attempts, ...current.attempts]
  const [view] = assessEfficacy({ ...context, current: { ...current, attempts } }).transitions
  assert.deepEqual([view?.state, view?.attempts[0]?.reached], ['not-executed', 0], 'repeated')
})

test('never joins steps of two attempts or two cases', async (t) => {
  const start = [first, second]
  const both = await followed(t, twoAttempts([PATH, PATH]))
  assert.equal(both.state, 'observed')
  const split = await followed(t, twoAttempts([start, [third]]))
  assert.deepEqual(
    split.attempts.map(({ state, reached }) => [state, reached]),
    [
      ['incomplete', 2],
      ['out-of-order', 0],
    ],
  )
  assert.equal(split.state, 'out-of-order')
  const partial = await followed(t, twoAttempts([PATH, start]))
  assert.equal(partial.state, 'incomplete')
  const cases = await followed(
    t,
    capture([{ readings: start }, { caseId: 'OTHER', readings: [third] }]),
  )
  assert.deepEqual([cases.state, cases.attempts.length], ['incomplete', 1])
})

test('demonstrates the rule only with an observed and current transition', async (t) => {
  const items = [requirement({ target: 'historico' })]
  const trials = [
    { requirement: 'RES-01-A', correct: 'correct', defective: 'defective', control: 'control' },
  ]
  const judged = async (correct: Reading[], revision = '3') => {
    const runs = {
      defective: capture(
        [{ readings: [first, second, { ...mismatch(), subject: at('historico') }] }],
        { delivery: 'v0' },
      ),
      control: capture([{ readings: PATH }], { delivery: 'v2' }),
    }
    const transitions = [transition({ revision })]
    const setup = { items, runs, transitions, extra: { trials } }
    return assessEfficacy(await load(t, single(correct), setup))
  }
  const report = await judged(PATH)
  assert.deepEqual([report.rules[0]?.state, report.rules[0]?.pending], ['demonstrated', []])
  assert.doesNotMatch(JSON.stringify(report), /paga|cancelada|ativa|r-1|native-|0000-4000/u)
  const gap = await judged([first, third])
  assert.deepEqual(
    [gap.rules[0]?.state, gap.rules[0]?.pending],
    ['partial', ['transition T: out-of-order']],
  )
  const stale = await judged(PATH, '2')
  assert.deepEqual(
    [stale.rules[0]?.state, stale.rules[0]?.pending],
    ['partial', ['transition T: stale-requirement']],
  )
})

test('an extra attempt of the same case precludes credit for either transition mode', async (t) => {
  for (const strict of [true, false]) {
    const path = strict ? PATH : [first, seen('reserva', 'cancelada')]
    const run = twoAttempts([path, [...path].reverse()])
    run.plan.expected.pop()
    const transitions = [strict ? transition() : simple(['paga', 'cancelada'])]
    const view = await followed(t, run, { transitions })
    assert.deepEqual(
      view.attempts.map(({ state }) => state),
      ['observed', 'incomplete'],
    )
    assert.equal(view.state, 'incomplete')
  }
})
