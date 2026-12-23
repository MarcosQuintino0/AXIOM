import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { ingestKnowledge, readKnowledge } from '../../src/context/knowledge/index.js'
import { applyPreview, preview } from '../../src/context/knowledge/onboarding.js'
import {
  loadExchange,
  parseExchange,
} from '../../src/modules/automation/maintenance/exchange/request.js'
import {
  capture,
  catalog as suiteCatalog,
  match,
  rule,
  workspace,
} from '../support/maintenance-fixtures.js'

const DIGEST = 'a'.repeat(64)
const link = { rule: 'RES-01', revision: '3', record: 'kb:one', digest: DIGEST }
const valid = {
  schema: 1,
  maintenance: 'qa/manutencao.json',
  scope: 'scope.json',
  catalog: 'catalog.json',
  delivery: 'v1',
  source: 'auto-reservas',
  responsible: 'qa-team',
  reviewer: 'independent',
}

const identity = { organization: 'lab', product: 'reservas', version: '1' }
const grant = { ...identity, asOf: '2026-12-22', blind: false, sources: ['rules', 'manual'] }
const rulesSource = {
  id: 'rules',
  component: 'web',
  revision: 'r1',
  kind: 'rule',
  path: 'inputs/rules.md',
}
const product = {
  ...identity,
  name: 'Reservations',
  sources: [rulesSource, { id: 'manual', kind: 'stored' }],
}
const manual = {
  id: 'other',
  source: 'manual',
  version: '1',
  line: 1,
  origin: 'approved.md',
  text: 'A synthetic manual statement',
  kind: 'document',
} as const

interface Options {
  claim?: string
  under?: object | null
}

/** A synthetic QA root with a suite, a collected rule and one reviewed link to it. */
function fixture(t: TestContext, options: Options = {}) {
  const { claim, under = { delivery: 'v1', testRevision: 'suite-1' } } = options
  const space = workspace(t)
  const { root, save } = space
  save('scope.json', grant)
  save('catalog.json', { products: [product] })
  save('inputs/rules.md', claim ?? 'Cancelling returns the seats')
  const { token } = preview(root, grant, 'catalog.json')
  assert.ok(token)
  applyPreview(root, grant, 'catalog.json', token)
  const [record] = readKnowledge(root, grant).items
  assert.ok(record)
  space.request(under ? { under } : {})
  const reviewed = { ...link, record: record.id, digest: record.digest }
  const load = (extra: object = {}) =>
    loadExchange(root, save('qa/exchange.json', { ...valid, links: [reviewed], ...extra }))
  const state = async (extra: object = {}) => (await load(extra)).criteria.get('RES-01')
  return { ...space, record, reviewed, load, state }
}

test('a minimal request is accepted with no links', () => {
  assert.deepEqual(parseExchange(valid), {
    maintenance: 'qa/manutencao.json',
    scope: 'scope.json',
    catalog: 'catalog.json',
    delivery: 'v1',
    source: 'auto-reservas',
    responsible: 'qa-team',
    reviewer: 'independent',
    links: [],
  })
  assert.deepEqual(parseExchange({ ...valid, links: [link] }).links, [link])
})

test('every invalid request field is refused with its name', () => {
  const cases: [object, RegExp][] = [
    [{ extra: 1 }, /unknown field: extra/],
    [{ schema: 2 }, /schema must be 1/],
    [{ schema: '1' }, /schema must be 1/],
    [{ maintenance: '../outside.json' }, /maintenance/],
    [{ scope: '/absolute.json' }, /scope/],
    [{ catalog: '.env' }, /catalog/],
    [{ delivery: '' }, /delivery/],
    [{ delivery: 'x'.repeat(501) }, /delivery/],
    [{ source: 'Upper' }, /source/],
    [{ source: '-first' }, /source/],
    [{ source: 'a'.repeat(41) }, /source/],
    [{ source: 7 }, /source/],
    [{ source: 'token-x' }, /source must be a relative path/],
    [{ source: 'con' }, /source must be a relative path/],
    [{ responsible: 'two words' }, /responsible/],
    [{ reviewer: '' }, /reviewer/],
    [{ reviewer: 'QA-TEAM' }, /reviewer must differ/],
    [{ reviewer: 'ｑａ-ｔｅａｍ' }, /reviewer must differ/],
    [{ links: null }, /links must be a list/],
    [{ links: Array.from({ length: 2001 }, () => link) }, /links must be a list/],
    [{ links: [{ ...link, note: 'x' }] }, /links\[0\] has an unknown field/],
    [{ links: [{ rule: 'RES-01' }] }, /requires the field revision/],
    [{ links: [{ ...link, rule: 'x'.repeat(81) }] }, /links\[0\]\.rule/],
    [{ links: [{ ...link, revision: '' }] }, /links\[0\]\.revision/],
    [{ links: [{ ...link, record: 'has space' }] }, /links\[0\]\.record/],
    [{ links: [{ ...link, digest: 'A'.repeat(64) }] }, /links\[0\]\.digest/],
    [{ links: [{ ...link, digest: 'a'.repeat(63) }] }, /links\[0\]\.digest/],
    [{ links: [{ ...link, digest: null }] }, /links\[0\]\.digest/],
    [{ links: [link, { ...link, record: 'kb:two' }] }, /repeats a rule/],
  ]
  for (const [extra, message] of cases)
    assert.throws(() => parseExchange({ ...valid, ...extra }), message, JSON.stringify(extra))
  const shared = [link, { ...link, rule: 'RES-02' }]
  assert.deepEqual(parseExchange({ ...valid, links: shared }).links, shared)
  assert.throws(() => parseExchange(null), /must be an object/)
  assert.throws(() => parseExchange({ schema: 1 }), /requires the field maintenance/)
})

test('a blind or incomplete grant is refused before any other file is read', async (t) => {
  const { root, save } = workspace(t)
  const path = save('qa/exchange.json', { ...valid, catalog: 'absent.json' })
  save('scope.json', { ...grant, blind: true })
  await assert.rejects(loadExchange(root, path), /Blind/)
  save('scope.json', { ...identity, asOf: grant.asOf, sources: [] })
  await assert.rejects(loadExchange(root, path), /Blind or unspecified/)
  assert.equal(existsSync(join(root, '.qa')), false)
})

test('loading relates the suite to the collection without creating a store', async (t) => {
  const { root, save, request } = workspace(t)
  save('scope.json', grant)
  save('catalog.json', { products: [product] })
  request({ under: { delivery: 'v1', testRevision: 'suite-1' } })
  const context = await loadExchange(root, save('qa/exchange.json', valid))
  assert.equal(context.view.revision, 0)
  assert.equal(context.run.freshness, 'current')
  assert.deepEqual(context.revoked, [])
  assert.deepEqual(context.view.excluded, [])
  assert.equal(context.criteria.get('RES-01')?.state, 'unlinked')
  assert.equal(existsSync(join(root, '.qa')), false)
})

test('a reviewed link to an unchanged rule is linked and cites no text', async (t) => {
  const { record, state } = fixture(t)
  const view = await state()
  const { id, digest, source, origin, line } = record
  assert.deepEqual(view, {
    rule: 'RES-01',
    revision: '3',
    state: 'linked',
    record: { id, digest, source, origin, line },
  })
})

test('missing links and missing records never support a criterion', async (t) => {
  const { reviewed, state } = fixture(t)
  const unlinked = await state({ links: [] })
  assert.deepEqual([unlinked?.state, unlinked?.record], ['unlinked', null])
  const absent = await state({ links: [{ ...reviewed, record: 'kb:absent' }] })
  assert.deepEqual([absent?.state, absent?.record], ['unavailable', null])
})

test('a revised rule or record withholds the link', async (t) => {
  const { reviewed, state } = fixture(t)
  assert.equal((await state({ links: [{ ...reviewed, revision: '2' }] }))?.state, 'changed')
  assert.equal((await state({ links: [{ ...reviewed, digest: DIGEST }] }))?.state, 'changed')
})

test('a stale record is unavailable but still located', async (t) => {
  const { root, record, state } = fixture(t)
  ingestKnowledge(root, grant, { items: [], unavailable: ['rules'] })
  const view = await state()
  assert.equal(view?.state, 'unavailable')
  assert.equal(view?.record?.id, record.id)
})

test('a record with a contradicting claim is in conflict', async (t) => {
  const { root, state } = fixture(t, { claim: '@claim seats = returned' })
  ingestKnowledge(root, grant, {
    items: [{ ...manual, claim: { key: 'seats', value: 'kept' } }],
  })
  assert.equal((await state())?.state, 'conflict')
})

test('a record that is not a rule cannot be the criterion', async (t) => {
  const { root, reviewed, state } = fixture(t)
  ingestKnowledge(root, grant, { items: [manual] })
  const [other] = readKnowledge(root, grant).items.filter(({ id }) => id === 'other')
  assert.ok(other)
  const links = [{ ...reviewed, record: other.id, digest: other.digest }]
  assert.equal((await state({ links }))?.state, 'not-a-rule')
})

test('a revoked source is reported even after it left the catalog', async (t) => {
  const { root, save, load } = fixture(t)
  ingestKnowledge(root, grant, { items: [], revoked: ['rules'] })
  save('catalog.json', { products: [{ ...product, sources: [{ id: 'manual', kind: 'stored' }] }] })
  const context = await load()
  assert.deepEqual(context.revoked, ['rules'])
  assert.deepEqual(context.view.excluded, ['rules'])
  assert.deepEqual(context.criteria.get('RES-01'), {
    rule: 'RES-01',
    revision: '3',
    state: 'unavailable',
    record: null,
  })
})

test('criteria cover every suite rule in code order', async (t) => {
  const { save, load } = fixture(t)
  const extra = rule({ code: 'AAA-01', name: 'another', cases: [] })
  save('suite/docs/regras.json', suiteCatalog([rule(), extra]))
  const { criteria } = await load()
  assert.deepEqual([...criteria.keys()], ['AAA-01', 'RES-01'])
  assert.equal(criteria.get('AAA-01')?.state, 'unlinked')
})

test('the maintenance side needs current evidence declared by under', async (t) => {
  const missing = fixture(t)
  missing.request({ current: undefined })
  await assert.rejects(missing.load(), /must declare the current evidence/)
  await assert.rejects(fixture(t, { under: null }).load(), /`under`/)
  const older = fixture(t, { under: { delivery: 'v1', testRevision: 'suite-2' } })
  await assert.rejects(older.load(), /`under`/)
})

test('evidence of another organization or product is refused', async (t) => {
  for (const change of [{ organization: 'other' }, { product: 'other' }]) {
    const { save, load } = fixture(t)
    save('scope.json', { ...grant, ...change })
    save('catalog.json', { products: [{ ...product, ...change }] })
    // The store is kept per product, so the other identity starts with an empty collection.
    await assert.rejects(load(), /another organization or product/)
  }
})

test('the delivery, the reviewer and the linked rules must agree with the suite', async (t) => {
  const { reviewed, load } = fixture(t)
  await assert.rejects(load({ delivery: 'v2' }), /another delivery/)
  for (const reviewer of ['ana', 'ANA', 'Ａｎａ'])
    await assert.rejects(load({ reviewer }), /author of the requirements/)
  await assert.rejects(
    load({ links: [{ ...reviewed, rule: 'RES-99' }] }),
    /links\[0\]\.rule is not in the suite catalog/,
  )
})

test('evidence saved for another delivery does not count as current', async (t) => {
  const { saveRun, request, load } = fixture(t)
  const run = capture([{ readings: [match()] }], { delivery: 'v0' })
  request({
    under: { delivery: 'v1', testRevision: 'suite-1' },
    evidence: [saveRun('old', run)],
    current: 'old',
  })
  await assert.rejects(load(), /`under`/)
})
