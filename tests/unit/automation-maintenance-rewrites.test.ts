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
  CASE,
  type CaseRun,
  match,
  requirement,
  requirements,
  workspace,
} from '../support/maintenance-fixtures.js'

const OTHER = 'RES-02-OUTRO'
const THIRD = 'RES-03-NOVO'
const Y = 'estornada'
const Z = 'arquivada'
const VALUES = /cancelada|estornada|arquivada/u

const A = { id: 'RES-01-A', critical: true }
const B = { id: 'RES-01-B', critical: true, case: OTHER, expected: Y }
const C = { id: 'RES-01-C', critical: true }
const D = { id: 'RES-01-D', critical: true, case: OTHER }

const x = () => match()
const y = () => match({ expected: Y })
const z = () => match({ expected: Z })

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

/** One run with the readings of the main case and, optionally, of the other case. */
const run = (main: Reading[], other?: Reading[]) =>
  runOf([{ readings: main }, ...(other ? [{ caseId: OTHER, readings: other }] : [])])

const set = (items: object[]) =>
  parseRequirements(requirements(items.map((item) => requirement(item))))

async function load(t: TestContext) {
  const { root, request } = workspace(t)
  return loadMaintenance(root, request({ under: { delivery: 'v1', testRevision: 'suite-1' } }))
}

interface Scenario {
  before?: object[]
  after: object[]
  oldRun?: EvidenceRun
  newRun: EvidenceRun
  approvals?: object[]
}

const decision = (extra: object) => ({
  requirement: A.id,
  kind: 'changed',
  reviewer: 'Bia',
  reason: 'Regra revisada',
  revision: '3',
  ...extra,
})

function compared(context: MaintenanceContext, given: Scenario) {
  const { before = [A, B], oldRun = run([x()], [y()]) } = given
  const approvals: ProofApproval[] = parseApprovals({
    schema: 1,
    approvals: (given.approvals ?? []).map(decision),
  })
  const report = reportProofs({
    ...context,
    requirements: set(given.after),
    current: given.newRun,
    baseline: { requirements: set(before), evidence: oldRun, rules: undefined },
    approvals,
  })
  assert.ok(report.comparison)
  assert.doesNotMatch(JSON.stringify(report), VALUES)
  const { changes } = report.comparison
  const states = changes.map((item) => `${item.requirement}:${item.state}:${item.reason}`)
  const carriers = changes.map((item) => `${item.requirement}>${item.carriedBy ?? ''}`)
  const codes = report.findings.map(({ code }) => code)
  return { report, states, carriers, codes }
}

const REWRITTEN: Scenario = { after: [{ ...A, expected: Y }], newRun: run([y()]) }
const DEFECT = ['RES-01-A:changed:expected-changed', 'RES-01-B:lost:requirement-removed']
const REMOVE_B = { requirement: B.id, kind: 'removed' }

test('keeps a rewritten critical proof from leaving its place to another claim', async (t) => {
  const context = await load(t)
  const result = compared(context, REWRITTEN)
  assert.deepEqual(result.states, DEFECT)
  assert.equal(result.report.summary.proven, 1)
  assert.equal(result.report.status, 'blocked')
})

test('does not release a rewritten proof by a removal decision', async (t) => {
  const context = await load(t)
  for (const approvals of [[{ kind: 'removed' }], [{ kind: 'removed' }, REMOVE_B]]) {
    const result = compared(context, { ...REWRITTEN, approvals })
    assert.equal(result.states[0], DEFECT[0])
    assert.deepEqual(result.codes, ['unused-approval'])
    assert.equal(result.report.status, 'blocked')
  }
})

test('releases a rewrite only with the new expectation and each loss on its own', async (t) => {
  const context = await load(t)
  const table: [object, string][] = [
    [{}, 'approval-without-expectation'],
    [{ expected: Z }, 'approval-of-other-expectation'],
    [{ expected: 'cancelada' }, 'approval-of-other-expectation'],
  ]
  for (const [extra, code] of table) {
    const result = compared(context, { ...REWRITTEN, approvals: [extra, REMOVE_B] })
    assert.deepEqual(result.codes, [code])
    assert.equal(result.report.status, 'blocked')
  }
  const alone = compared(context, { ...REWRITTEN, approvals: [{ expected: Y }] })
  assert.deepEqual(alone.states, ['RES-01-A:approved:expected-changed', DEFECT[1]])
  assert.equal(alone.report.status, 'blocked')
  const both = compared(context, { ...REWRITTEN, approvals: [{ expected: Y }, REMOVE_B] })
  assert.deepEqual(both.states, [
    'RES-01-A:approved:expected-changed',
    'RES-01-B:approved:requirement-removed',
  ])
  assert.equal(both.report.status, 'complete')
})

test('reserves the rewritten slot also against a claim that is not critical', async (t) => {
  const context = await load(t)
  const table: [boolean, string][] = [
    [true, 'blocked'],
    [false, 'review'],
  ]
  for (const [mandatory, status] of table) {
    const before = [A, { ...B, critical: false, mandatory }]
    const open = compared(context, { ...REWRITTEN, before })
    assert.deepEqual(open.states, DEFECT)
    assert.equal(open.report.status, 'blocked')
    const approved = compared(context, { ...REWRITTEN, before, approvals: [{ expected: Y }] })
    assert.equal(approved.report.status, status)
  }
})

test('sees values exchanged together with new requirement IDs', async (t) => {
  const context = await load(t)
  const given = {
    after: [
      { ...C, expected: Y },
      { ...D, expected: 'cancelada' },
    ],
    newRun: run([y()], [x()]),
  }
  const result = compared(context, given)
  assert.deepEqual(result.states, [
    'RES-01-A:changed:expected-changed',
    'RES-01-B:changed:expected-changed',
  ])
  assert.deepEqual(result.carriers, ['RES-01-A>RES-01-C', 'RES-01-B>RES-01-D'])
  assert.equal(result.report.status, 'blocked')
  const approvals = [{ expected: Y }, { requirement: B.id, expected: 'cancelada' }]
  assert.equal(compared(context, { ...given, approvals }).report.status, 'complete')
})

test('sees cases exchanged under the same requirement IDs', async (t) => {
  const context = await load(t)
  const result = compared(context, {
    after: [
      { ...A, case: OTHER },
      { ...B, case: CASE },
    ],
    newRun: run([y()], [x()]),
  })
  assert.deepEqual(result.states, [
    'RES-01-A:changed:expected-changed',
    'RES-01-B:changed:expected-changed',
  ])
  assert.deepEqual(result.carriers, ['RES-01-A>RES-01-B', 'RES-01-B>RES-01-A'])
  assert.equal(result.report.status, 'blocked')
})

test('takes the only renamed requirement left in the case of a critical proof', async (t) => {
  const context = await load(t)
  const result = compared(context, { after: [{ ...C, expected: Y }], newRun: run([y()]) })
  assert.deepEqual(result.states, DEFECT)
  assert.deepEqual(result.carriers, ['RES-01-A>RES-01-C', 'RES-01-B>'])
  assert.equal(result.report.status, 'blocked')
  const unbound = { ...C, expected: Y, entity: undefined }
  const dropped = compared(context, { after: [unbound], newRun: run([y()]) })
  assert.equal(dropped.states[0], 'RES-01-A:weakened:entity-dropped')
})

test('never takes an unchanged neighbour of the same case', async (t) => {
  const context = await load(t)
  const neighbour = { ...B, case: CASE }
  for (const id of [B.id, C.id]) {
    const result = compared(context, {
      before: [A, neighbour],
      after: [{ ...neighbour, id }],
      oldRun: run([x(), y()]),
      newRun: run([y()]),
    })
    assert.deepEqual(result.states, [
      'RES-01-A:lost:requirement-removed',
      'RES-01-B:preserved:same-proof',
    ])
  }
})

test('gives one current requirement to one claim, the one that kept its ID first', async (t) => {
  const context = await load(t)
  const before = [A, { ...B, case: CASE }]
  const oldRun = run([x(), y()])
  const contested = compared(context, {
    before,
    after: [{ ...C, expected: Z }],
    oldRun,
    newRun: run([z()]),
  })
  assert.deepEqual(contested.states, DEFECT)
  assert.deepEqual(contested.carriers, ['RES-01-A>RES-01-C', 'RES-01-B>'])
  const after = [{ ...B, case: CASE, expected: Z }]
  const kept = compared(context, { before, after, oldRun, newRun: run([z()]) })
  assert.deepEqual(kept.states, [
    'RES-01-A:lost:requirement-removed',
    'RES-01-B:changed:expected-changed',
  ])
})

test('lets no equal twin of the same case hide a new ID with a new value', async (t) => {
  const context = await load(t)
  const oldRun = run([x(), x()])
  for (const critical of [true, false]) {
    const twin = { ...B, case: CASE, expected: 'cancelada', critical }
    const before = [A, twin]
    const given = { before, oldRun, after: [twin, { ...C, expected: Y }], newRun: run([x(), y()]) }
    const result = compared(context, given)
    assert.equal(result.states[0], DEFECT[0])
    assert.equal(result.carriers[0], 'RES-01-A>RES-01-C')
    const weak = compared(context, { ...given, approvals: [{ kind: 'weakened' }] })
    assert.equal(weak.report.status, 'blocked')
    const merged = compared(context, {
      ...given,
      after: [
        { ...twin, critical: true, times: 2 },
        { ...C, expected: Y },
      ],
      newRun: run([x(), x(), y()]),
    })
    assert.deepEqual(merged.states, [
      'RES-01-A:preserved:same-proof',
      'RES-01-B:preserved:same-proof',
      'RES-01-C:added:not-in-baseline',
    ])
  }
})

test('asks for the new value when another proof moves into the case of a removed one', async (t) => {
  const context = await load(t)
  const result = compared(context, { after: [{ ...B, case: CASE }], newRun: run([y()]) })
  assert.deepEqual(result.states, DEFECT)
  assert.deepEqual(result.carriers, ['RES-01-A>RES-01-B', 'RES-01-B>'])
})

test('tells the reviewer about every reduction that comes with a rewrite', async (t) => {
  const context = await load(t)
  const result = compared(context, {
    before: [{ ...A, times: 2 }],
    after: [{ ...A, expected: Y, mandatory: false }],
    oldRun: run([x(), x()]),
    newRun: run([y()]),
  })
  const detail = result.report.comparison?.changes[0]?.detail ?? ''
  assert.match(detail, /esperado mudou\. .*opcional\. .*menos comparações/u)
})

test('keeps pure renames, pure moves and non-critical exchanges complete', async (t) => {
  const context = await load(t)
  const renamed = compared(context, {
    after: [C, { ...D, expected: Y }],
    newRun: run([x()], [y()]),
  })
  const moved = compared(context, {
    after: [{ ...A, case: THIRD }, B],
    newRun: runOf([
      { caseId: THIRD, readings: [x()] },
      { caseId: OTHER, readings: [y()] },
    ]),
  })
  const plain = [A, B].map((item) => ({ ...item, critical: false }))
  const exchanged = compared(context, {
    before: plain,
    after: [
      { ...C, critical: false, expected: Y },
      { ...D, critical: false },
    ],
    newRun: run([y()], [x()]),
  })
  for (const result of [renamed, moved, exchanged]) {
    assert.equal(result.report.status, 'complete')
    assert.equal(result.report.comparison?.summary.preserved, 2)
  }
})

test('gives the same report whatever the order of the input', async (t) => {
  const context = await load(t)
  const before = [A, B, { ...C, case: CASE, expected: Z }]
  const after = [
    { ...D, case: CASE, expected: Y },
    { ...D, id: 'RES-01-E', case: CASE, expected: 'outra' },
  ]
  const given = { before, after, oldRun: run([x(), z()], [y()]), newRun: run([y()]) }
  const first = compared(context, given)
  const second = compared(context, {
    ...given,
    before: [...before].reverse(),
    after: [...after].reverse(),
  })
  assert.deepEqual(second.report, first.report)
})

test('impact reserves a renamed rewrite before checking the other protected requirement', async (t) => {
  const context = await load(t)
  const baseline = { requirements: set([A, B]), evidence: run([x()], [y()]), rules: undefined }
  const requirements = set([{ ...C, expected: Y }])
  const blocked = (items: object[]) => {
    const approvals = parseApprovals({ schema: 1, approvals: items.map(decision) })
    return removedProtections({ ...context, baseline, requirements, approvals })
      .map(({ requirement }) => requirement)
      .sort()
  }
  assert.deepEqual(blocked([]), [A.id, B.id])
  assert.deepEqual(blocked([{ kind: 'removed' }, REMOVE_B]), [A.id])
  assert.deepEqual(blocked([{ expected: Y }, REMOVE_B]), [])
})
