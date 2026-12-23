import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import { comparableSides } from '../../src/modules/automation/maintenance/efficacy/bound-entity.js'
import { assessEfficacy } from '../../src/modules/automation/maintenance/efficacy/index.js'
import {
  comparesExpectation,
  expectationKey,
} from '../../src/modules/automation/maintenance/expectation.js'
import type {
  AttemptEvidence,
  EvidenceRun,
  MaintenanceContext,
} from '../../src/modules/automation/maintenance/model.js'
import { assessRequirement } from '../../src/modules/automation/maintenance/proof.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  parseApprovals,
  parseRequirements,
} from '../../src/modules/automation/maintenance/requirements.js'
import { viewRequirement } from '../../src/modules/automation/maintenance/view.js'
import { capture, requirement, requirements, workspace } from '../support/maintenance-fixtures.js'

type Run = ReturnType<typeof capture>
type Id = string | number

const TOKEN = '00000000-0000-4000-8000-000000000001'
const ALIAS = 'reserva-nova'
const PLACE = { stage: 'persistence' as const, target: 'reservas[0]', field: 'id' }

const dynamic = (extra: object = {}) =>
  requirement({
    target: PLACE.target,
    field: PLACE.field,
    entity: ALIAS,
    expected: undefined,
    expectedFrom: 'entity',
    ...extra,
  })

const literal = (extra: object = {}) =>
  requirement({ target: PLACE.target, field: PLACE.field, entity: ALIAS, ...extra })

const entityOf = (id: Id, actual: unknown = id) => ({
  alias: ALIAS,
  field: 'codigo',
  actual: typeof actual === 'number' ? actual : String(actual),
  expected: id,
})

/** The comparison of the ID at the first position of the list, against the bound ID. */
function listed(id: Id, actual: Id = id, extra: { expected?: Id; subject?: typeof PLACE } = {}) {
  const base = {
    criterion: 'RES-01',
    subject: PLACE,
    expected: id,
    actual,
    entity: entityOf(id),
    ...extra,
  }
  const reading: Reading =
    base.expected === actual
      ? { ...base, outcome: 'match' }
      : { ...base, outcome: 'mismatch', token: TOKEN }
  return reading
}

function otherEntity(id: Id): Reading {
  return {
    criterion: 'RES-01',
    subject: PLACE,
    expected: id,
    entity: entityOf(id, 'nv-stranger'),
    outcome: 'entity-mismatch',
  }
}

const one = (reading: Reading, delivery = 'v1') => capture([{ readings: [reading] }], { delivery })

const good = {
  correct: one(listed('nv-alpha')),
  defective: one(listed('nv-beta', 'nv-older'), 'v0'),
  control: one(listed('nv-gamma'), 'v2'),
}

const trial = {
  requirement: 'RES-01-A',
  correct: 'correct',
  defective: 'defective',
  control: 'control',
}

/** Two repetitions of the case in one run, each with its own native attempt. */
function repeated(readings: Reading[], delivery: string): Run {
  const run = capture(
    readings.map((item) => ({ readings: [item] })),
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

interface Setup {
  runs?: Record<string, Run>
  items?: object[]
  normalized?: boolean
}

async function load(t: TestContext, setup: Setup = {}) {
  const { root, save, saveRun, request } = workspace(t)
  const runs = { ...good, ...setup.runs }
  save('suite/docs/requisitos.json', requirements(setup.items ?? [dynamic()]))
  const evidence = Object.entries(runs).map(([id, run]) => {
    if (!setup.normalized) return saveRun(id, run)
    const converted = convertApiCapture({ ...run.plan, report: run.report })
    return { id, normalized: save('qa/' + id + '.json', converted) }
  })
  const path = request({ evidence, current: 'correct', trials: [trial] })
  return { root, path, context: await loadMaintenance(root, path) }
}

async function judged(t: TestContext, setup: Setup = {}) {
  const [view] = assessEfficacy((await load(t, setup)).context).trials
  assert.ok(view)
  return [view.state, view.reason, view.falsePositiveControl]
}

function parts(context: MaintenanceContext) {
  const [item] = context.requirements.requirements
  const run = context.current
  assert.ok(item && run)
  return { item, run }
}

/** The loaded run with other readings, as an edited conversion would hold them in memory. */
function edited(run: EvidenceRun, readings: Reading[]): EvidenceRun {
  const attempts = run.attempts.map((item): AttemptEvidence => ({ ...item, readings }))
  return { ...run, attempts }
}

async function proofOf(t: TestContext, run: Run, item: object = dynamic()) {
  const { context } = await load(t, { runs: { correct: run }, items: [item] })
  const parsed = parts(context)
  const { state, reason } = assessRequirement(parsed.item, parsed.run)
  return [state, reason]
}

test('requires exactly one of a literal or a dynamic expectation', () => {
  const parse = (extra: object) => () => parseRequirements(requirements([requirement(extra)]))
  assert.throws(parse({ expectedFrom: 'entity' }), /exactly one of expected or expectedFrom/u)
  assert.throws(parse({ expected: undefined }), /exactly one of expected or expectedFrom/u)
  for (const unknown of ['response', null, 1])
    assert.throws(parse({ expected: undefined, expectedFrom: unknown }), /expectedFrom/u)
  assert.throws(
    parse({ expected: undefined, expectedFrom: 'entity', entity: undefined }),
    /expectedFrom requires entity/u,
  )
  const [nothing] = parseRequirements(requirements([requirement({ expected: null })])).requirements
  assert.equal(nothing?.expected, null)
  assert.equal(nothing?.expectedFrom, undefined)
})

test('accepts only a boolean critical flag and describes a dynamic requirement by type', () => {
  for (const critical of ['yes', 1])
    assert.throws(
      () => parseRequirements(requirements([dynamic({ critical })])),
      /critical must be a boolean/u,
    )
  const [item] = parseRequirements(requirements([dynamic({ critical: true })])).requirements
  assert.ok(item)
  assert.equal(item.critical, true)
  assert.equal(viewRequirement(item).expectedType, 'entity')
  assert.equal(viewRequirement(item).critical, true)
})

test('reads the restated expectation of an approval in both forms', () => {
  const approve = (extra: object) =>
    parseApprovals({
      schema: 1,
      approvals: [
        {
          requirement: 'A',
          kind: 'changed',
          reviewer: 'Bia',
          reason: 'regra nova',
          revision: '4',
          ...extra,
        },
      ],
    })[0]?.expectation
  assert.equal(approve({}), undefined)
  assert.deepEqual(approve({ expected: null }), { expected: null })
  assert.deepEqual(approve({ expectedFrom: 'entity' }), {
    expected: null,
    expectedFrom: 'entity',
  })
  assert.throws(() => approve({ expected: 'x', expectedFrom: 'entity' }), /exactly one/u)
  assert.throws(() => approve({ expectedFrom: 'other' }), /expectedFrom/u)
})

test('never equates a dynamic expectation with a literal one', () => {
  const bound = { expected: null, expectedFrom: 'entity' as const }
  assert.notEqual(expectationKey(bound), expectationKey({ expected: null }))
  assert.notEqual(expectationKey({ expected: 7 }), expectationKey({ expected: '7' }))
  assert.equal(comparesExpectation(bound, listed(7)), true)
  assert.equal(comparesExpectation(bound, listed(7, 7, { expected: '7' })), false)
  assert.equal(comparesExpectation(bound, otherEntity('nv-a')), true)
  const { entity: _entity, ...bare } = listed('nv-a')
  assert.equal(comparesExpectation(bound, { ...bare, actual: 'nv-a', outcome: 'match' }), false)
})

test('refuses a literal and a dynamic requirement that one comparison could satisfy', () => {
  const parse = (items: object[]) => () => parseRequirements(requirements(items))
  for (const expected of [null, 'nv-fixed', 7])
    for (const step of ['readback', 'action'])
      assert.throws(
        parse([dynamic(), literal({ id: 'RES-01-B', expected, step })]),
        (error: Error) =>
          /RES-01-A and RES-01-B read the same comparison/u.test(error.message) &&
          !error.message.includes('nv-fixed'),
      )
  assert.throws(parse([dynamic(), literal({ id: 'RES-01-B', entity: undefined })]), /ambiguous/u)
  assert.doesNotThrow(parse([dynamic(), literal({ id: 'RES-01-B', entity: 'outra' })]))
  assert.doesNotThrow(parse([dynamic(), literal({ id: 'RES-01-B', criterion: 'OUTRO' })]))
  assert.doesNotThrow(parse([dynamic(), dynamic({ id: 'RES-01-B', entity: 'outra' })]))
  assert.doesNotThrow(parse([dynamic(), dynamic({ id: 'RES-01-B' })]))
  assert.throws(parse([dynamic(), dynamic({ id: 'RES-01-B', step: 'action' })]), /ambiguous/u)
})

test('proves a created ID at its position without storing any value', async (t) => {
  assert.deepEqual(await proofOf(t, one(listed('nv-alpha'))), ['proven', 'confirmed'])
  assert.deepEqual(await proofOf(t, one(listed(7))), ['proven', 'confirmed'])
  const twice = repeated([listed('nv-alpha'), listed('nv-beta')], 'v1')
  assert.deepEqual(await proofOf(t, twice), ['proven', 'confirmed'])
})

test('explains why a dynamic requirement is not proven', async (t) => {
  const { entity: _entity, ...bare } = listed('nv-alpha')
  const second = { ...PLACE, target: 'reservas[1]' }
  const table: [string, Reading, string, string][] = [
    ['swapped order', listed('nv-alpha', 'nv-older'), 'failed', 'comparison-failed'],
    [
      'other position',
      listed('nv-alpha', 'nv-alpha', { subject: second }),
      'missing',
      'comparison-not-found',
    ],
    [
      'hardcoded ID',
      listed('nv-alpha', 'nv-fixed', { expected: 'nv-fixed' }),
      'doubtful',
      'expectation-differs',
    ],
    ['text for number', listed(7, '7', { expected: '7' }), 'doubtful', 'expectation-differs'],
    ['no entity', { ...bare, actual: 'nv-alpha', outcome: 'match' }, 'doubtful', 'entity-unproven'],
    [
      'other alias',
      { ...listed('nv-alpha'), entity: { ...entityOf('nv-alpha'), alias: 'outra' } },
      'doubtful',
      'entity-unproven',
    ],
    ['other entity', otherEntity('nv-alpha'), 'doubtful', 'entity-mismatch'],
  ]
  for (const [name, reading, ...expected] of table)
    assert.deepEqual(await proofOf(t, one(reading)), expected, name)
})

test('refuses unconfirmed or double identities of an edited conversion', async (t) => {
  const { context } = await load(t)
  const { item, run } = parts(context)
  const assess = (readings: Reading[]) => {
    const { state, reason } = assessRequirement(item, edited(run, readings))
    return [state, reason]
  }
  const forged: Reading = { ...listed('nv-alpha'), entity: entityOf('nv-alpha', 'nv-other') }
  assert.equal(comparesExpectation(item, forged), false)
  assert.deepEqual(assess([forged]), ['doubtful', 'entity-unproven'])
  assert.deepEqual(assess([listed('nv-alpha'), forged]), ['doubtful', 'entity-unproven'])
  assert.deepEqual(assess([listed('nv-alpha'), listed('nv-beta')]), [
    'doubtful',
    'entity-inconsistent',
  ])
})

test('keeps literal requirements as they were when identities disagree', async (t) => {
  const item = literal({ expected: 'nv-alpha' })
  const { context } = await load(t, { items: [item] })
  const loaded = parts(context)
  const forged: Reading = { ...listed('nv-alpha'), entity: entityOf('nv-alpha', 'nv-other') }
  for (const readings of [[forged], [listed('nv-alpha'), forged]])
    assert.equal(assessRequirement(loaded.item, edited(loaded.run, readings)).state, 'proven')
})

test('demonstrates a moved or swapped ID although every attempt has another one', async (t) => {
  assert.deepEqual(await judged(t), ['demonstrated', 'confirmed', 'passed'])
  const numbers = {
    correct: one(listed(1)),
    defective: one(listed(2, 1), 'v0'),
    control: one(listed(3), 'v2'),
  }
  assert.deepEqual(await judged(t, { runs: numbers }), ['demonstrated', 'confirmed', 'passed'])
  const empty: Reading = {
    criterion: 'RES-01',
    subject: PLACE,
    expected: 'nv-beta',
    actual: { kind: 'missing' },
    entity: entityOf('nv-beta'),
    outcome: 'mismatch',
    token: TOKEN,
  }
  assert.equal((await judged(t, { runs: { defective: one(empty, 'v0') } }))[0], 'demonstrated')
})

test('pairs retried attempts that bound different IDs', async (t) => {
  const runs = {
    correct: repeated([listed('nv-a'), listed('nv-b')], 'v1'),
    defective: repeated([listed('nv-c', 'nv-d'), listed('nv-e', 'nv-c')], 'v0'),
    control: repeated([listed('nv-f'), listed('nv-g')], 'v2'),
  }
  assert.deepEqual(await judged(t, { runs }), ['demonstrated', 'confirmed', 'passed'])
})

test('gives no demonstration without a confirmed ID contrast', async (t) => {
  const { entity: _entity, ...bare } = listed('nv-beta', 'nv-older')
  const missing: Reading = { ...bare, actual: 'nv-older', outcome: 'mismatch', token: TOKEN }
  const fixed = listed('nv-beta', 'nv-older', { expected: 'nv-fixed' })
  const table: [string, Record<string, Run>, string, string][] = [
    [
      'defective passes',
      { defective: one(listed('nv-beta'), 'v0') },
      'not-detected',
      'defective-passed',
    ],
    [
      'other entity',
      { defective: one(otherEntity('nv-beta'), 'v0') },
      'pending',
      'attempt-interrupted',
    ],
    ['no entity', { defective: one(missing, 'v0') }, 'pending', 'effect-comparison-unconfirmed'],
    [
      'hardcoded defective',
      { defective: one(fixed, 'v0') },
      'pending',
      'effect-comparison-unconfirmed',
    ],
    [
      'hardcoded correct',
      { correct: one(listed('nv-x', 'nv-x', { expected: 'nv-y' })) },
      'pending',
      'correct-side-unproven',
    ],
  ]
  for (const [name, runs, state, reason] of table) {
    const [actualState, actualReason] = await judged(t, { runs })
    assert.deepEqual([actualState, actualReason], [state, reason], name)
  }
})

test('reports a control that fails on the ID position as a false positive', async (t) => {
  const control = one(listed('nv-gamma', 'nv-older'), 'v2')
  assert.deepEqual(await judged(t, { runs: { control } }), [
    'false-positive',
    'control-failed',
    'failed',
  ])
})

test('does not accept a defective side with two identities under the alias', async (t) => {
  const { context } = await load(t)
  const run = context.evidence.get('defective')
  assert.ok(run)
  const attempts = run.attempts.map((item) => ({
    ...item,
    readings: [
      listed('nv-z', 'nv-z', { subject: { ...PLACE, target: 'reservas[1]' } }),
      ...item.readings,
    ],
  }))
  const evidence = new Map([...context.evidence, ['defective', { ...run, attempts }]])
  const [view] = assessEfficacy({ ...context, evidence }).trials
  assert.deepEqual([view?.state, view?.reason], ['pending', 'entity-inconsistent'])
})

test('never takes a real value for the symbol that stands for the identity', async (t) => {
  const symbol = 'qa:bound-entity'
  const runs = {
    correct: one(listed(symbol)),
    defective: one(listed('nv-beta', symbol), 'v0'),
  }
  assert.deepEqual(await judged(t, { runs }), ['demonstrated', 'confirmed', 'passed'])
  const { context } = await load(t, { runs })
  const { item, run } = parts(context)
  const side = { run, batch: run.batch }
  assert.equal(comparableSides(item, side, side).expected, symbol + '~')
})

test('projects only attempts that hold one single identity', async (t) => {
  const { context } = await load(t)
  const { item, run } = parts(context)
  const project = (changed: EvidenceRun) => {
    const side = { run: changed, batch: changed.batch }
    return comparableSides(item, side, side).baseline
  }
  assert.notDeepEqual(project(run), run.batch)
  assert.deepEqual(project({ ...run, attempts: [] }), run.batch)
  assert.deepEqual(project({ ...run, attempts: [...run.attempts, ...run.attempts] }), run.batch)
  assert.deepEqual(project(edited(run, [listed('nv-alpha'), listed('nv-beta')])), run.batch)
  assert.deepEqual(project(edited(run, [])), run.batch)
  const fixed = { ...item, expected: 'x' }
  delete fixed.expectedFrom
  const side = { run, batch: run.batch }
  assert.deepEqual(comparableSides(fixed, side, side), {
    expected: 'x',
    baseline: run.batch,
    contrast: run.batch,
  })
})

test('gives the same result for normalized evidence and shows no ID in any report', async (t) => {
  const native = await load(t)
  const saved = await load(t, { normalized: true })
  const reports = async ({ root, path }: { root: string; path: string }) => [
    await automationCommand(root, ['maintenance', 'efficacy', path]),
    await automationCommand(root, ['maintenance', 'proofs', path]),
  ]
  const expected = await reports(native)
  assert.deepEqual(await reports(saved), expected)
  assert.doesNotMatch(JSON.stringify(expected), /nv-|0000-4000/u)
  assert.equal(assessEfficacy(saved.context).trials[0]?.state, 'demonstrated')
})
