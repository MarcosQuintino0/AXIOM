import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import {
  reportComparisons,
  summarizeComparisons,
} from '../../src/modules/automation/maintenance/comparisons/index.js'
import type {
  EvidenceRun,
  MaintenanceContext,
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
const UNDER = { delivery: 'v1', testRevision: 'suite-1' }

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
const total = (expected = 1234) =>
  match({ subject: { stage: 'persistence', target: 'reserva', field: 'total' }, expected })

async function load(t: TestContext) {
  const { root, request } = workspace(t)
  const path = request({ under: UNDER })
  return { root, path, context: await loadMaintenance(root, path) }
}

interface Scenario {
  items?: object[]
  current?: EvidenceRun | undefined
  before?: EvidenceRun
  beforeItems?: object[]
}

const set = (items: object[]) =>
  parseRequirements(requirements(items.map((item) => requirement(item))))

function scenario(context: MaintenanceContext, given: Scenario): MaintenanceContext {
  const { items = [{}], before, beforeItems = items } = given
  return {
    ...context,
    requirements: set(items),
    current: 'current' in given ? given.current : run(match()),
    baseline: before && { requirements: set(beforeItems), evidence: before, rules: undefined },
  }
}

const report = (context: MaintenanceContext, given: Scenario = {}) =>
  reportComparisons(scenario(context, given))
const codes = (result: ReturnType<typeof reportComparisons>) =>
  result.coverage.gaps.map(({ code }) => code)

/** Add a retry of the first attempt, planned and reported, with its own readings. */
function withRetry(base: EvidenceRun, readings: Reading[]): EvidenceRun {
  const [first] = base.attempts
  assert.ok(first)
  const attempt = { ...first.attempt, retry: 1 }
  return {
    ...base,
    batch: { ...base.batch, expected: [...base.batch.expected, attempt] },
    attempts: [...base.attempts, { ...first, attempt, readings }],
  }
}

test('reports one declared row through the command without granting acceptance', async (t) => {
  const { root, path } = await load(t)
  const result = await automationCommand(root, ['maintenance', 'comparisons', path])
  const { context } = await load(t)
  const direct = reportComparisons(context)
  assert.deepEqual(result, direct)
  assert.equal(direct.kind, 'automation-comparisons')
  assert.equal(direct.acceptance, 'not-granted')
  assert.equal(direct.status, 'complete')
  assert.equal(direct.coverage.state, 'complete')
  assert.deepEqual(direct.summary, {
    comparisons: 1,
    withoutRequirement: 0,
    reduced: null,
    coverage: 'complete',
  })
  assert.deepEqual(summarizeComparisons(context), direct.summary)
  assert.equal(direct.totals, null)
  const [row] = direct.rows
  assert.ok(row)
  assert.deepEqual(row.requirements, ['RES-01-A'])
  assert.equal(row.step, 'readback')
  assert.equal(row.stepReason, null)
  assert.equal(row.relation, 'declared')
  assert.deepEqual(row.attempts, { planned: 1, executed: 1 })
  assert.deepEqual(row.comparisons, { minimum: 1, maximum: 1 })
})

test('refuses an extra argument', async (t) => {
  const { root, path } = await load(t)
  await assert.rejects(
    automationCommand(root, ['maintenance', 'comparisons', path, 'extra']),
    /Expected automation maintenance/u,
  )
})

test('gives no step to a comparison without requirement', async (t) => {
  const { context } = await load(t)
  const result = report(context, { current: run(match(), total()) })
  const row = result.rows.find(({ field }) => field === 'total')
  assert.equal(row?.relation, 'without-requirement')
  assert.equal(row?.step, null)
  assert.equal(row?.stepReason, 'no-linked-requirement')
  assert.equal(result.summary.withoutRequirement, 1)
  assert.equal(result.status, 'review')
  assert.equal(result.coverage.state, 'complete')
})

test('gives no step when the linked requirements disagree', async (t) => {
  const { context } = await load(t)
  const result = report(context, {
    current: run(match(), match({ expected: 'ativa' })),
    items: [{}, { id: 'RES-01-B', step: 'action', expected: 'ativa' }],
  })
  assert.equal(result.rows[0]?.stepReason, 'requirements-disagree')
  assert.deepEqual(result.rows[0]?.requirements, ['RES-01-A', 'RES-01-B'])
})

test('marks readings that ask something else as partially declared', async (t) => {
  const { context } = await load(t)
  const other = report(context, { current: run(match(), match({ expected: 'ativa' })) })
  assert.equal(other.rows[0]?.relation, 'partially-declared')
  assert.equal(other.rows[0]?.expectationsVaried, true)
  const excess = report(context, { current: run(match(), match()) })
  assert.equal(excess.rows[0]?.relation, 'partially-declared')
  assert.equal(excess.rows[0]?.expectationsVaried, false)
  const asked = report(context, { current: run(match(), match()), items: [{ times: 2 }] })
  assert.equal(asked.rows[0]?.relation, 'declared')
})

test('flags a requirement whose comparison did not run or ran too little', async (t) => {
  const { context } = await load(t)
  const none = report(context, { current: run(total()) })
  assert.ok(codes(none).includes('requirement-comparison-not-run'))
  assert.equal(none.coverage.state, 'partial')
  const fewer = report(context, { items: [{ times: 2 }] })
  assert.deepEqual(codes(fewer), ['requirement-comparison-fewer'])
  const unplanned = report(context, { items: [{ case: OTHER }] })
  assert.ok(codes(unplanned).includes('requirement-comparison-not-run'))
})

test('keeps the multiplicity of retries apart', async (t) => {
  const { context } = await load(t)
  const current = withRetry(run(match(), match()), [match()])
  const result = report(context, { current, items: [{ times: 2 }] })
  assert.deepEqual(result.rows[0]?.comparisons, { minimum: 1, maximum: 2 })
  assert.deepEqual(result.rows[0]?.attempts, { planned: 2, executed: 2 })
  assert.equal(result.rows[0]?.attemptsWithOutcome.match, 2)
})

test('counts an unreported planned attempt as zero and as a gap', async (t) => {
  const { context } = await load(t)
  const base = withRetry(run(match()), [match()])
  const result = report(context, { current: { ...base, attempts: base.attempts.slice(0, 1) } })
  assert.deepEqual(result.rows[0]?.comparisons, { minimum: 0, maximum: 1 })
  assert.deepEqual(result.rows[0]?.attempts, { planned: 2, executed: 1 })
  assert.ok(codes(result).includes('attempt-not-reported'))
  assert.equal(result.coverage.state, 'partial')
})

test('reports unplanned, repeated and foreign attempts', async (t) => {
  const { context } = await load(t)
  const base = run(match())
  const retried = withRetry(base, [match()])
  const current = {
    ...base,
    attempts: [...retried.attempts, ...base.attempts],
    foreignAttempts: 3,
  }
  const result = report(context, { current })
  for (const code of ['attempt-unplanned', 'attempt-repeated', 'foreign-attempts'])
    assert.ok(codes(result).includes(code), code)
  assert.equal(result.coverage.gaps.find(({ code }) => code === 'foreign-attempts')?.count, 3)
})

test('never calls skipped, interrupted or failed attempts complete', async (t) => {
  const { context } = await load(t)
  const skipped = report(context, {
    current: runOf([{ readings: [], native: { status: 'skipped', packets: [] } }]),
  })
  assert.ok(codes(skipped).includes('attempt-skipped'))
  assert.ok(codes(skipped).includes('no-comparisons'))
  assert.deepEqual(skipped.rows, [])
  assert.equal(skipped.coverage.state, 'partial')
  const interrupted = report(context, {
    current: runOf([{ readings: [match()], native: { status: 'interrupted' } }]),
  })
  assert.ok(codes(interrupted).includes('attempt-interrupted'))
  assert.equal(interrupted.coverage.state, 'partial')
  const failed = report(context, { current: run(mismatch()) })
  assert.ok(codes(failed).includes('attempt-failed'))
  assert.equal(failed.rows[0]?.attemptsWithOutcome.mismatch, 1)
})

test('counts an entity mismatch and a dynamic expectation', async (t) => {
  const { context } = await load(t)
  const entity = { alias: 'reserva', field: 'id', actual: 'r-9', expected: 'r-1' }
  const wrong: Reading = {
    criterion: 'RES-01',
    subject: { stage: 'persistence', target: 'reserva', field: 'status' },
    expected: 'cancelada',
    entity,
    outcome: 'entity-mismatch',
  }
  const result = report(context, { current: run(wrong) })
  assert.equal(result.rows[0]?.attemptsWithOutcome['entity-mismatch'], 1)
  const dynamic = report(context, {
    current: run(match({ expected: 'r-1' })),
    items: [{ expected: undefined, expectedFrom: 'entity' }],
  })
  assert.equal(dynamic.rows[0]?.relation, 'declared')
})

test('does not call identities bound in each attempt a varied expectation', async (t) => {
  const { context } = await load(t)
  const bound = (id: string) =>
    match({ expected: id, entity: { alias: 'reserva', field: 'codigo', actual: id, expected: id } })
  const items = [{ expected: undefined, expectedFrom: 'entity' }]
  const current = withRetry(run(bound('r-1')), [bound('r-2')])
  assert.equal(report(context, { current, items }).rows[0]?.expectationsVaried, false)
  assert.equal(report(context, { current }).rows[0]?.expectationsVaried, true)
})

test('does not count stale or unidentified evidence as complete', async (t) => {
  const { context } = await load(t)
  const stale = report(context, {
    current: { ...run(match()), freshness: 'other-revision' },
    before: run(match()),
  })
  assert.equal(stale.coverage.state, 'partial')
  assert.ok(codes(stale).includes('evidence-of-other-revision'))
  assert.equal(stale.summary.reduced, null)
  assert.equal(stale.totals, null)
  assert.equal(stale.rows[0]?.baseline, null)
  const unknown = report(context, { current: { ...run(match()), freshness: 'not-declared' } })
  assert.ok(codes(unknown).includes('revision-not-declared'))
})

test('reports nothing executed without a current run', async (t) => {
  const { context } = await load(t)
  const result = report(context, { current: undefined, before: run(match()) })
  assert.equal(result.coverage.state, 'not-executed')
  assert.deepEqual(codes(result), ['no-current-run'])
  assert.deepEqual(result.rows, [])
  assert.equal(result.summary.reduced, null)
  assert.equal(result.evidence, null)
  assert.equal(result.status, 'review')
})

test('reports suite cases outside the run', async (t) => {
  const { context } = await load(t)
  const current = runOf([{ caseId: OTHER, readings: [match()] }])
  const result = report(context, { current })
  const outside = result.coverage.gaps.find(({ code }) => code === 'suite-case-outside-run')
  assert.equal(outside?.case, CASE)
})

test('reports vanished rows and lost requirements against the baseline', async (t) => {
  const { context } = await load(t)
  const vanished = report(context, { before: run(match(), total()) })
  const row = vanished.rows.find(({ field }) => field === 'total')
  assert.equal(row?.relation, null)
  assert.deepEqual(row?.comparisons, { minimum: 0, maximum: 0 })
  assert.equal(row?.baseline?.before, 1)
  assert.equal(row?.baseline?.after, 0)
  assert.equal(vanished.summary.reduced, 1)
  assert.equal(vanished.summary.comparisons, 1)
  const lost = report(context, { items: [], beforeItems: [{}], before: run(match()) })
  assert.equal(lost.rows[0]?.baseline?.requirementLost, true)
  assert.equal(lost.totals?.[0]?.requirementLost, true)
  assert.equal(lost.totals?.[0]?.reduced, false)
  assert.equal(lost.status, 'review')
})

test('judges a moved case on the total across cases', async (t) => {
  const { context } = await load(t)
  const moved = report(context, {
    items: [{ case: OTHER }],
    beforeItems: [{}],
    current: runOf([{ caseId: OTHER, readings: [match()] }]),
    before: run(match()),
  })
  assert.deepEqual(
    moved.rows.map((item) => [item.case, item.baseline?.before, item.baseline?.after]),
    [
      [CASE, 1, 0],
      [OTHER, 0, 1],
    ],
  )
  assert.equal(moved.summary.reduced, 0)
  assert.equal(moved.totals?.[0]?.requirementLost, false)
})

test('counts only passed attempts in the confirmed minimum', async (t) => {
  const { context } = await load(t)
  const result = report(context, { current: run(mismatch()), before: run(match()) })
  assert.equal(result.totals?.[0]?.after, 0)
  assert.equal(result.totals?.[0]?.reduced, true)
  const retried = report(context, {
    current: withRetry(run(match(), match()), [match()]),
    before: run(match(), match()),
  })
  assert.equal(retried.totals?.[0]?.before, 2)
  assert.equal(retried.totals?.[0]?.after, 1)
})

test('does not depend on the order of the input', async (t) => {
  const { context } = await load(t)
  const current = runOf([
    { readings: [match(), total()] },
    { caseId: OTHER, readings: [total(), match()] },
  ])
  const items = [{}, { id: 'RES-01-B', case: OTHER }]
  const forward = report(context, { current, items, before: current })
  const reversed = {
    ...current,
    batch: { ...current.batch, expected: [...current.batch.expected].reverse() },
    attempts: [...current.attempts]
      .reverse()
      .map((item) => ({ ...item, readings: [...item.readings].reverse() })),
  }
  const backward = report(context, {
    current: reversed,
    items: [...items].reverse(),
    before: reversed,
  })
  assert.deepEqual(backward, forward)
})

test('never discloses expected values, observed values or entity identities', async (t) => {
  const { context } = await load(t)
  const secret = match({
    expected: 'segredo-esperado',
    entity: { alias: 'reserva', field: 'id', actual: 'id-secreto', expected: 'id-secreto' },
  })
  const current = run(secret, total(987654))
  const result = report(context, { current, before: current })
  const text = JSON.stringify(result)
  for (const value of ['segredo-esperado', 'id-secreto', '987654', 'cancelada'])
    assert.ok(!text.includes(value), value)
})

test('groups thousands of readings into distinct rows', async (t) => {
  const { context } = await load(t)
  const base = run(match())
  const [first] = base.attempts
  assert.ok(first)
  const readings = Array.from({ length: 5000 }, (_, index) =>
    match({ subject: { stage: 'api', target: 'item', field: 'f' + (index % 50) } }),
  )
  const result = report(context, {
    current: { ...base, attempts: [{ ...first, readings }] },
  })
  assert.equal(result.rows.length, 50)
  assert.deepEqual(result.rows[0]?.comparisons, { minimum: 100, maximum: 100 })
})
