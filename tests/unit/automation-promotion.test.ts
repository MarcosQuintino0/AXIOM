import assert from 'node:assert/strict'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import { linkCommand } from '../../src/modules/automation/link.js'
import {
  bad,
  type Case,
  codes,
  contrastCase,
  declare,
  good,
  type Kind,
  promote,
  publish,
  receipts,
  token,
  withCleanup,
  withPlan,
  workspace,
} from '../support/promotion-fixtures.js'

async function single(t: TestContext, kind: Kind, mode: 'read' | 'write', proof?: string) {
  const space = workspace(t)
  const item = declare(await contrastCase(space, 1, kind), mode, proof ?? kind)
  return { ...space, item, documents: publish(space, [item]) }
}

test('a read journey with a fresh response contrast is ready without human acceptance', async (t) => {
  const { root } = await single(t, 'response', 'read')
  const opinion = await promote(root)
  assert.partialDeepStrictEqual(opinion, {
    schemaVersion: 1,
    mode: 'observation',
    decision: 'ready',
    humanAcceptance: 'not-recorded',
    planHash: digest(readFileSync(join(root, 'plan.json'), 'utf8')),
    product: { status: 'passed', results: [{ id: 'C1', status: 'passed' }] },
    coveragePlan: { matched: true },
    cleanup: null,
    criteria: [
      {
        id: 'C1',
        layer: 'backend',
        binding: 'B1',
        status: 'ready',
        proof: { planned: 'response', observed: 'response' },
        reasons: [],
      },
    ],
    reasons: [],
  })
  assert.deepEqual(await promote(root), opinion)
})

test('a persisted write with readback and a matching receipt is ready', async (t) => {
  const space = await single(t, 'persistence', 'write')
  receipts(space, [space.item])
  assert.partialDeepStrictEqual(await promote(space.root, withCleanup), {
    decision: 'ready',
    cleanup: { matched: true, checked: 1 },
    criteria: [{ proof: { planned: 'persistence', observed: 'persistence' } }],
  })
})

test('a missing plan holds the suite and omits the plan hash', async (t) => {
  const { root } = await single(t, 'response', 'read')
  for (const options of [[], ['--plan', 'absent.json']]) {
    const opinion = await promote(root, options)
    assert.equal(opinion.decision, 'hold')
    assert.equal(opinion.coveragePlan, null)
    assert.equal('planHash' in opinion, false)
    assert.deepEqual(codes(opinion), ['plan-missing'])
  }
})

test('criteria that the scope omitted, or that differ from the plan, are listed by ID', async (t) => {
  const { root, save, documents, item } = await single(t, 'response', 'read')
  const omitted = { ...item.planned, id: 'C2' }
  save('plan', { ...documents.plan, planned: [item.planned, omitted] })
  const opinion = await promote(root)
  assert.partialDeepStrictEqual(opinion, {
    decision: 'hold',
    product: { status: 'incomplete' },
    reasons: [{ code: 'plan-mismatch', ids: ['C2'], owner: 'planner', detail: 'missing' }],
    criteria: [
      { id: 'C1', status: 'ready' },
      { id: 'C2', status: 'hold' },
    ],
  })
  save('plan', { ...documents.plan, planned: [omitted] })
  assert.deepEqual(
    (await promote(root)).reasons.map(({ detail, ids }) => [detail, ids]),
    [
      ['missing', ['C2']],
      ['unexpected', ['C1']],
    ],
  )
  save('plan', { ...documents.plan, delivery: bad })
  assert.partialDeepStrictEqual(await promote(root), {
    coveragePlan: null,
    reasons: [{ code: 'plan-mismatch', detail: 'delivery' }],
  })
})

test('a write made only during preparation still needs its receipt', async (t) => {
  const space = await single(t, 'response', 'write')
  assert.partialDeepStrictEqual(await promote(space.root), {
    decision: 'hold',
    reasons: [{ code: 'cleanup-missing', ids: ['C1'], owner: 'executor' }],
  })
  receipts(space, [space.item])
  assert.equal((await promote(space.root, withCleanup)).decision, 'ready')
})

test('a receipt for a journey declared as read exposes the undeclared write', async (t) => {
  const space = await single(t, 'response', 'read')
  receipts(space, [space.item])
  assert.partialDeepStrictEqual(await promote(space.root, withCleanup), {
    decision: 'hold',
    reasons: [{ code: 'write-declared-as-read', ids: ['C1'], owner: 'author' }],
  })
  const index = receipts(space, [space.item])
  const [link] = index.links
  space.save('cleanup', { ...index, links: [{ ...link, criterion: 'C9' }] })
  assert.deepEqual(codes(await promote(space.root, withCleanup)), ['write-declared-as-read'])
  space.save('cleanup', { ...index, links: [{ ...link, criterion: 'C9', binding: 'B9' }] })
  assert.deepEqual(codes(await promote(space.root, withCleanup)), ['cleanup-refused'])
})

test('a missing contrast is not reported as a defect in valid receipts', async (t) => {
  const space = await pair(t, 'response')
  const { root, save, cases } = space
  const writing = cases.map((item) => declare(item, 'write', 'response'))
  const documents = publish(space, writing)
  receipts(space, writing)
  assert.equal((await promote(root, withCleanup)).decision, 'ready')
  const linked = await linkCommand(root, ['catalog.json', 'review.json'])
  const authored = linked.observations.filter(({ binding }) => binding === 'B2')
  save('catalog', { ...documents.catalog, observations: authored })
  save('review', { ...documents.review, links: [cases[0].link] })
  assert.partialDeepStrictEqual(await promote(root, withCleanup), {
    decision: 'review',
    cleanup: null,
    reasons: [
      { code: 'missing-reviewed-contrast', ids: ['C2'] },
      { code: 'cleanup-unverified', ids: ['C1', 'C2'], owner: 'reviewer' },
    ],
  })
})

test('a refused link outside the scope names its binding', async (t) => {
  const { root, save, documents, item } = await single(t, 'response', 'read')
  const stray = { ...item.link, binding: 'B9', plan: 'absent.json' }
  save('review', { ...documents.review, links: [item.link, stray] })
  assert.partialDeepStrictEqual(await promote(root), {
    decision: 'hold',
    reasons: [{ code: 'contrast-refused', ids: [], detail: 'B9: Missing evidence file' }],
  })
})

test('absent, altered and pending receipts are refused without throwing', async (t) => {
  const space = await single(t, 'persistence', 'write')
  const { root, save, item } = space
  const refused = async (detail: RegExp) => {
    const opinion = await promote(root, withCleanup)
    assert.equal(opinion.decision, 'hold')
    assert.equal(opinion.cleanup, null)
    assert.deepEqual(codes(opinion), ['cleanup-refused'])
    assert.match(opinion.reasons[0]?.detail ?? '', detail)
  }
  assert.deepEqual(codes(await promote(root, withCleanup)), ['cleanup-missing'])
  const index = receipts(space, [item])
  rmSync(join(root, 'receipt-0.json'))
  await refused(/Unreadable cleanup receipt/u)
  receipts(space, [item])
  save('cleanup', { ...index, links: [{ ...index.links[0], sha256: digest('other') }] })
  await refused(/hash mismatch/u)
  receipts(space, [item], 'pending')
  await refused(/Unresolved cleanup/u)
  save('cleanup', { ...index, extra: true })
  await assert.rejects(promote(root, withCleanup), /Unexpected field/u)
})

test('a planned persistence observed only as a response is insufficient', async (t) => {
  const { root } = await single(t, 'response', 'read', 'persistence')
  assert.partialDeepStrictEqual(await promote(root), {
    decision: 'hold',
    criteria: [{ proof: { planned: 'persistence', observed: 'response' } }],
    reasons: [{ code: 'proof-insufficient', owner: 'author' }],
  })
})

test('a stored state observed where a response was planned is a mismatch', async (t) => {
  const space = await single(t, 'persistence', 'write', 'response')
  receipts(space, [space.item])
  assert.deepEqual(codes(await promote(space.root, withCleanup)), ['proof-mismatch'])
})

test('an absent or different control holds the suite', async (t) => {
  const { root, save, documents } = await single(t, 'response', 'read')
  save('scope', { ...documents.scope, controlToken: undefined })
  assert.deepEqual(codes(await promote(root)), ['control-not-pinned'])
  save('scope', { ...documents.scope, controlToken: token(bad) })
  const changed = await promote(root)
  assert.deepEqual(codes(changed), ['contrast-refused', 'delivery-not-passed'])
  assert.match(changed.reasons[0]?.detail ?? '', /controlToken/u)
})

test('unclassified data and a readback declared as read are held', async (t) => {
  const { root, save, documents, item } = await single(t, 'persistence', 'read')
  assert.deepEqual(codes(await promote(root)), ['write-declared-as-read'])
  const { dataMode: _scope, ...required } = item.required
  const { dataMode: _plan, ...planned } = item.planned
  save('scope', { ...documents.scope, required: [required] })
  save('plan', { ...documents.plan, planned: [planned] })
  assert.deepEqual(codes(await promote(root)), ['data-unclassified', 'cleanup-missing'])
})

test('a legacy plan without proof kinds asks for review', async (t) => {
  const { root, save, documents, item } = await single(t, 'response', 'read')
  const { proof: _proof, ...planned } = item.planned as typeof item.planned & { proof: string }
  save('plan', { ...documents.plan, planned: [planned] })
  assert.partialDeepStrictEqual(await promote(root), {
    decision: 'review',
    coveragePlan: { matched: true },
    reasons: [{ code: 'proof-kind-missing', owner: 'planner' }],
    criteria: [{ status: 'review', proof: { planned: null, observed: 'response' } }],
  })
})

test('proof kinds without supported evidence go to review even when everything passes', async (t) => {
  const { root, save, documents, item } = await single(t, 'response', 'read')
  for (const proof of ['sequence', 'repetition', 'concurrency', 'manual']) {
    save('plan', { ...documents.plan, planned: [{ ...item.planned, proof }] })
    const opinion = await promote(root)
    assert.equal(opinion.decision, 'review')
    assert.equal(opinion.product.status, 'passed')
    assert.deepEqual(codes(opinion), [proof === 'manual' ? 'manual-review' : 'unsupported-proof'])
  }
  for (const proof of ['screen', 'guess']) {
    save('plan', { ...documents.plan, planned: [{ ...item.planned, proof }] })
    await assert.rejects(promote(root), /frontend layer|Expected one of/u)
  }
})

async function pair(t: TestContext, second: Kind) {
  const space = workspace(t)
  const cases: [Case, Case] = [
    declare(await contrastCase(space, 1, 'response'), 'read', 'response'),
    declare(await contrastCase(space, 2, second), 'read', second),
  ]
  return { ...space, cases, documents: publish(space, cases) }
}

test('direct authoring without a fresh contrast is sent to the reviewer', async (t) => {
  const { root, save, documents, cases } = await pair(t, 'response')
  const linked = await linkCommand(root, ['catalog.json', 'review.json'])
  const authored = linked.observations.filter(({ binding }) => binding === 'B2')
  save('catalog', { ...documents.catalog, observations: authored })
  save('review', { ...documents.review, links: [cases[0].link] })
  assert.partialDeepStrictEqual(await promote(root), {
    decision: 'review',
    product: { status: 'passed' },
    reasons: [{ code: 'missing-reviewed-contrast', ids: ['C2'], owner: 'reviewer' }],
    criteria: [
      { id: 'C1', status: 'ready' },
      { id: 'C2', status: 'review', proof: { observed: null } },
    ],
  })
})

test('a normalized catalog cannot replace the reviewed contrast', async (t) => {
  const { root, save, documents } = await single(t, 'response', 'read')
  save('catalog', await linkCommand(root, ['catalog.json', 'review.json']))
  const { review: _review, controlToken: _token, ...scope } = documents.scope
  save('scope', scope)
  assert.partialDeepStrictEqual(await promote(root), {
    decision: 'hold',
    product: { status: 'passed' },
    reasons: [
      { code: 'control-not-pinned' },
      { code: 'normalized-evidence', ids: ['C1'] },
      { code: 'missing-reviewed-contrast' },
    ],
  })
  save('scope', { ...documents.scope, review: 'absent.json' })
  assert.ok(codes(await promote(root)).includes('review-missing'))
})

test('frontend and backend share a scope, and only web writes need manual cleanup review', async (t) => {
  const space = await pair(t, 'screen')
  const { root, cases } = space
  assert.partialDeepStrictEqual(await promote(root), {
    decision: 'ready',
    criteria: [{ layer: 'backend' }, { layer: 'frontend', proof: { observed: 'screen' } }],
  })
  const writing = [declare(cases[0], 'write', 'response'), declare(cases[1], 'write', 'screen')]
  publish(space, writing)
  receipts(space, writing.slice(0, 1))
  assert.partialDeepStrictEqual(await promote(root, withCleanup), {
    decision: 'hold',
    cleanup: { matched: true, checked: 1 },
    reasons: [
      { code: 'gate-split-required', ids: ['C1', 'C2'], owner: 'planner' },
      { code: 'web-cleanup-review', ids: ['C2'], owner: 'qa-owner' },
    ],
  })
  publish(space, [cases[0], declare(cases[1], 'write', 'screen')])
  assert.partialDeepStrictEqual(await promote(root), {
    decision: 'review',
    reasons: [{ code: 'web-cleanup-review', ids: ['C2'] }],
  })
})

test('a screen read with an API write is held because no single gate accepts it', async (t) => {
  const space = await pair(t, 'screen')
  const { root, cases } = space
  const mixed = [declare(cases[0], 'write', 'response'), cases[1]]
  publish(space, mixed)
  receipts(space, mixed.slice(0, 1))
  assert.partialDeepStrictEqual(await promote(root, withCleanup), {
    decision: 'hold',
    cleanup: { matched: true, checked: 1 },
    reasons: [{ code: 'gate-split-required', ids: ['C1', 'C2'], owner: 'planner' }],
  })
  assert.deepEqual(codes(await promote(root)), ['gate-split-required', 'cleanup-missing'])
  const files = ['catalog.json', 'scope.json', ...withCleanup]
  await assert.rejects(
    automationCommand(root, ['gate', 'catalog.json', 'scope.json', ...withPlan]),
    /planned write requires automation api gate/u,
  )
  await assert.rejects(
    automationCommand(root, ['api', 'gate', ...files]),
    /requires a backend scope/u,
  )
})

test('a mistyped cleanup path holds a read journey that its receipt shows writing', async (t) => {
  const space = await single(t, 'response', 'read')
  receipts(space, [space.item])
  assert.deepEqual(codes(await promote(space.root, withCleanup)), ['write-declared-as-read'])
  const mistyped = [...withPlan, '--cleanup', 'cleanpu.json']
  assert.partialDeepStrictEqual(await promote(space.root, mistyped), {
    decision: 'hold',
    cleanup: null,
    reasons: [{ code: 'cleanup-missing', ids: ['C1'], owner: 'executor' }],
  })
})

test('an absent cleanup file marks every criterion of the scope', async (t) => {
  const mixed = await pair(t, 'screen')
  const screen = await single(t, 'screen', 'read')
  for (const [root, ids] of [
    [mixed.root, ['C1', 'C2']],
    [screen.root, ['C1']],
  ] as const) {
    assert.equal((await promote(root)).decision, 'ready')
    assert.partialDeepStrictEqual(await promote(root, withCleanup), {
      decision: 'hold',
      cleanup: null,
      reasons: [{ code: 'cleanup-missing', ids }],
    })
  }
})

test('a defective delivery fails the product and holds the suite', async (t) => {
  const { root, save, documents, item } = await single(t, 'response', 'read')
  save('catalog', { ...documents.catalog, delivery: bad })
  save('review', {
    ...documents.review,
    delivery: bad,
    links: [{ ...item.link, side: 'contrast', counterpart: good }],
  })
  save('scope', { ...documents.scope, delivery: bad })
  save('plan', { ...documents.plan, delivery: bad })
  assert.partialDeepStrictEqual(await promote(root), {
    decision: 'hold',
    product: { status: 'failed', results: [{ id: 'C1', status: 'failed' }] },
    reasons: [{ code: 'product-failed', ids: ['C1'] }],
  })
})

test('a weakened contrast is refused without hiding the other criteria', async (t) => {
  const { root, save } = await pair(t, 'response')
  const trace = JSON.parse(readFileSync(join(root, 'bad-2.json'), 'utf8')) as object
  save('bad-2', { ...trace, terminal: { kind: 'passed' } })
  const opinion = await promote(root)
  assert.partialDeepStrictEqual(opinion, {
    decision: 'hold',
    reasons: [
      { code: 'contrast-refused', ids: ['C2'] },
      { code: 'delivery-not-passed', ids: ['C2'] },
    ],
    criteria: [
      { id: 'C1', status: 'ready', proof: { observed: 'response' } },
      { id: 'C2', status: 'hold', proof: { observed: null } },
    ],
  })
  rmSync(join(root, 'bad-2.json'))
  assert.equal((await promote(root)).reasons[0]?.detail, 'Missing evidence file')
})

test('a review of an older test revision is refused', async (t) => {
  const { root, save, documents, item } = await single(t, 'response', 'read')
  save('catalog', { ...documents.catalog, bindings: [{ ...item.binding, testRevision: 't2' }] })
  save('scope', { ...documents.scope, required: [{ ...item.required, testRevision: 't2' }] })
  const opinion = await promote(root)
  assert.equal(opinion.decision, 'hold')
  assert.match(opinion.reasons[0]?.detail ?? '', /testRevision/u)
})

test('an omitted high-risk criterion and a changed inventory hold the suite', async (t) => {
  const { root, save, documents, item } = await single(t, 'response', 'read')
  const risky = { ...item.criterion, id: 'C9', risk: 'high' }
  save('catalog', { ...documents.catalog, criteria: [item.criterion, risky] })
  assert.partialDeepStrictEqual(await promote(root), {
    product: { status: 'incomplete' },
    reasons: [{ code: 'high-risk-omitted', ids: ['C9'] }],
  })
  const source = { id: 'contract', kind: 'openapi', path: 'absent.json' }
  save('inventory', { schema: 1, delivery: good, sources: [source] })
  const inventory = { file: 'inventory.json', baseline: [] }
  save('catalog', { ...documents.catalog, inventory })
  const opinion = await promote(root)
  assert.equal(opinion.decision, 'hold')
  assert.equal(opinion.inventory.unavailable, 1)
  assert.ok(codes(opinion).includes('inventory-incomplete'))
})

test('malformed inputs keep throwing', async (t) => {
  const { root, save, documents } = await single(t, 'response', 'read')
  await assert.rejects(promote(root, ['--plan']), /Expected automation promotion/u)
  await assert.rejects(promote(root, ['--other', 'x.json']), /Expected automation promotion/u)
  save('review', { ...documents.review, extra: true })
  await assert.rejects(promote(root), /Unexpected field/u)
  save('scope', { ...documents.scope, delivery: {} })
  await assert.rejects(promote(root), /organization/u)
})

test('gate and api gate answer the same with or without planned proof kinds', async (t) => {
  const space = await single(t, 'response', 'read')
  const { root, save, documents, item } = space
  const { proof: _proof, ...legacy } = item.planned as typeof item.planned & { proof: string }
  const gate = () => automationCommand(root, ['gate', 'catalog.json', 'scope.json', ...withPlan])
  const annotated = await gate()
  save('plan', { ...documents.plan, planned: [legacy] })
  assert.deepEqual(await gate(), annotated)
  assert.partialDeepStrictEqual(annotated, { passed: true, coveragePlan: { matched: true } })

  const writing = declare(item, 'write', 'response')
  publish(space, [writing])
  receipts(space, [writing])
  const apiGate = () =>
    automationCommand(root, ['api', 'gate', 'catalog.json', 'scope.json', ...withCleanup])
  const gated = await apiGate()
  save('plan', { ...documents.plan, planned: [{ ...legacy, dataMode: 'write' }] })
  assert.deepEqual(await apiGate(), gated)
  assert.partialDeepStrictEqual(gated, { passed: true, cleanup: { matched: true } })
})

const outside = (detail: string, ids: string[] = []) => ({
  code: 'contrast-outside-scope',
  ids,
  owner: 'planner',
  action:
    'Add the contrast to the plan and scope, or split catalog, plan, scope and review together.',
  detail,
})
const unlisted = (binding: string) => binding + ': accepted contrast outside the gate scope'

async function firstOnly(t: TestContext, second: Kind) {
  const space = await pair(t, second)
  const { save, documents, cases } = space
  save('scope', { ...documents.scope, required: [cases[0].required] })
  save('plan', { ...documents.plan, planned: [cases[0].planned] })
  return space
}

test('an accepted contrast outside the scope holds the suite for every observed kind', async (t) => {
  for (const kind of ['persistence', 'response', 'screen'] as const) {
    const { root } = await firstOnly(t, kind)
    const opinion = await promote(root)
    assert.equal(opinion.decision, 'hold', kind)
    assert.deepEqual(opinion.reasons, [outside(unlisted('B2'))], kind)
    assert.partialDeepStrictEqual(opinion.criteria, [{ id: 'C1', status: 'ready' }])
  }
})

test('an accepted readback outside the scope holds the criterion it belongs to', async (t) => {
  const space = workspace(t)
  const reply = declare(await contrastCase(space, 1, 'response'), 'read', 'response')
  const readback = await contrastCase(space, 2, 'persistence', { criterion: 1 })
  const documents = publish(space, [reply, readback])
  space.save('catalog', { ...documents.catalog, criteria: [reply.criterion] })
  space.save('scope', { ...documents.scope, required: [reply.required] })
  space.save('plan', { ...documents.plan, planned: [reply.planned] })
  assert.partialDeepStrictEqual(await promote(space.root), {
    decision: 'hold',
    reasons: [outside(unlisted('B2'), ['C1'])],
    criteria: [{ id: 'C1', binding: 'B1', status: 'hold', reasons: ['contrast-outside-scope'] }],
  })
})

test('an extra accepted attempt of a scoped binding is identified', async (t) => {
  const space = workspace(t)
  const contrast = await contrastCase(space, 1, 'response', { repeats: 2 })
  const item = declare(contrast, 'read', 'response')
  const documents = publish(space, [item])
  assert.partialDeepStrictEqual(await promote(space.root), {
    decision: 'hold',
    reasons: [
      outside('B1: accepted attempt outside the gate scope (testRevision t1, run ["R1",1,0])', [
        'C1',
      ]),
      { code: 'delivery-not-passed', ids: ['C1'], detail: 'run-mismatch' },
    ],
    criteria: [{ id: 'C1', status: 'hold' }],
  })
  const runs = ['["R1",0,0]', '["R1",1,0]']
  space.save('scope', { ...documents.scope, required: [{ ...item.required, runs }] })
  space.save('plan', { ...documents.plan, planned: [{ ...item.planned, runs }] })
  assert.partialDeepStrictEqual(await promote(space.root), { decision: 'ready', reasons: [] })
})

test('each binding outside the scope is reported once and in a stable order', async (t) => {
  const space = workspace(t)
  const first = declare(await contrastCase(space, 1, 'response'), 'read', 'response')
  const second = await contrastCase(space, 2, 'response', { repeats: 2 })
  const third = await contrastCase(space, 3, 'response')
  const documents = publish(space, [third, second, first])
  space.save('scope', { ...documents.scope, required: [first.required] })
  space.save('plan', { ...documents.plan, planned: [first.planned] })
  assert.deepEqual((await promote(space.root)).reasons, [
    outside(unlisted('B2')),
    outside(unlisted('B3')),
  ])
})

test('contrasts that are all inside the scope stay ready', async (t) => {
  for (const kind of ['response', 'screen'] as const) {
    const { root } = await pair(t, kind)
    assert.partialDeepStrictEqual(await promote(root), { decision: 'ready', reasons: [] })
  }
})
