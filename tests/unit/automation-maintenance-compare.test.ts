import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import { reportProofs } from '../../src/modules/automation/maintenance/compare/index.js'
import type {
  EvidenceRun,
  MaintenanceContext,
  ProofApproval,
} from '../../src/modules/automation/maintenance/model.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import { parseRequirements } from '../../src/modules/automation/maintenance/requirements.js'
import {
  capture,
  CASE,
  type CaseRun,
  match,
  mismatch,
  requirement,
  requirements,
  workspace,
} from '../support/maintenance-fixtures.js'

const OTHER = 'RES-02-OUTRO'

function runOf(cases: CaseRun[], id = 'atual'): EvidenceRun {
  const { plan, report } = capture(cases)
  const { batch, attempts } = convertApiCapture({ ...plan, report })
  return {
    id,
    batch,
    attempts: attempts.map(({ checkpoints, ...item }) => ({ ...item, readings: checkpoints })),
    foreignAttempts: 0,
    freshness: 'current',
  }
}

const run = (...readings: Reading[]) => runOf([{ readings }])
const set = (items: object[], extra: object = {}) =>
  parseRequirements(
    requirements(
      items.map((item) => requirement(item)),
      extra,
    ),
  )
const total = (expected: number = 1) =>
  match({ subject: { stage: 'persistence', target: 'reserva', field: 'total' }, expected })

async function load(t: TestContext) {
  const { root, request } = workspace(t)
  const path = request({ under: { delivery: 'v1', testRevision: 'suite-1' } })
  return { root, path, context: await loadMaintenance(root, path) }
}

interface Scenario {
  before?: object[]
  after?: object[]
  oldRun?: EvidenceRun
  newRun?: EvidenceRun
  approvals?: ProofApproval[]
  author?: string
}

function scenario(context: MaintenanceContext, given: Scenario): MaintenanceContext {
  const { before = [{}], after = [{}], oldRun = run(match()), newRun = run(match()) } = given
  return {
    ...context,
    requirements: set(after, given.author ? { author: given.author } : {}),
    current: newRun,
    baseline: { requirements: set(before), evidence: oldRun, rules: undefined },
    approvals: given.approvals ?? [],
  }
}

function compared(context: MaintenanceContext, given: Scenario) {
  const report = reportProofs(scenario(context, given))
  assert.ok(report.comparison)
  const states = report.comparison.changes.map(
    (item) => `${item.requirement}:${item.state}:${item.reason}`,
  )
  return { report, states, changes: report.comparison.changes }
}

const approval = (extra: Partial<ProofApproval> = {}): ProofApproval => ({
  requirement: 'RES-01-A',
  kind: 'removed',
  reviewer: 'Bia',
  reason: 'Regra revisada',
  revision: '3',
  ...extra,
})

test('reports the current proofs without a baseline', async (t) => {
  const { root, path, context } = await load(t)
  const report = reportProofs(context)
  assert.equal(report.status, 'complete')
  assert.equal(report.acceptance, 'not-granted')
  assert.equal(report.comparison, null)
  assert.deepEqual(report.evidence, {
    id: 'atual',
    delivery: 'v1',
    testRevision: 'suite-1',
    freshness: 'current',
  })
  assert.deepEqual(report.summary, {
    proven: 1,
    failed: 0,
    missing: 0,
    doubtful: 0,
    'not-executed': 0,
    requirements: 1,
    rulesWithoutRequirement: [],
  })
  assert.deepEqual(await automationCommand(root, ['maintenance', 'proofs', path]), report)
  const empty = reportProofs({
    ...context,
    requirements: set([]),
    current: undefined,
    approvals: [approval()],
  })
  assert.equal(empty.status, 'review')
  assert.equal(empty.evidence, null)
  assert.deepEqual(empty.summary.rulesWithoutRequirement, ['RES-01'])
  assert.deepEqual(
    empty.findings.map(({ code }) => code),
    ['unused-approval'],
  )
})

test('keeps an equivalent refactor preserved', async (t) => {
  const { context } = await load(t)
  const renamed = compared(context, { after: [{ id: 'RES-01-NOVO' }] })
  assert.deepEqual(renamed.states, ['RES-01-A:preserved:same-proof'])
  assert.equal(renamed.changes[0]?.carriedBy, 'RES-01-NOVO')
  assert.equal(renamed.report.status, 'complete')
  const moved = compared(context, {
    after: [{ case: OTHER }],
    newRun: runOf([{ caseId: OTHER, readings: [match()] }]),
  })
  assert.deepEqual(moved.states, ['RES-01-A:preserved:same-proof'])
  assert.equal(moved.changes[0]?.carriedBy, 'RES-01-A')
  const split = compared(context, {
    before: [{ times: 2 }],
    after: [{}, { id: 'RES-01-B', case: OTHER }],
    oldRun: run(match(), match()),
    newRun: runOf([{ readings: [match()] }, { caseId: OTHER, readings: [match()] }]),
  })
  assert.deepEqual(split.states, ['RES-01-A:preserved:same-proof'])
  assert.equal(split.changes[0]?.carriedBy, 'RES-01-B')
  assert.equal(split.report.status, 'complete')
})

test('never lets one comparison stand for two proofs', async (t) => {
  const { context } = await load(t)
  const both = [{}, { id: 'RES-01-B' }]
  const twice = run(match(), match())
  const same = compared(context, { before: both, after: both, oldRun: twice, newRun: twice })
  assert.deepEqual(same.states, ['RES-01-A:preserved:same-proof', 'RES-01-B:preserved:same-proof'])
  const once = compared(context, { before: both, after: both })
  assert.equal(once.report.status, 'complete')
  const merged = compared(context, { before: both, after: [{ id: 'RES-01-B' }] })
  assert.deepEqual(merged.states, [
    'RES-01-A:weakened:times-reduced',
    'RES-01-B:preserved:same-proof',
  ])
  assert.equal(merged.report.status, 'blocked')
  const covered = compared(context, {
    before: both,
    after: [{ times: 2 }],
    oldRun: twice,
    newRun: twice,
  })
  assert.equal(covered.report.status, 'complete')
  const shared = compared(context, { before: both, after: both, oldRun: twice })
  assert.deepEqual(shared.states, [
    'RES-01-A:weakened:confirmations-reduced',
    'RES-01-B:preserved:same-proof',
  ])
})

test('blocks a green run that compares less', async (t) => {
  const { context } = await load(t)
  const twice = run(match(), match())
  const table: [string, Scenario, string][] = [
    ['times', { before: [{ times: 2 }], oldRun: twice }, 'weakened:times-reduced'],
    ['confirmed', { oldRun: twice }, 'weakened:confirmations-reduced'],
    [
      'fewer',
      { before: [{ times: 2 }], after: [{ times: 2 }], oldRun: twice },
      'weakened:fewer-comparisons',
    ],
    ['gone', { newRun: run(total()) }, 'lost:comparison-not-found'],
    ['removed', { after: [] }, 'lost:requirement-removed'],
    ['demoted', { after: [{ mandatory: false }] }, 'weakened:became-optional'],
    ['entity', { after: [{ entity: undefined }] }, 'weakened:entity-dropped'],
  ]
  for (const [name, given, expected] of table) {
    const { report, states } = compared(context, given)
    assert.deepEqual(states, ['RES-01-A:' + expected], name)
    assert.equal(report.status, 'blocked', name)
    assert.equal(report.acceptance, 'not-granted', name)
  }
})

test('tells a changed proof apart from a removed one', async (t) => {
  const { context } = await load(t)
  const table: [string, object, string][] = [
    ['literal', { expected: 'paga' }, 'changed:expected-changed'],
    ['type', { expected: 1 }, 'changed:expected-changed'],
    ['entity', { entity: 'outra' }, 'changed:entity-changed'],
    ['renamed', { id: 'N', expected: 'paga' }, 'changed:expected-changed'],
  ]
  for (const [name, extra, expected] of table) {
    const { report, states } = compared(context, { after: [extra] })
    assert.deepEqual(states, ['RES-01-A:' + expected], name)
    assert.equal(report.status, 'blocked', name)
  }
  const typed = compared(context, { before: [{ expected: '1' }], after: [{ expected: 1 }] })
  assert.equal(typed.changes[0]?.state, 'changed')
  for (const extra of [{ condition: 'reserva pendente' }, { step: 'action' }]) {
    const moved = compared(context, { after: [extra] })
    assert.deepEqual(moved.states, [
      'RES-01-A:added:not-in-baseline',
      'RES-01-A:lost:requirement-removed',
    ])
  }
  const pair = (first: object, second: object) => [
    { ...first, expected: 'cancelada' },
    { id: 'RES-01-B', expected: 'paga', ...second },
  ]
  const swapped = compared(context, {
    before: pair({ condition: 'x' }, { condition: 'y' }),
    after: pair({ condition: 'y' }, { condition: 'x' }),
  })
  assert.deepEqual(
    swapped.changes.map(({ state }) => state),
    ['changed', 'changed'],
  )
})

test('sends doubts to review without blocking', async (t) => {
  const { context } = await load(t)
  const skipped = runOf([{ readings: [], native: { status: 'skipped', packets: [] } }])
  const table: [string, Scenario, string][] = [
    ['not executed', { newRun: skipped }, 'review:attempt-skipped'],
    ['failed', { newRun: run(mismatch()) }, 'review:comparison-failed'],
    ['baseline', { oldRun: run(mismatch()) }, 'review:baseline-not-proven'],
  ]
  for (const [name, given, expected] of table) {
    const { report, states, changes } = compared(context, given)
    assert.deepEqual(states, ['RES-01-A:' + expected], name)
    assert.ok(changes[0]?.detail, name)
    assert.equal(report.status, 'review', name)
  }
  const old: EvidenceRun = { ...run(match()), freshness: 'other-revision' }
  assert.equal(compared(context, { newRun: old }).report.status, 'review')
})

test('keeps optional losses at review level', async (t) => {
  const { context } = await load(t)
  const optional = { mandatory: false }
  const removed = compared(context, { before: [optional], after: [] })
  assert.deepEqual(removed.states, ['RES-01-A:lost:requirement-removed'])
  assert.equal(removed.report.status, 'review')
  const absent = compared(context, {
    before: [optional],
    after: [optional],
    newRun: run(total()),
  })
  assert.deepEqual(absent.states, ['RES-01-A:review:comparison-not-found'])
  assert.equal(absent.report.status, 'review')
  const added = compared(context, {
    after: [{}, { id: 'RES-01-B', condition: 'outra', field: 'total', expected: 1 }],
    newRun: run(match(), total()),
  })
  assert.equal(added.report.comparison?.summary.added, 1)
  assert.equal(added.report.status, 'complete')
})

test('accepts an independent approval of the current revision', async (t) => {
  const { context } = await load(t)
  const paths: [Scenario, ProofApproval['kind']][] = [
    [{ after: [] }, 'removed'],
    [{ after: [{ entity: undefined }] }, 'weakened'],
    [{ after: [{ expected: 'paga' }], newRun: run(match({ expected: 'paga' })) }, 'changed'],
  ]
  for (const [given, kind] of paths) {
    const { report, changes } = compared(context, {
      ...given,
      approvals: [approval({ kind })],
    })
    assert.equal(changes[0]?.state, 'approved', kind)
    assert.deepEqual(changes[0]?.approval, { reviewer: 'Bia', reason: 'Regra revisada' })
    assert.notEqual(report.status, 'blocked', kind)
  }
})

test('refuses approvals by an author, of another revision or without a change', async (t) => {
  const { context } = await load(t)
  const table: [string, ProofApproval, string][] = [
    ['baseline author', approval({ reviewer: ' ANA ' }), 'approval-by-author'],
    ['current author', approval({ reviewer: 'jose' }), 'approval-by-author'],
    ['revision', approval({ revision: '2' }), 'approval-of-other-revision'],
    ['kind', approval({ kind: 'changed' }), 'unused-approval'],
  ]
  for (const [name, item, code] of table) {
    const { report } = compared(context, {
      after: [],
      author: 'José',
      approvals: [item],
    })
    assert.equal(report.status, 'blocked', name)
    assert.deepEqual(
      report.findings.map((entry) => entry.code),
      [code],
      name,
    )
  }
  const gone = { ...context, catalog: { ...context.catalog, rules: [] } }
  const state = (revision: string) =>
    compared(gone, { after: [], approvals: [approval({ revision })] }).changes[0]?.state
  assert.equal(state('4'), 'approved')
  assert.equal(state('3'), 'lost')
})

test('reports fewer undeclared comparisons by label only', async (t) => {
  const { context } = await load(t)
  const reduced = compared(context, { oldRun: run(match(), total(7)) })
  assert.equal(reduced.report.status, 'review')
  assert.deepEqual(reduced.report.findings, [
    {
      severity: 'review',
      code: 'undeclared-proof-reduced',
      message: 'Há menos comparações sem requisito do que na referência: RES-01 reserva.total',
    },
  ])
  const same = run(match(), total())
  assert.deepEqual(compared(context, { oldRun: same, newRun: same }).report.findings, [])
  const [first] = run(match(), total()).attempts
  assert.ok(first)
  const retried = { ...same, attempts: [first, first] }
  assert.deepEqual(compared(context, { oldRun: retried, newRun: same }).report.findings, [])
  const [bare] = run(match()).attempts
  assert.ok(bare)
  const flaky = { ...same, attempts: [first, bare] }
  assert.equal(compared(context, { oldRun: same, newRun: flaky }).report.findings.length, 1)
  const unbound = total()
  delete unbound.entity
  const anonymous = run(match(), unbound)
  const labels = compared(context, { oldRun: anonymous }).report.findings
  assert.deepEqual(
    labels.map(({ code }) => code),
    ['undeclared-proof-reduced'],
  )
  const unexecuted = reportProofs({ ...scenario(context, {}), current: undefined })
  assert.equal(unexecuted.status, 'review')
  assert.deepEqual(unexecuted.findings, [])
})

test('counts the comparisons of each field on their own inside one case', async (t) => {
  const { context } = await load(t)
  const items = [{}, { id: 'RES-01-B', field: 'total', expected: 1 }]
  const given = {
    before: items,
    after: items,
    oldRun: run(match(), total(), total()),
    newRun: run(match(), total()),
  }
  const { report, states } = compared(context, given)
  assert.deepEqual(states, [
    'RES-01-A:preserved:same-proof',
    'RES-01-B:weakened:confirmations-reduced',
  ])
  assert.equal(report.status, 'blocked')
})

test('hides values and ignores the order of the input', async (t) => {
  const { context } = await load(t)
  const items = [{}, { id: 'RES-01-B' }, { id: 'RES-01-C', expected: 'segredo' }]
  const given = { before: items, after: [...items].reverse(), oldRun: run(match(), total(7)) }
  const first = reportProofs(scenario(context, given))
  const second = reportProofs(
    scenario(context, { ...given, before: [...items].reverse(), after: items }),
  )
  assert.deepEqual(second, first)
  assert.doesNotMatch(JSON.stringify(first), /cancelada|segredo|r-1|00000000-0000/u)
  assert.deepEqual(
    first.proofs.map(({ requirement: item }) => item.id),
    ['RES-01-A', 'RES-01-B', 'RES-01-C'],
  )
  assert.equal(first.proofs[0]?.requirement.case, CASE)
})
