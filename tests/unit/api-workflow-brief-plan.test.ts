import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { automationCommand } from '../../src/modules/automation/index.js'

const at = '2026-12-16T12:01:00.000Z'

const selected = {
  id: 'P02',
  operationId: 'cancelOrder',
  effectId: 'restore',
  condition: 'Stock 9 with one unit reserved',
  risk: 'high',
  evidence: 'Independent GET of the stock',
  fault: 'The stock may be restored twice',
  sourceRefs: ['rule'],
  expected: 'Final stock 10',
  candidateIds: ['a1', 'b1'],
  decision: 'automate',
  reason: 'Separates a duplicate restore',
  criterion: { id: 'C4', revision: '3' },
  ruleRevision: '2',
  basis: 'rule',
}

function event<T extends object>(id: string, actor: string, payload: T) {
  return { id, missionId: 'orders', actor, at, units: 1, ...payload }
}

function analysis(actor: string, id: string) {
  const { operationId, effectId, risk, sourceRefs } = selected
  return event('analysis-' + actor, actor, {
    type: 'analysis',
    context: 'SENTINEL-context-' + actor,
    candidates: [
      {
        id,
        operationId,
        effectId,
        risk,
        sourceRefs,
        condition: 'SENTINEL-condition',
        evidence: 'SENTINEL-evidence',
        fault: 'SENTINEL-fault',
      },
    ],
  })
}

function journal() {
  return {
    schemaVersion: 1,
    mission: {
      id: 'orders',
      objective: 'Restore a reservation exactly once',
      environment: 'synthetic-local',
      operations: ['cancelOrder'],
      sources: [{ id: 'rule', kind: 'approved_rule', reference: 'ORD-7@2' }],
      actors: { planner: 'a', critic: 'b', author: 'c', reviewer: 'd', owner: 'qa' },
      startedAt: '2026-12-16T12:00:00.000Z',
      budget: {
        maxEvents: 30,
        maxWorkUnits: 60,
        maxElapsedMs: 3600000,
        maxReturnsPerStageItem: 2,
      },
    },
    events: [
      analysis('a', 'a1'),
      analysis('b', 'b1'),
      event('plan-1', 'a', {
        type: 'reconcile',
        revision: 1,
        reason: 'SENTINEL-reconcile',
        cases: [selected],
        addresses: [],
      }),
      event('approve', 'b', {
        type: 'plan_review',
        caseId: 'P02',
        caseRevision: 1,
        verdict: 'approve',
        expected: selected.expected,
        basis: selected.basis,
        rationale: 'SENTINEL-rationale',
      }),
    ],
  }
}

const delivery = {
  organization: 'org',
  product: 'shop',
  version: '1.0',
  environment: 'synthetic-local',
  profile: 'qa',
  components: { api: 'abc' },
}

const criterion = {
  id: 'C4',
  revision: '3',
  layer: 'backend',
  proof: 'persistence',
  dataMode: 'write',
  runs: ['run-a', 'run-b'],
}

const coverage = (item: object = {}, extra: object = {}) => ({
  schema: 1,
  delivery,
  planned: [{ ...criterion, ...item }],
  ...extra,
})

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'brief-plan-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const save = (name: string, value: unknown) =>
    writeFileSync(join(root, name), JSON.stringify(value))
  save('flow.json', journal())
  save('plan.json', coverage())
  const brief = async (...args: string[]) => {
    const output = await automationCommand(root, ['api', 'brief', 'flow.json', ...args])
    return JSON.parse(JSON.stringify(output)) as {
      delivery?: unknown
      coveragePlan?: { file: string; sha256: string }
      cases: Record<string, unknown>[]
    }
  }
  return { save, brief }
}

const withPlan = ['--plan', 'plan.json']
const again = [...withPlan, '--previous', 'previous.json']

test('adds proof, data mode and runs from the coverage plan without leaking the journal', async (t) => {
  const { brief } = workspace(t)
  const plain = await brief('P02')
  const result = await brief('P02', ...withPlan)
  const item = result.cases[0] ?? {}
  assert.deepEqual(
    [item.layer, item.proof, item.dataMode, item.runs],
    ['backend', 'persistence', 'write', ['run-a', 'run-b']],
  )
  assert.equal('absent' in item || 'reuse' in item, false)
  assert.deepEqual(result.delivery, delivery)
  assert.equal(result.coveragePlan?.file, 'plan.json')
  assert.match(result.coveragePlan?.sha256 ?? '', /^[0-9a-f]{64}$/)
  assert.doesNotMatch(JSON.stringify(result), /SENTINEL/)
  assert.equal('delivery' in plain || 'proof' in (plain.cases[0] ?? {}), false)
  assert.deepEqual(await brief(...withPlan, 'P02'), result)
})

test('names the absent proof and data mode instead of assuming them', async (t) => {
  const { save, brief } = workspace(t)
  save('plan.json', coverage({ proof: undefined, dataMode: undefined }))
  const item = (await brief(...withPlan)).cases[0] ?? {}
  assert.deepEqual(item.absent, ['proof', 'dataMode'])
  assert.equal('proof' in item || 'dataMode' in item, false)
})

const divergences: [string, object, RegExp][] = [
  ['unknown criterion', coverage({ id: 'C9' }), /C9 is not cited/],
  ['other revision', coverage({ revision: '4' }), /C4 revision differs: plan 4, journal 3/],
  [
    'other delivery',
    coverage({}, { delivery: { ...delivery, environment: 'other' } }),
    /delivery environment differs/,
  ],
  ['missing runs', coverage({ runs: undefined }), /entry 1 lacks runs/],
  ['empty runs', coverage({ runs: [] }), /entry 1 lacks runs/],
  ['repeated runs', coverage({ runs: ['run-a', 'run-a'] }), /unique planned runs/],
  ['invalid proof', coverage({ proof: 'screen' }), /Screen proof/],
  ['duplicated criterion', coverage({}, { planned: [criterion, criterion] }), /Duplicate planned/],
  ['empty plan', coverage({}, { planned: [] }), /at least one planned criterion/],
  ['not a plan', [], /JSON object/],
]

for (const [name, plan, message] of divergences)
  test('blocks a brief when the plan has ' + name, async (t) => {
    const { save, brief } = workspace(t)
    save('plan.json', plan)
    await assert.rejects(brief(...withPlan), message)
  })

test('blocks a case whose criterion is absent from the plan', async (t) => {
  const { save, brief } = workspace(t)
  const flow = journal()
  const other = { ...selected, id: 'P03', effectId: 'other', candidateIds: ['a2'] }
  const extra = analysis('a', 'a2')
  extra.candidates = extra.candidates.map((item) => ({ ...item, effectId: 'other' }))
  const [first, second, , approval] = flow.events
  const both = {
    ...first,
    candidates: [...analysis('a', 'a1').candidates, ...extra.candidates],
  }
  const reconcile = event('plan-1', 'a', {
    type: 'reconcile',
    revision: 1,
    reason: 'Both',
    cases: [selected, { ...other, criterion: { id: 'C5', revision: '1' } }],
    addresses: [],
  })
  const approveOther = { ...approval, id: 'approve-2', caseId: 'P03' }
  save('flow.json', { ...flow, events: [both, second, reconcile, approval, approveOther] })
  await assert.rejects(brief(...withPlan), /C5 of case P03 is absent from the plan/)
  assert.equal((await brief('P02', ...withPlan)).cases.length, 1)
})

test('reuses a previous brief only when every identity matches', async (t) => {
  const { save, brief } = workspace(t)
  save('previous.json', await brief(...withPlan))
  assert.deepEqual((await brief(...again)).cases[0]?.reuse, { status: 'reusable', reasons: [] })
  save('plan.json', coverage({ runs: ['run-b', 'run-a'] }))
  assert.deepEqual((await brief(...again)).cases[0]?.reuse, { status: 'reusable', reasons: [] })
})

const changes: [string, object, string[]][] = [
  ['proof', coverage({ proof: 'response' }), ['proof']],
  ['data mode', coverage({ dataMode: 'read' }), ['dataMode']],
  ['fewer runs', coverage({ runs: ['run-a'] }), ['runs']],
  ['absent proof', coverage({ proof: undefined }), ['proof']],
  ['delivery', coverage({}, { delivery: { ...delivery, version: '2.0' } }), ['delivery']],
]

for (const [name, plan, reasons] of changes)
  test('requires rework after a change of ' + name, async (t) => {
    const { save, brief } = workspace(t)
    save('previous.json', await brief(...withPlan))
    save('plan.json', plan)
    assert.deepEqual((await brief(...again)).cases[0]?.reuse, { status: 'rework', reasons })
  })

test('requires rework when the previous brief lacks the case or the coverage fields', async (t) => {
  const { save, brief } = workspace(t)
  const before = await brief(...withPlan)
  save('previous.json', { ...before, cases: [] })
  assert.deepEqual((await brief(...again)).cases[0]?.reuse, {
    status: 'rework',
    reasons: ['case_absent'],
  })
  save('previous.json', await brief())
  assert.deepEqual((await brief(...again)).cases[0]?.reuse, {
    status: 'rework',
    reasons: ['delivery', 'layer', 'proof', 'dataMode', 'runs'],
  })
  save('previous.json', { ...before, extra: true })
  await assert.rejects(brief(...again), /Unexpected field/)
})

test('rejects incomplete or repeated options', async (t) => {
  const { brief } = workspace(t)
  const usage = /api brief JOURNAL\.json/
  await assert.rejects(brief('--plan'), usage)
  await assert.rejects(brief('--previous', 'previous.json'), usage)
  await assert.rejects(brief(...withPlan, ...withPlan), usage)
  await assert.rejects(brief('--plan', '--previous'), usage)
})
