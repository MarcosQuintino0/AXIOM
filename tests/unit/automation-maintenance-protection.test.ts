import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  capture,
  match,
  requirement,
  requirements,
  workspace,
} from '../support/maintenance-fixtures.js'

const guarded = requirement({ protects: 'BUG-7' })
const total = { subject: { stage: 'api' as const, target: 'reserva', field: 'total' } }

function suite(t: TestContext, mixed = false) {
  const work = workspace(t)
  const foreign = capture([{ readings: [match()] }])
  foreign.plan.scope = { ...foreign.plan.scope, product: 'hoteis' }
  foreign.report.scope = foreign.plan.scope
  const evidence = [
    work.saveRun('boa', capture([{ readings: [match()] }])),
    work.saveRun('perdeu', capture([{ readings: [match(total)] }])),
    work.saveRun('outra-entrega', capture([{ readings: [match()] }], { delivery: 'v9' })),
    ...(mixed ? [work.saveRun('outra-suite', foreign)] : []),
  ]
  const plan = async (extra: object = {}) =>
    planImpact(
      await loadMaintenance(work.root, work.request({ evidence, current: 'boa', ...extra })),
    )
  const use = (items: object[]) => work.save('suite/docs/requisitos.json', requirements(items))
  use([guarded])
  return { ...work, plan, use }
}

type Suite = ReturnType<typeof suite>
type Report = Awaited<ReturnType<Suite['plan']>>

const decision = ({ status, history, findings }: Report) => ({
  status,
  runs: history[0]?.entries.map(({ evidence }) => evidence),
  codes: findings.map(({ code }) => code),
})

const LOST = { status: 'blocked', codes: ['protected-regression-lost'] }
const KEPT = { status: 'no-impact', codes: [] }

test('judges the current run last, whether or not history already lists it', async (t) => {
  const { plan } = suite(t)
  const histories = [['boa'], ['boa', 'perdeu'], ['perdeu', 'boa']]
  for (const history of histories) {
    const report = await plan({ history, current: 'perdeu' })
    assert.deepEqual(decision(report), { ...LOST, runs: ['boa', 'perdeu'] })
  }
  const kept = await plan({ history: ['boa', 'perdeu'], current: 'boa' })
  assert.deepEqual(decision(kept), { ...KEPT, runs: ['perdeu', 'boa'] })
})

test('gives no proof and no loss to a current run of another delivery', async (t) => {
  const { plan } = suite(t)
  const under = { delivery: 'v1', testRevision: 'suite-1' }
  const doubted = await plan({ under, history: ['boa'], current: 'outra-entrega' })
  assert.deepEqual(decision(doubted), {
    status: 'review',
    runs: ['boa', 'outra-entrega'],
    codes: ['protected-regression-in-doubt'],
  })
  const alone = await plan({ under, history: [], current: 'outra-entrega' })
  assert.deepEqual(decision(alone).codes, ['protected-regression-never-proven'])
  const earlier = await plan({ under, history: ['outra-entrega'], current: 'boa' })
  assert.deepEqual(decision(earlier), { ...KEPT, runs: ['outra-entrega', 'boa'] })
})

test('keeps a recorded loss when the current run is of another delivery', async (t) => {
  const { plan } = suite(t)
  const under = { delivery: 'v1', testRevision: 'suite-1' }
  const report = await plan({ under, history: ['boa', 'perdeu'], current: 'outra-entrega' })
  assert.deepEqual(decision(report), { ...LOST, runs: ['boa', 'perdeu', 'outra-entrega'] })
})

test('rejects a history that could credit or lose proof from another suite', async (t) => {
  const { plan } = suite(t, true)
  for (const current of ['boa', 'perdeu']) {
    await assert.rejects(plan({ history: ['boa', 'outra-suite'], current }), /share scope/)
  }
})

/** Plan against a baseline and return the requirements reported as removed protections. */
async function removed(work: Suite, before: object[], after: object[], approval?: object) {
  work.use(after)
  const report = await work.plan({
    baseline: { evidence: 'boa', requirements: work.save('qa/base.json', requirements(before)) },
    ...(approval && {
      approvals: work.save('qa/aprovacoes.json', {
        schema: 1,
        approvals: [{ reason: 'x', revision: '3', reviewer: 'Bia', ...approval }],
      }),
    }),
  })
  const found = report.findings.filter(({ code }) => code === 'protected-requirement-removed')
  if (found.length) assert.equal(report.status, 'blocked')
  return found.map((item) => item.requirement)
}

test('accepts a real rename of a protected requirement', async (t) => {
  const renamed = { ...guarded, id: 'NOVO' }
  assert.deepEqual(await removed(suite(t), [guarded], [renamed]), [])
})

test('blocks a protection moved to a requirement of another substance', async (t) => {
  const work = suite(t)
  const moved = [
    { ...guarded, id: 'STATUS', stage: 'api', field: 'http', expected: 200 },
    { ...guarded, expected: 'ativa' },
    { ...guarded, condition: 'reserva pendente' },
    requirement(),
  ]
  for (const after of moved) assert.deepEqual(await removed(work, [guarded], [after]), ['RES-01-A'])
})

test('counts how many requirements carry one protection', async (t) => {
  const work = suite(t)
  const twin = { ...guarded, id: 'RES-01-B' }
  const other = { ...guarded, id: 'RES-01-C', field: 'estoque', expected: 1 }
  assert.deepEqual(await removed(work, [guarded, twin], [twin]), ['RES-01-A'])
  assert.deepEqual(await removed(work, [guarded, other], [guarded]), ['RES-01-C'])
  assert.deepEqual(await removed(work, [guarded, twin], [twin, guarded]), [])
})

test('asks for the decision of the proof comparison when one of two equals is removed', async (t) => {
  const work = suite(t)
  const twin = { ...guarded, id: 'RES-01-B' }
  const decide = (kind: string) =>
    removed(work, [guarded, twin], [twin], { requirement: 'RES-01-A', kind })
  assert.deepEqual(await decide('weakened'), [])
  assert.deepEqual(await decide('removed'), ['RES-01-A'])
})

test('releases a loss only with the matching independent approval', async (t) => {
  const work = suite(t)
  const losses = [
    { after: [], kind: 'removed', wrong: 'changed' },
    { after: [{ ...guarded, expected: 'ativa' }], kind: 'changed', wrong: 'removed' },
    { after: [{ ...guarded, entity: undefined }], kind: 'weakened', wrong: 'removed' },
  ]
  for (const { after, kind, wrong } of losses) {
    const plan = (extra: object) =>
      removed(work, [guarded], after, { requirement: 'RES-01-A', kind, ...extra })
    assert.deepEqual(await plan({}), [])
    const refused = [
      { kind: wrong },
      { requirement: 'RES-01-B' },
      { reviewer: 'Ana' },
      { revision: '2' },
    ]
    for (const extra of refused) assert.deepEqual(await plan(extra), ['RES-01-A'])
  }
})

test('reducing comparisons or making a protection optional requires an independent decision', async (t) => {
  const work = suite(t)
  const twice = { ...guarded, times: 2 }
  const optional = { ...guarded, mandatory: false }
  for (const [before, after] of [
    [twice, guarded],
    [guarded, optional],
  ] as const) {
    assert.deepEqual(await removed(work, [before], [after]), ['RES-01-A'])
    assert.deepEqual(
      await removed(work, [before], [after], { requirement: 'RES-01-A', kind: 'weakened' }),
      [],
    )
    assert.deepEqual(await removed(work, [after], [before]), [])
  }
  const twin = { ...twice, id: 'RES-01-B' }
  assert.deepEqual(
    await removed(work, [guarded, twin], [twice, { ...guarded, id: 'RES-01-B' }]),
    [],
  )
})
