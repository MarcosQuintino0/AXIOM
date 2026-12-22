import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import type { briefCommand } from '../../src/modules/automation/api/workflow/brief.js'
import { automationCommand } from '../../src/modules/automation/index.js'

type Brief = Awaited<ReturnType<typeof briefCommand>>

const at = '2026-12-16T12:01:00.000Z'

function mission() {
  return {
    id: 'orders',
    objective: 'Confirm that cancellation restores a reservation exactly once',
    environment: 'synthetic-local',
    operations: ['cancelOrder'],
    sources: [
      { id: 'rule', kind: 'approved_rule', reference: 'ORD-7@2' },
      { id: 'measured', kind: 'measurement', reference: 'evidence/stock.txt' },
      { id: 'uncited', kind: 'implementation', reference: 'src/cancel.ts@abcdef' },
    ],
    actors: {
      planner: 'a',
      critic: 'b',
      author: 'c',
      reviewer: 'd',
      owner: 'qa',
      adjudicator: 'e',
    },
    startedAt: '2026-12-16T12:00:00.000Z',
    budget: { maxEvents: 30, maxWorkUnits: 60, maxElapsedMs: 3600000, maxReturnsPerStageItem: 2 },
  }
}

function event(id: string, actor: string, payload: object) {
  return { id, missionId: 'orders', actor, at, units: 1, ...payload }
}

const selected = {
  id: 'P02',
  operationId: 'cancelOrder',
  effectId: 'restore',
  condition: 'Stock 9 with one unit reserved  for the order',
  risk: 'high',
  evidence: 'Independent GET of the stock',
  fault: 'Cancellation may restore the stock twice',
  sourceRefs: ['measured', 'rule'],
  expected: 'Final stock 10 after two cancellations',
  candidateIds: ['a1', 'b1'],
  decision: 'automate',
  reason: 'Separates a duplicate restore from an HTTP success',
  criterion: { id: 'C4', revision: '3' },
  ruleRevision: '2',
  basis: 'rule',
}

const second = { ...selected, id: 'P03', effectId: 'transition', candidateIds: ['a2'] }

function candidate(id: string, effectId = selected.effectId) {
  return {
    id,
    operationId: selected.operationId,
    effectId,
    condition: 'SENTINEL-condition-' + id,
    risk: 'high',
    evidence: 'SENTINEL-evidence-' + id,
    fault: 'SENTINEL-fault-' + id,
    sourceRefs: ['rule'],
  }
}

function analysis(actor: string, ...candidates: object[]) {
  return event('analysis-' + actor, actor, {
    type: 'analysis',
    context: 'SENTINEL-context-' + actor,
    candidates,
  })
}

const planner = analysis('a', candidate('a1'))
const critic = analysis('b', candidate('b1'))
const plannerOfTwo = analysis('a', candidate('a1'), candidate('a2', 'transition'))

function plan(cases: object[] = [selected], revision = 1, addresses: string[] = []) {
  return event('plan-' + revision, 'a', {
    type: 'reconcile',
    revision,
    reason: 'SENTINEL-reconcile',
    cases,
    addresses,
  })
}

function approve(item = selected, revision = 1) {
  return event('approve-' + item.id + '-' + revision, 'b', {
    type: 'plan_review',
    caseId: item.id,
    caseRevision: revision,
    verdict: 'approve',
    expected: item.expected,
    basis: item.basis,
    rationale: 'SENTINEL-rationale',
  })
}

const ready = () => [planner, critic, plan(), approve()]
const both = () => [plannerOfTwo, critic, plan([selected, second]), approve(), approve(second)]

function start() {
  return event('start-1', 'c', {
    type: 'start_attempt',
    caseId: 'P02',
    caseRevision: 1,
    attemptId: 'run-1',
    specRef: 'tests/orders/cancel.spec.ts',
    specRevision: 'git-1',
  })
}

const receipt = () =>
  event('receipt-1', 'c', {
    type: 'record_attempt',
    attemptId: 'run-1',
    outcome: 'recorded',
    evidence: 'artifacts/1/terminal.json',
  })

const issue = {
  key: 'ambiguous-read',
  detail: 'The read may reuse the POST response',
  evidence: 'artifacts/review.txt',
  closeWhen: 'The proof shows a new GET with the created ID',
}

function save(t: TestContext, events: object[], extra: object = {}) {
  const root = mkdtempSync(join(tmpdir(), 'workflow-brief-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const journal = { schemaVersion: 1, mission: mission(), events, ...extra }
  writeFileSync(join(root, 'flow.json'), JSON.stringify(journal, null, 2) + '\n')
  return root
}

async function brief(root: string, ...ids: string[]) {
  return (await automationCommand(root, ['api', 'brief', 'flow.json', ...ids])) as Brief
}

test('preserves the approved case, its cited sources and the digest of the journal', async (t) => {
  const root = save(t, ready())
  const result = await brief(root)
  const sha256 = createHash('sha256')
    .update(readFileSync(join(root, 'flow.json')))
    .digest('hex')
  assert.deepEqual(result, {
    schemaVersion: 1,
    missionId: 'orders',
    objective: mission().objective,
    environment: 'synthetic-local',
    plan: { revision: 1, file: 'flow.json', sha256 },
    cases: [
      {
        id: 'P02',
        revision: 1,
        planEvent: 'plan-1',
        reviewEvent: 'approve-P02-1',
        operationId: 'cancelOrder',
        effectId: 'restore',
        criterion: selected.criterion,
        condition: selected.condition,
        expected: selected.expected,
        risk: 'high',
        fault: selected.fault,
        evidence: selected.evidence,
        reason: selected.reason,
        rule: { basis: 'rule', revision: '2', kind: 'approved_rule', reference: 'ORD-7@2' },
        sources: [mission().sources[1], mission().sources[0]],
      },
    ],
    pending: [],
  })
  assert.equal(JSON.stringify(await brief(root)), JSON.stringify(result))
  assert.doesNotMatch(JSON.stringify(result), /SENTINEL|candidates|uncited/)
})

test('selects by ID and keeps every other unfinished case visible', async (t) => {
  const root = save(t, both())
  const all = await brief(root)
  assert.deepEqual(
    all.cases.map(({ id }) => id),
    ['P02', 'P03'],
  )
  assert.deepEqual(await brief(root, 'P03', 'P02'), all)
  const one = await brief(root, 'P03')
  assert.deepEqual(
    one.cases.map(({ id }) => id),
    ['P03'],
  )
  assert.deepEqual(one.pending, [{ caseId: 'P02', caseRevision: 1, status: 'author', owner: 'c' }])
})

test('rejects unknown, repeated and unapproved identifiers with their state', async (t) => {
  const blocked = { ...second, decision: 'blocked' }
  const review = event('blocked-review', 'b', {
    type: 'plan_review',
    caseId: 'P03',
    caseRevision: 1,
    verdict: 'approve',
    rationale: 'Queue unavailable',
  })
  const root = save(t, [plannerOfTwo, critic, plan([selected, blocked]), approve(), review])
  await assert.rejects(brief(root, 'P09'), /Unknown case ID P09/)
  await assert.rejects(brief(root, 'P02', 'P02'), /Repeated case ID P02: status author/)
  await assert.rejects(brief(root, 'P03'), /P03 is not ready.*status recovery, decision blocked/)
  assert.deepEqual((await brief(root)).pending, [
    { caseId: 'P03', caseRevision: 1, status: 'recovery', owner: 'qa' },
  ])
  const open = save(t, [...ready(), start()])
  await assert.rejects(brief(open, 'P02'), /status attempt_open/)
  const running = await brief(open)
  assert.deepEqual(running.cases, [])
  assert.equal(running.pending[0]?.status, 'attempt_open')
})

test('refuses a missing analysis or an unfrozen plan without leaking either', async (t) => {
  const refusal = (pattern: RegExp) => (error: unknown) => {
    assert.ok(error instanceof Error)
    assert.match(error.message, pattern)
    assert.doesNotMatch(error.message, /SENTINEL/)
    return true
  }
  for (const events of [[], [planner], [critic], [planner, critic]])
    await assert.rejects(brief(save(t, events)), refusal(/No frozen plan/))
  const unreviewed = save(t, [planner, critic, plan()])
  await assert.rejects(brief(unreviewed, 'P02'), refusal(/not frozen; awaiting P02 \(plan_review/))
  const partial = save(t, [plannerOfTwo, critic, plan([selected, second]), approve()])
  await assert.rejects(brief(partial, 'P02'), refusal(/not frozen; awaiting P03 \(plan_review\)/))
  await assert.rejects(automationCommand(partial, ['api', 'brief']), /api brief JOURNAL\.json/)
  await assert.rejects(automationCommand(partial, ['api', 'other']), /workflow\|brief\|metrics/)
})

test('carries the open proof criticism back to the author', async (t) => {
  const critique = event('proof-1', 'd', {
    type: 'proof_review',
    attemptId: 'run-1',
    verdict: 'implementation',
    issue,
  })
  const result = await brief(save(t, [...ready(), start(), receipt(), critique]))
  const { key, detail, evidence, closeWhen } = issue
  assert.deepEqual(result.cases[0]?.correction, {
    key,
    detail,
    evidence,
    closeWhen,
    eventId: 'proof-1',
  })
  assert.equal(result.cases[0]?.reviewEvent, 'approve-P02-1')
})

test('identifies the owner ruling event when it is the cited basis', async (t) => {
  const conflict = event('conflict', 'b', {
    type: 'plan_review',
    caseId: 'P02',
    caseRevision: 1,
    verdict: 'rule_conflict',
    issue,
  })
  const ruling = event('ruling', 'qa', {
    type: 'resolve',
    caseId: 'P02',
    issueId: 'conflict',
    disposition: 'reopen',
    reason: 'Owner decision',
    evidence: 'evidence/decision.txt',
    ruling: { expected: 'Final stock 10', ruleRevision: '3' },
  })
  const revised = {
    ...selected,
    expected: 'Final stock 10',
    basis: 'ruling',
    ruleRevision: '3',
    sourceRefs: ['rule', 'ruling'],
  }
  const events = [planner, critic, plan(), conflict, ruling, plan([revised], 2, ['conflict'])]
  const result = await brief(save(t, [...events, approve(revised, 2)]))
  assert.deepEqual(result.cases[0]?.rule, {
    basis: 'ruling',
    revision: '3',
    kind: 'owner_ruling',
    eventId: 'ruling',
    actor: 'qa',
    at,
  })
  assert.deepEqual(result.cases[0]?.sources, [mission().sources[0]])
  assert.equal(result.cases[0]?.planEvent, 'plan-2')
  assert.equal(result.cases[0]?.revision, 2)
  assert.equal(Object.hasOwn(result.cases[0] ?? {}, 'correction'), false)
})

test('releases no authoring work while paused or out of budget', async (t) => {
  const pause = event('pause', 'qa', { type: 'pause', reason: 'Waiting for session evidence' })
  await assert.rejects(brief(save(t, [...ready(), pause])), /paused; no authoring work/)
  const resume = event('resume', 'qa', { type: 'resume', reason: 'Session confirmed' })
  assert.equal((await brief(save(t, [...ready(), pause, resume]))).cases.length, 1)
  const late = save(t, ready(), { asOf: '2026-12-16T13:00:00.000Z' })
  await assert.rejects(brief(late), /budget exhausted \(elapsedMs\)/)
  const limited = mission()
  limited.budget.maxEvents = 4
  await assert.rejects(brief(save(t, ready(), { mission: limited })), /exhausted \(events\)/)
})
