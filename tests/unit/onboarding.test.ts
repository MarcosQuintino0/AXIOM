import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { ingestKnowledge, readKnowledge } from '../../src/context/knowledge/index.js'
import {
  applyPreview,
  inventory,
  preview,
  readCollection,
} from '../../src/context/knowledge/onboarding.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

const identity = { organization: 'north', product: 'sales', version: '2' }
const grant = { ...identity, asOf: '2026-12-14', blind: false, sources: ['manual', 'lab'] }
const manual = {
  id: 'manual',
  component: 'web',
  revision: 'r3',
  kind: 'rule',
  path: 'inputs/rules.md',
}
const lab = { ...manual, id: 'lab', kind: 'evidence', path: 'inputs/output.txt' }
const product = { ...identity, name: 'Sales', sources: [manual, lab] }
const file = 'catalog.json'
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'onboarding-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'inputs'))
  const save = (path: string, text: string) => writeFileSync(join(root, path), text)
  const register = (...products: unknown[]) => save(file, JSON.stringify({ products }))
  register(product)
  save(manual.path, '\n@claim commission = 5%\nRefunds reverse commission')
  save(lab.path, 'Observed commission 4%')
  const propose = () => preview(root, grant, file)
  const apply = () => {
    const { token } = propose()
    assert.ok(token)
    return applyPreview(root, grant, file, token)
  }
  return { root, save, register, propose, apply }
}

test('a file preview is read only, preserves locations and binds a commit to a revision', (t) => {
  const { root, save, register, propose, apply } = fixture(t)
  const before = readFileSync(join(root, manual.path))
  const first = propose()
  assert.equal(first.items.length, 3)
  assert.equal(first.items[0]?.line, 2)
  assert.deepEqual(first.items[0]?.claim, { key: 'commission', value: '5%' })
  assert.equal(first.items[0]?.origin, 'inputs/rules.md · web@r3')
  const firstToken = first.token
  assert.ok(firstToken)
  assert.equal(existsSync(join(root, '.qa')), false)
  assert.equal(apply().revision, 1)
  assert.equal(apply().revision, 1)
  assert.deepEqual(readFileSync(join(root, manual.path)), before)
  assert.throws(() => applyPreview(root, grant, file, firstToken), /changed/)
  assert.throws(() => ingestKnowledge(root, grant, { items: [] }, 0), /revision changed/)
  register({ ...product, name: 'Updated' })
  assert.equal(inventory(root, grant, file).name, 'Updated')
  assert.equal(apply().revision, 1)
  const { token } = propose()
  assert.ok(token)
  save(manual.path, 'Updated commission')
  assert.throws(() => applyPreview(root, grant, file, token), /changed/)
  assert.equal(readKnowledge(root, grant).revision, 1)
  assert.equal(apply().revision, 2)
  assert.equal(readKnowledge(root, grant).items.length, 2)
})

test('a narrower mission never opens excluded inputs and blind mode stops before catalog access', (t) => {
  const { root, register } = fixture(t)
  register({
    ...product,
    sources: [manual, { ...lab, path: 'inputs/not-there.txt' }, { id: 'past', kind: 'stored' }],
  })
  const plan = preview(root, { ...grant, sources: ['manual', 'past', 'unknown'] }, file)
  assert.deepEqual(plan.scope.sources, ['manual', 'past'])
  assert.deepEqual(plan.excluded, ['unknown'])
  assert.doesNotMatch(JSON.stringify(plan), /not-there/)
  assert.equal(plan.inputs.length, 1)
  assert.equal(preview(root, { ...grant, sources: [] }, file).token, null)
  assert.throws(() => inventory(root, { ...grant, blind: true }, 'missing.json'), /Blind/)
  assert.throws(() => inventory(root, { ...grant, version: '3' }, file), /Unknown product/)
  assert.equal(existsSync(join(root, '.qa')), false)
})

test('partial, invalid or revoked inputs cannot replace the last good collection', (t) => {
  const { root, register, save, propose, apply } = fixture(t)
  apply()
  for (const text of ['', '\u0000', '@claim invalid', 'a'.repeat(262145), 'a\n'.repeat(10001)]) {
    save(manual.path, text)
    assert.equal(propose().token, null)
    assert.throws(() => applyPreview(root, grant, file, 'wrong'), /Incomplete/)
    assert.equal(readKnowledge(root, grant).revision, 1)
  }
  register({ ...product, sources: [manual, { ...lab, path: 'inputs/absent.txt' }] })
  assert.deepEqual(
    propose().issues.map((row) => row.reason),
    ['item-limit', 'missing'],
  )
  register(product)
  ingestKnowledge(root, grant, { items: [], revoked: ['manual'] })
  assert.deepEqual(propose().issues, [{ source: 'manual', reason: 'revoked' }])
  assert.equal(propose().token, null)
})

test('conflicting or out of date rules never become automatic test expectations', (t) => {
  const { root, register, save, apply } = fixture(t)
  save(lab.path, '@claim commission = 4%')
  const other = { ...lab, kind: 'document', validFrom: '2026-12-13', validTo: '2026-12-14' }
  register({ ...product, sources: [manual, other] })
  assert.equal(apply().conflicts.length, 1)
  const view = readKnowledge(root, grant)
  const result = taskContext(view, 'plan', { text: 'commission', limit: 1 })
  assert.equal(result.nextAction, 'resolve-conflict')
  assert.ok(result.omitted.limit > 0)
  assert.equal(result.hits[0]?.source, 'manual')
  const future = readKnowledge(root, { ...grant, asOf: '2026-12-15' })
  assert.equal(
    taskContext(future, 'investigate', { text: 'commission' }).nextAction,
    'review-omissions',
  )
  assert.equal(taskContext(view, 'plan', { text: 'commission', maxChars: 2 }).context, '')
  assert.throws(() => taskContext(view, 'wrong', { text: 'commission' }), /Expected plan/)
})

test('bad catalog identity, duplicate paths and mismatched components fail before collection', (t) => {
  const { root, register, propose } = fixture(t)
  register(product, product)
  assert.throws(propose, /Ambiguous catalog/)
  const bad = [
    { ...manual, kind: 'decision' },
    { ...manual, path: '../rules.md' },
    { ...manual, id: '' },
    { ...manual, extra: true },
    { ...manual, kind: 'stored' },
    { ...manual, validFrom: '2026-12-15', validTo: '2026-01-01' },
  ]
  for (const source of bad) {
    register({ ...product, sources: [source] })
    assert.throws(propose)
  }
  for (const entry of [manual, { ...lab, revision: 'r4' }, { ...lab, path: 'inputs/RULES.md' }]) {
    register({ ...product, sources: [manual, entry] })
    assert.throws(propose, /Duplicate|Ambiguous/)
  }
  assert.equal(existsSync(join(root, '.qa')), false)
})

test('the same question has independent sources across organizations, products and versions', (t) => {
  const { root, register, save } = fixture(t)
  const shared = { ...grant, sources: ['manual'] }
  const selections = [
    shared,
    { ...shared, organization: 'south' },
    { ...shared, product: 'agenda' },
    { ...shared, version: '3' },
  ]
  register(
    ...selections.map(({ organization, product: productId, version }, i) => {
      const path = 'inputs/' + i + '.md'
      save(path, 'Cancel policy ' + i)
      return {
        ...product,
        organization,
        product: productId,
        version,
        sources: [{ ...manual, path }],
      }
    }),
  )
  for (const scope of selections) {
    const { token } = preview(root, scope, file)
    assert.ok(token)
    applyPreview(root, scope, file, token)
  }
  for (const [i, scope] of selections.entries()) {
    const view = readKnowledge(root, scope)
    assert.deepEqual(
      view.items.map((row) => row.text),
      ['Cancel policy ' + i],
    )
    assert.equal(taskContext(view, 'plan', { text: 'cancel' }).nextAction, 'design-scenarios')
  }
})

test('a task distinguishes evidence from references and preserves indirect tests as clues', (t) => {
  const { root } = fixture(t)
  const base = {
    source: 'manual',
    version: '2',
    line: 7,
    origin: 'sample.md',
    text: 'Closing policy',
  }
  const view = ingestKnowledge(root, grant, {
    items: [
      { ...base, id: 'manual', kind: 'document' },
      { ...base, id: 'example', kind: 'code', source: 'lab' },
      { ...base, id: 'next', kind: 'test', derivedFrom: ['manual'], text: 'Another check' },
    ],
  })
  const query = { text: 'Closing' }
  const plan = taskContext(view, 'plan', query)
  assert.equal(plan.hits[0]?.id, 'manual')
  assert.deepEqual(
    plan.citations.map((row) => row.role),
    ['reference', 'observation', 'related'],
  )
  const result = taskContext(view, 'investigate', query)
  assert.equal(result.hits[0]?.id, 'example')
  assert.equal(result.nextAction, 'check-observable-effects')
  const narrow = readKnowledge(root, { ...grant, sources: ['lab'] })
  assert.equal(taskContext(narrow, 'investigate', query).nextAction, 'verify-expectation')
})

test('a changed source declaration requires a new synchronization before task use', (t) => {
  const { root, register, apply } = fixture(t)
  apply()
  const wider = { ...grant, sources: [...grant.sources, 'not-registered'] }
  const initial = readCollection(root, wider, file)
  assert.deepEqual(initial.excluded, ['not-registered'])
  assert.equal(taskContext(initial, 'plan', { text: 'Refunds' }).nextAction, 'review-omissions')
  for (const edits of [
    { component: 'new' },
    { path: 'inputs/next.txt' },
    { kind: 'ticket' },
    { validFrom: '2026-12-01' },
    { validTo: '2026-12-20' },
  ]) {
    register({ ...product, sources: [{ ...manual, ...edits }, lab] })
    assert.throws(() => readCollection(root, grant, file), /Catalog differs/)
  }
  register({ ...product, sources: [{ id: manual.id, kind: 'stored' }, lab] })
  assert.throws(() => readCollection(root, grant, file), /Catalog differs/)
  register({
    ...product,
    sources: [
      { ...manual, revision: 'r4' },
      { ...lab, revision: 'r4' },
    ],
  })
  assert.throws(() => readCollection(root, grant, file), /Catalog differs/)
  apply()
  assert.ok(readCollection(root, grant, file).items.every((row) => row.origin.endsWith('@r4')))
})

test('manually curated records stay intact even outside the requested validity window', (t) => {
  const { root, register, propose } = fixture(t)
  const row = {
    id: 'prior',
    version: '2',
    source: 'manual',
    line: 1,
    kind: 'rule',
    origin: 'approved.md',
    text: 'Old policy',
  } as const
  ingestKnowledge(root, grant, { items: [row] })
  assert.equal(propose().token, null)
  assert.deepEqual(propose().issues, [{ source: 'manual', reason: 'manual-source' }])
  register({ ...product, sources: [{ id: manual.id, kind: 'stored' }, lab] })
  assert.equal(readCollection(root, grant, file).items[0]?.id, 'prior')
  ingestKnowledge(root, grant, { items: [{ ...row, validTo: '2025-12-31' }] })
  register(product)
  const { token } = propose()
  assert.ok(token)
  assert.throws(() => applyPreview(root, grant, file, token), /manual source/)
  assert.equal(readKnowledge(root, grant).revision, 2)
})
