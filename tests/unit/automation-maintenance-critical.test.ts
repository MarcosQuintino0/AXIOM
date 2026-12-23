import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import { reportProofs } from '../../src/modules/automation/maintenance/compare/index.js'
import { removedProtections } from '../../src/modules/automation/maintenance/impact/protection.js'
import type {
  EvidenceRun,
  MaintenanceContext,
  ProofApproval,
} from '../../src/modules/automation/maintenance/model.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  parseApprovals,
  parseRequirements,
} from '../../src/modules/automation/maintenance/requirements.js'
import {
  capture,
  type CaseRun,
  match,
  mismatch,
  requirement,
  requirements,
  workspace,
} from '../support/maintenance-fixtures.js'

const OTHER = 'RES-02-OUTRO'
const CRITICAL = { critical: true }
const OPTIONAL = { critical: true, mandatory: false }
const FROM = { expected: undefined, expectedFrom: 'entity' }

function runOf(cases: CaseRun[]): EvidenceRun {
  const { plan, report } = capture(cases)
  const { batch, attempts } = convertApiCapture({ ...plan, report })
  return {
    id: 'atual',
    batch,
    attempts: attempts.map(({ checkpoints, ...item }) => ({ ...item, readings: checkpoints })),
    foreignAttempts: 0,
    freshness: 'current',
  }
}

const run = (...readings: Reading[]) => runOf([{ readings }])
const set = (items: object[]) =>
  parseRequirements(requirements(items.map((item) => requirement(item))))
const paid = () => match({ expected: 'estornada' })
const total = () => match({ subject: { stage: 'persistence', target: 'reserva', field: 'total' } })

async function load(t: TestContext) {
  const { root, request } = workspace(t)
  return loadMaintenance(root, request({ under: { delivery: 'v1', testRevision: 'suite-1' } }))
}

interface Scenario {
  before?: object[]
  after?: object[]
  oldRun?: EvidenceRun
  newRun?: EvidenceRun
  approvals?: object[]
}

const decision = (extra: object) => ({
  requirement: 'RES-01-A',
  kind: 'changed',
  reviewer: 'Bia',
  reason: 'Regra revisada',
  revision: '3',
  ...extra,
})

function scenario(context: MaintenanceContext, given: Scenario): MaintenanceContext {
  const { before = [CRITICAL], after = [CRITICAL], oldRun = run(match()) } = given
  const approvals: ProofApproval[] = parseApprovals({
    schema: 1,
    approvals: (given.approvals ?? []).map(decision),
  })
  return {
    ...context,
    requirements: set(after),
    current: given.newRun ?? run(match()),
    baseline: { requirements: set(before), evidence: oldRun, rules: undefined },
    approvals,
  }
}

function compared(context: MaintenanceContext, given: Scenario) {
  const report = reportProofs(scenario(context, given))
  assert.ok(report.comparison)
  const { changes } = report.comparison
  const states = changes.map((item) => `${item.requirement}:${item.state}:${item.reason}`)
  const codes = report.findings.map(({ code }) => code)
  const guarded = removedProtections(scenario(context, given)).map((item) => item.requirement)
  return { report, changes, states, codes, guarded }
}

test('blocks any unapproved break of an optional critical proof', async (t) => {
  const context = await load(t)
  const twice = run(match(), match())
  const table: [string, object, Scenario][] = [
    ['lost:requirement-removed', {}, { after: [] }],
    ['weakened:times-reduced', { times: 2 }, { oldRun: twice }],
    ['weakened:entity-dropped', {}, { after: [{ ...OPTIONAL, entity: undefined }] }],
    ['changed:expected-changed', {}, { after: [{ ...OPTIONAL, expected: 'estornada' }] }],
    ['changed:entity-changed', {}, { after: [{ ...OPTIONAL, entity: 'outra' }] }],
  ]
  for (const [expected, extra, given] of table) {
    const before = [{ ...OPTIONAL, ...extra }]
    const result = compared(context, { after: [OPTIONAL], ...given, before })
    assert.deepEqual(result.states, ['RES-01-A:' + expected])
    assert.equal(result.changes[0]?.critical, true)
    assert.equal(result.report.status, 'blocked', expected)
    assert.deepEqual(result.guarded, ['RES-01-A'], expected)
  }
  const plain = compared(context, { before: [{ mandatory: false }], after: [] })
  assert.equal(plain.report.status, 'review')
  assert.equal(plain.changes[0]?.critical, undefined)
  assert.deepEqual(plain.guarded, [])
})

test('reports a removed critical or protection mark as a weakening', async (t) => {
  const context = await load(t)
  const guardedBy = { protects: 'BUG-1' }
  const table: [string, object, object[]][] = [
    ['criticality-removed', CRITICAL, [{}]],
    ['criticality-removed', OPTIONAL, [{ mandatory: false, id: 'NOVO' }]],
    ['protection-removed', guardedBy, [{}]],
    ['protection-removed', guardedBy, [{ protects: 'BUG-2', id: 'NOVO' }]],
    ['protection-removed', { ...guardedBy, ...CRITICAL }, [CRITICAL]],
  ]
  for (const [reason, before, after] of table) {
    for (const newRun of [run(match()), run(mismatch()), run(total())]) {
      const result = compared(context, { before: [before], after, newRun })
      const lost = newRun.attempts[0]?.readings.some(({ subject }) => subject.field === 'total')
      if (!lost) assert.deepEqual(result.states, ['RES-01-A:weakened:' + reason])
      assert.equal(result.report.status, 'blocked')
      assert.deepEqual(result.guarded, ['RES-01-A'])
    }
    const approved = compared(context, {
      before: [before],
      after,
      approvals: [{ kind: 'weakened' }],
    })
    assert.equal(approved.changes[0]?.state, 'approved')
    assert.deepEqual(approved.guarded, [])
  }
  const optional = { ...guardedBy, mandatory: false }
  const soft = compared(context, { before: [optional], after: [{ mandatory: false }] })
  assert.equal(soft.report.status, 'review')
  assert.deepEqual(soft.states, ['RES-01-A:weakened:protection-removed'])
})

test('releases a protection renamed away only by a decision at least as strong', async (t) => {
  const context = await load(t)
  const protects = { protects: 'BUG-1' }
  const renamed = { after: [{ id: 'NOVO' }] }
  const decide = (before: object, kind: string, after = renamed.after) =>
    removedProtections(scenario(context, { before: [before], after, approvals: [{ kind }] })).map(
      (item) => item.requirement,
    )
  assert.deepEqual(decide(protects, 'removed'), [])
  assert.deepEqual(decide(protects, 'weakened'), [])
  assert.deepEqual(decide(protects, 'removed', [{ id: 'RES-01-A' }]), ['RES-01-A'])
  assert.deepEqual(decide({ ...protects, ...CRITICAL }, 'removed'), ['RES-01-A'])
})

test('lets no equal twin hide a removed mark nor cause a false block', async (t) => {
  const context = await load(t)
  const second = { id: 'RES-01-B' }
  const split = compared(context, {
    before: [{ ...CRITICAL, times: 2 }],
    after: [CRITICAL, { ...second, case: OTHER }],
    oldRun: run(match(), match()),
    newRun: runOf([{ readings: [match()] }, { caseId: OTHER, readings: [match()] }]),
  })
  assert.deepEqual(split.states, ['RES-01-A:weakened:criticality-removed'])
  assert.deepEqual(split.guarded, ['RES-01-A'])
  for (const after of [[{}, second], [second]]) {
    const hidden = compared(context, { before: [CRITICAL, second], after })
    assert.equal(hidden.report.status, 'blocked')
    assert.deepEqual(hidden.guarded, ['RES-01-A'])
  }
  const moved = compared(context, { after: [{}, { id: 'Z', ...CRITICAL }] })
  assert.deepEqual(moved.states, [
    'RES-01-A:added:not-in-baseline',
    'RES-01-A:preserved:same-proof',
  ])
  assert.equal(moved.report.status, 'complete')
  assert.deepEqual(moved.guarded, [])
  const exchanged = compared(context, {
    before: [CRITICAL, second],
    after: [{}, { ...second, ...CRITICAL }],
  })
  assert.equal(exchanged.report.status, 'complete')
})

test('keeps each claim on its own level while preferring marked twins', async (t) => {
  const context = await load(t)
  const second = { id: 'RES-01-B' }
  const owned = compared(context, {
    before: [OPTIONAL, second],
    after: [{ mandatory: false }, { ...second, ...CRITICAL }],
  })
  assert.deepEqual(owned.states, [
    'RES-01-A:weakened:criticality-removed',
    'RES-01-B:preserved:same-proof',
  ])
  const demoted = compared(context, { after: [{ mandatory: false }, { ...second, ...OPTIONAL }] })
  assert.equal(demoted.states.includes('RES-01-A:weakened:became-optional'), true)
  assert.equal(demoted.report.status, 'blocked')
  const stronger = compared(context, { before: [OPTIONAL], after: [{}, { id: 'Z', ...CRITICAL }] })
  assert.equal(stronger.report.status, 'complete')
})

test('treats a green capture that stopped comparing a critical proof as a swap', async (t) => {
  const context = await load(t)
  const unbound = match()
  delete unbound.entity
  const table: [string, Reading][] = [
    ['changed:expectation-differs', paid()],
    ['weakened:criterion-differs', match({ criterion: 'OUTRO' })],
    ['weakened:entity-unproven', unbound],
    ['lost:comparison-not-found', total()],
  ]
  for (const [expected, reading] of table) {
    for (const marks of [CRITICAL, OPTIONAL]) {
      const result = compared(context, { before: [marks], after: [marks], newRun: run(reading) })
      assert.deepEqual(result.states, ['RES-01-A:' + expected])
      assert.equal(result.report.status, 'blocked')
      assert.ok(result.changes[0]?.detail)
    }
    const plain = compared(context, { before: [{}], after: [{}], newRun: run(reading) })
    assert.equal(plain.report.status === 'blocked', expected.startsWith('lost'))
    const unproven = compared(context, { oldRun: run(mismatch()), newRun: run(reading) })
    assert.notEqual(unproven.changes[0]?.state, 'changed')
  }
  const red = compared(context, { newRun: run(mismatch()) })
  assert.deepEqual(red.states, ['RES-01-A:review:comparison-failed'])
  assert.equal(red.report.status, 'review')
  const stale: EvidenceRun = { ...run(paid()), freshness: 'other-revision' }
  assert.equal(compared(context, { newRun: stale }).report.status, 'review')
})

test('blocks a run that leaves the critical case or its step out', async (t) => {
  const context = await load(t)
  const skipped = { readings: [], native: { status: 'skipped' as const, packets: [] } }
  const unreported = { ...run(match()), attempts: [] }
  const table: [string, EvidenceRun][] = [
    ['lost:case-not-planned', runOf([{ caseId: OTHER, readings: [match()] }])],
    ['lost:attempt-skipped', runOf([skipped])],
    ['lost:attempt-not-reported', unreported],
    ['weakened:phase-not-recorded', runOf([{ readings: [match()], phases: [] }])],
  ]
  for (const [expected, newRun] of table) {
    const critical = compared(context, { newRun })
    assert.deepEqual(critical.states, ['RES-01-A:' + expected])
    assert.equal(critical.report.status, 'blocked')
    const plain = compared(context, { before: [{}], after: [{}], newRun })
    assert.equal(plain.changes[0]?.state, 'review')
  }
})

test('does not let another attempt hide a swapped comparison', async (t) => {
  const context = await load(t)
  const current = run(paid())
  const [first] = current.attempts
  const [planned] = current.batch.expected
  assert.ok(first && planned)
  const retry = { ...planned, retry: 1 }
  const stopped = { ...first, readings: [], terminal: run(mismatch()).attempts[0]?.terminal }
  assert.ok(stopped.terminal)
  const newRun: EvidenceRun = {
    ...current,
    batch: { ...current.batch, expected: [planned, retry] },
    attempts: [
      { ...stopped, terminal: stopped.terminal },
      { ...first, attempt: retry },
    ],
  }
  const result = compared(context, { newRun })
  assert.deepEqual(result.states, ['RES-01-A:changed:expectation-differs'])
})

test('requires the reviewer to restate the new expectation of a critical proof', async (t) => {
  const context = await load(t)
  const changed = { after: [{ ...CRITICAL, expected: 'estornada' }], newRun: run(paid()) }
  const table: [object, string][] = [
    [{}, 'approval-without-expectation'],
    [{ expected: 'cancelada' }, 'approval-of-other-expectation'],
    [{ expectedFrom: 'entity' }, 'approval-of-other-expectation'],
    [{ expected: 'estornada', reviewer: 'Ana' }, 'approval-by-author'],
    [{ expected: 'estornada', revision: '2' }, 'approval-of-other-revision'],
  ]
  for (const [extra, code] of table) {
    const result = compared(context, { ...changed, approvals: [extra] })
    assert.deepEqual(result.codes, [code])
    assert.equal(result.report.status, 'blocked', code)
    assert.deepEqual(result.guarded, ['RES-01-A'], code)
    assert.doesNotMatch(JSON.stringify(result.report), /cancelada|estornada/u)
  }
  const released = compared(context, { ...changed, approvals: [{ expected: 'estornada' }] })
  assert.deepEqual(released.states, ['RES-01-A:approved:expected-changed'])
  assert.equal(released.changes[0]?.critical, true)
  assert.deepEqual(released.guarded, [])
  assert.doesNotMatch(JSON.stringify(released.report), /cancelada|estornada/u)
})

test('asks for the restatement on entity changes, also when the entity was dropped', async (t) => {
  const context = await load(t)
  const entity = { after: [{ ...CRITICAL, entity: 'outra' }] }
  assert.deepEqual(compared(context, { ...entity, approvals: [{}] }).codes.slice(0, 1), [
    'approval-without-expectation',
  ])
  const same = compared(context, { ...entity, approvals: [{ expected: 'cancelada' }] })
  assert.equal(same.changes[0]?.state, 'approved')
  assert.deepEqual(same.guarded, [])
  const dropped = { after: [{ ...CRITICAL, entity: undefined, expected: 'estornada' }] }
  const weak = { kind: 'weakened' }
  const refused = compared(context, { ...dropped, approvals: [weak] })
  assert.equal(refused.codes.includes('approval-without-expectation'), true)
  assert.deepEqual(refused.guarded, ['RES-01-A'])
  const accepted = compared(context, {
    ...dropped,
    approvals: [{ ...weak, expected: 'estornada' }],
  })
  assert.equal(accepted.changes[0]?.state, 'approved')
  assert.deepEqual(accepted.guarded, [])
})

test('never approves another comparison while the requirement is unchanged', async (t) => {
  const context = await load(t)
  for (const extra of [{}, { expected: 'estornada' }, { expected: 'cancelada' }]) {
    const result = compared(context, { newRun: run(paid()), approvals: [extra] })
    assert.deepEqual(result.codes, ['approval-without-updated-requirement'])
    assert.equal(result.report.status, 'blocked')
    assert.doesNotMatch(JSON.stringify(result.report), /cancelada|estornada/u)
  }
})

test('tells the reviewer that a changed critical proof also lost its mark', async (t) => {
  const context = await load(t)
  const result = compared(context, { after: [{ expected: 'estornada' }], newRun: run(paid()) })
  assert.deepEqual(result.states, ['RES-01-A:changed:expected-changed'])
  assert.match(result.changes[0]?.detail ?? '', /deixou de ser marcada como crítica/u)
})

test('blocks a joint swap of expected and observed values', async (t) => {
  const context = await load(t)
  const result = compared(context, {
    after: [{ ...CRITICAL, expected: 'estornada' }],
    newRun: run(paid()),
  })
  assert.equal(result.report.summary.proven, 1)
  assert.equal(result.report.status, 'blocked')
})

test('blocks exchanged expected values between two critical requirements', async (t) => {
  const context = await load(t)
  const second = { ...CRITICAL, id: 'RES-01-B', case: OTHER }
  const both = runOf([{ readings: [match()] }, { caseId: OTHER, readings: [paid()] }])
  const crossed = runOf([{ readings: [paid()] }, { caseId: OTHER, readings: [match()] }])
  for (const place of [{}, { condition: 'reserva pendente' }]) {
    const result = compared(context, {
      before: [CRITICAL, { ...second, ...place, expected: 'estornada' }],
      after: [
        { ...CRITICAL, expected: 'estornada' },
        { ...second, ...place },
      ],
      oldRun: both,
      newRun: crossed,
    })
    assert.deepEqual(result.states, [
      'RES-01-A:changed:expected-changed',
      'RES-01-B:changed:expected-changed',
    ])
    assert.deepEqual(result.guarded.sort(), ['RES-01-A', 'RES-01-B'])
  }
})

test('keeps a rewritten critical requirement visible when another holds the old value', async (t) => {
  const context = await load(t)
  const given = {
    after: [
      { ...CRITICAL, expected: 'estornada' },
      { ...CRITICAL, id: 'RES-01-B', case: OTHER },
    ],
    newRun: runOf([{ readings: [paid()] }, { caseId: OTHER, readings: [match()] }]),
  }
  const result = compared(context, given)
  assert.equal(result.states.includes('RES-01-A:changed:expected-changed'), true)
  assert.equal(result.report.status, 'blocked')
  assert.deepEqual(result.guarded, ['RES-01-A'])
  const released = compared(context, { ...given, approvals: [{ expected: 'estornada' }] })
  assert.equal(released.report.status, 'complete')
  assert.deepEqual(released.guarded, [])
})

test('blocks demotion, fewer comparisons and another condition of a critical proof', async (t) => {
  const context = await load(t)
  const table: [string, Scenario][] = [
    ['weakened:became-optional', { after: [OPTIONAL] }],
    [
      'weakened:times-reduced',
      { before: [{ ...CRITICAL, times: 2 }], oldRun: run(match(), match()) },
    ],
    ['lost:requirement-removed', { after: [{ ...CRITICAL, condition: 'reserva pendente' }] }],
  ]
  for (const [expected, given] of table) {
    const result = compared(context, given)
    assert.equal(result.states.includes('RES-01-A:' + expected), true, expected)
    assert.equal(result.report.status, 'blocked')
    assert.deepEqual(result.guarded, ['RES-01-A'])
  }
  const moved = compared(context, {
    after: [{ ...CRITICAL, case: OTHER }],
    newRun: runOf([{ caseId: OTHER, readings: [match()] }]),
  })
  assert.equal(moved.report.status, 'complete')
  assert.deepEqual(moved.guarded, [])
})

test('tells literals, dynamic expectations and types apart', async (t) => {
  const context = await load(t)
  const bound = run(match({ expected: 'r-1' }))
  const dynamic = { ...CRITICAL, ...FROM }
  const literal = { ...CRITICAL, expected: 'r-1' }
  const table: [object, object, object][] = [
    [literal, dynamic, { expectedFrom: 'entity' }],
    [dynamic, literal, { expected: 'r-1' }],
    [{ ...CRITICAL, expected: null }, dynamic, { expectedFrom: 'entity' }],
    [{ ...CRITICAL, expected: null }, { ...CRITICAL, expected: 'null' }, { expected: 'null' }],
    [{ ...CRITICAL, expected: 1 }, { ...CRITICAL, expected: '1' }, { expected: '1' }],
    [{ ...CRITICAL, expected: 0 }, { ...CRITICAL, expected: false }, { expected: false }],
  ]
  for (const [before, after, restated] of table) {
    const given = { before: [before], after: [after], oldRun: bound, newRun: bound }
    const result = compared(context, given)
    assert.deepEqual(result.states, ['RES-01-A:changed:expected-changed'])
    assert.equal(result.report.status, 'blocked')
    const released = compared(context, { ...given, approvals: [restated] })
    assert.equal(released.changes[0]?.state, 'approved')
    assert.deepEqual(released.guarded, [])
  }
  assert.throws(() => set([{ expected: undefined }]), /exactly one/u)
})

test('ignores input order and never leaks values or their length', async (t) => {
  const context = await load(t)
  const items = [
    { ...CRITICAL, expected: 'segredo-longo' },
    { ...CRITICAL, id: 'RES-01-B', protects: 'BUG-1' },
    { id: 'RES-01-C' },
  ]
  const after = [{ ...CRITICAL, expected: 'outro-segredo' }, { id: 'RES-01-B' }, { id: 'RES-01-C' }]
  const approvals = [{ expected: 'palpite-errado' }]
  const first = compared(context, { before: items, after, approvals })
  const second = compared(context, {
    before: [...items].reverse(),
    after: [...after].reverse(),
    approvals,
  })
  assert.deepEqual(second.report, first.report)
  assert.deepEqual(second.guarded.sort(), first.guarded.sort())
  assert.doesNotMatch(JSON.stringify(first.report), /segredo|palpite|cancelada|r-1/u)
})
