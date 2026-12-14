import assert from 'node:assert/strict'
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import {
  ingestKnowledge,
  knowledgeHistory,
  type KnowledgeItem,
  type KnowledgeScope,
  parseScope,
  readKnowledge,
  readKnowledgeExport,
} from '../../src/context/knowledge/index.js'
import { present } from '../support/fixtures.js'

const scope: KnowledgeScope = {
  organization: 'north',
  product: 'orders',
  version: 'A',
  asOf: '2026-01-05',
  blind: false,
  sources: ['manual', 'code', 'test', 'tickets'],
}
const base: KnowledgeItem = {
  id: 'fee',
  source: 'manual',
  kind: 'document',
  text: 'Manual fee is 5%',
  origin: 'manual.md',
  line: 3,
  version: 'A',
  claim: { key: 'fee', value: '5%' },
}
const code: KnowledgeItem = {
  ...base,
  id: 'implemented',
  source: 'code',
  kind: 'code',
  origin: 'calculate.ts',
  text: 'Observed implementation applies 4%',
  claim: { key: 'fee', value: '4%' },
}
const testCase: KnowledgeItem = {
  id: 'scenario',
  source: 'test',
  kind: 'test',
  origin: 'example.ts',
  line: 1,
  version: 'A',
  text: 'Derived test for fee',
  derivedFrom: [base.id],
}
const ticket: KnowledgeItem = {
  ...testCase,
  id: 'issue',
  source: 'tickets',
  kind: 'ticket',
  text: 'Ticket from synthetic test',
  derivedFrom: [testCase.id],
}
const items = [ticket, testCase, base, code]
const ids = (entries: { id: string }[]) => entries.map((item) => item.id).sort()
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa knowledge '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const directory = join(root, '.qa', 'knowledge')
  const file = () =>
    join(directory, present(readdirSync(directory).find((entry) => entry.endsWith('.sqlite'))))
  return { root, file }
}

test('the scope is explicit and blind mode rejects every entry point before accessing storage', (t) => {
  const { root } = fixture(t)
  for (const invalid of [
    { blind: true },
    { blind: undefined },
    { sources: undefined },
    { sources: Array<string>(1) },
    { sources: ['manual', 'manual'] },
    { sources: ['../other'] },
    { version: ' ' },
    { organization: '' },
    { product: null },
    { asOf: '2026-02-29' },
    { unknown: true },
  ]) {
    assert.throws(() => parseScope({ ...scope, ...invalid }))
  }
  const blind = { ...scope, blind: true }
  assert.throws(() => readKnowledge(root, blind), /Blind/)
  assert.throws(() => knowledgeHistory(root, blind), /Blind/)
  assert.throws(() => ingestKnowledge(root, blind, { items }), /Blind/)
  assert.throws(() => readKnowledgeExport(root, blind, 'missing.json'), /Blind/)
  assert.equal(readKnowledge(root, scope).revision, 0)
  assert.deepEqual(knowledgeHistory(root, scope), [])
  assert.equal(existsSync(join(root, '.qa')), false)
})

test('product, organization, version and explicit source lists isolate the entire derived graph', (t) => {
  const { root } = fixture(t)
  const full = ingestKnowledge(root, scope, { items })
  assert.equal(full.revision, 1)
  assert.deepEqual(full.conflicts, [{ key: 'fee', ids: ['fee', 'implemented'] }])
  assert.deepEqual(full.gaps, [])
  for (const different of [
    { organization: 'south' },
    { product: 'other' },
    { version: 'B' },
    { sources: [] },
  ]) {
    const view = readKnowledge(root, { ...scope, ...different })
    assert.deepEqual(view.items, [])
    assert.deepEqual(view.conflicts, [])
  }
  const restricted = { ...scope, sources: ['tickets', 'code', 'test'] }
  const partial = readKnowledge(root, restricted)
  assert.deepEqual(ids(partial.items), ['implemented'])
  assert.deepEqual(partial.conflicts, [])
  assert.doesNotMatch(
    JSON.stringify(knowledgeHistory(root, restricted)),
    /manual|Derived test|Ticket from synthetic/,
  )
  assert.throws(
    () => ingestKnowledge(root, restricted, { items: [testCase] }),
    /dependency outside/,
  )
  assert.throws(() => ingestKnowledge(root, restricted, { items: [base] }), /authorization/)
  assert.throws(
    () => ingestKnowledge(root, restricted, { items: [], revoked: ['manual'] }),
    /authorization/,
  )
  assert.deepEqual(readKnowledge(root, scope), full)
})

test('source refreshes reuse content, preserve other sources and invalidate dependent evidence transitively', (t) => {
  const { root, file } = fixture(t)
  const initial = ingestKnowledge(root, scope, { items: [...items, base] })
  assert.equal(initial.items.length, 4)
  const nextDay = { ...scope, asOf: '2026-01-06' }
  const unchanged = ingestKnowledge(root, nextDay, { items: [base] })
  assert.equal(unchanged.revision, 1)
  const updated = ingestKnowledge(root, nextDay, {
    items: [{ ...base, text: 'Manual fee is 4%', claim: { key: 'fee', value: '4%' } }],
  })
  assert.equal(updated.revision, 2)
  assert.deepEqual(ids(updated.items), ['fee', 'implemented'])
  assert.deepEqual(updated.conflicts, [])
  assert.deepEqual(readKnowledge(root, scope), initial)
  assert.equal(readKnowledge(root, { ...scope, asOf: '2026-01-04' }).revision, 0)
  assert.throws(() => ingestKnowledge(root, scope, { items: [base] }), /backdate/)
  assert.deepEqual(knowledgeHistory(root, nextDay), [initial, updated])
  const db = new DatabaseSync(file(), { readOnly: true })
  try {
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM items').get()?.count, 5)
  } finally {
    db.close()
  }
})

test('validity dates are inclusive and an expired dependency cannot sustain a current claim', (t) => {
  const { root } = fixture(t)
  const period = { ...base, validFrom: '2026-01-06', validTo: '2026-01-07' }
  ingestKnowledge(root, scope, { items: [period, testCase, code] })
  for (const asOf of ['2026-01-06', '2026-01-07']) {
    const active = readKnowledge(root, { ...scope, asOf })
    assert.deepEqual(ids(active.items), ['fee', 'implemented', 'scenario'])
    assert.equal(active.conflicts.length, 1)
  }
  for (const asOf of ['2026-01-05', '2026-01-08']) {
    const partial = readKnowledge(root, { ...scope, asOf })
    assert.deepEqual(ids(partial.items), ['implemented'])
    assert.deepEqual(partial.conflicts, [])
    assert.ok(
      partial.gaps.some((gap) => gap.source === 'manual' && gap.reason === 'outside-validity'),
    )
  }
})

test('a temporary outage preserves citations as stale, while removal preserves only historical access', (t) => {
  const { root } = fixture(t)
  const first = ingestKnowledge(root, scope, { items })
  const outage = ingestKnowledge(root, scope, { items: [], unavailable: ['manual'] })
  assert.deepEqual(ids(outage.items.filter((item) => item.stale)), ['fee', 'issue', 'scenario'])
  assert.deepEqual(outage.gaps, [{ source: 'manual', reason: 'unavailable' }])
  const restored = ingestKnowledge(root, scope, { items: [base] })
  assert.deepEqual(restored.items, first.items)
  const removed = ingestKnowledge(root, scope, { items: [], removed: ['manual'] })
  assert.deepEqual(ids(removed.items), ['implemented'])
  assert.ok(removed.gaps.some((gap) => gap.source === 'manual' && gap.reason === 'removed'))
  assert.deepEqual(knowledgeHistory(root, scope)[0], first)
  assert.throws(
    () => ingestKnowledge(root, scope, { items: [], unavailable: ['manual'] }),
    /removal/,
  )
})

test('revocation purges old versions and transitive derivatives without affecting another product', (t) => {
  const { root } = fixture(t)
  const newer = { ...scope, version: 'B' }
  const other = { ...scope, organization: 'south' }
  ingestKnowledge(root, scope, { items })
  ingestKnowledge(root, newer, { items: items.map((item) => ({ ...item, version: 'B' })) })
  ingestKnowledge(root, other, { items })
  ingestKnowledge(root, scope, { items: [], unavailable: ['manual'] })
  const revoked = ingestKnowledge(root, scope, { items: [], revoked: ['manual'] })
  assert.equal(revoked.revision, 3)
  for (const grant of [scope, newer]) {
    const visible = readKnowledge(root, grant)
    assert.deepEqual(ids(visible.items), ['implemented'])
    assert.ok(visible.gaps.some((gap) => gap.source === 'manual' && gap.reason === 'revoked'))
    assert.doesNotMatch(
      JSON.stringify(knowledgeHistory(root, grant)),
      /Manual fee|Derived test|Ticket from synthetic/,
    )
    assert.throws(
      () => ingestKnowledge(root, grant, { items: [{ ...base, version: grant.version }] }),
      /Revoked/,
    )
  }
  assert.equal(readKnowledge(root, other).items.length, 4)
  assert.deepEqual(ingestKnowledge(root, scope, { items: [], revoked: ['manual'] }), revoked)
})

test('an invalid first import is recoverable and conflicting or cyclic batches never replace the last good view', (t) => {
  const { root } = fixture(t)
  assert.throws(
    () => ingestKnowledge(root, scope, { items: [ticket] }),
    /Unknown knowledge dependency/,
  )
  const first = ingestKnowledge(root, scope, { items })
  for (const invalid of [
    { items: [base, { ...base, text: 'different' }] },
    { items: [{ ...base, derivedFrom: ['fee'] }] },
    { items: [base], removed: ['manual'] },
    { items: [{ ...code, id: base.id }] },
    { items: [{ ...base, version: 'B' }] },
    { items: [{ ...base, validFrom: '2026-04-01', validTo: '2026-03-31' }] },
    { items: [{ ...base, line: 0 }] },
    { items: [{ ...base, text: 'password=synthetic' }] },
    { items: [{ ...ticket, derivedFrom: ['missing'] }], revoked: ['manual'] },
  ]) {
    assert.throws(() => ingestKnowledge(root, scope, invalid))
    assert.deepEqual(readKnowledge(root, scope), first)
  }
  assert.deepEqual(knowledgeHistory(root, scope), [first])
})

test('exports stay local, bounded, validated and byte-for-byte unchanged', (t) => {
  const { root } = fixture(t)
  const file = join(root, 'export.json')
  const identity = {
    organization: scope.organization,
    product: scope.product,
    version: scope.version,
  }
  const original = JSON.stringify({ ...identity, items })
  writeFileSync(file, original)
  const batch = readKnowledgeExport(root, scope, 'export.json')
  assert.equal(ingestKnowledge(root, scope, batch).items.length, 4)
  assert.equal(readFileSync(file, 'utf8'), original)
  assert.throws(() => readKnowledgeExport(root, scope, '../export.json'))
  assert.throws(() => readKnowledgeExport(root, scope, '.qa/state.json'))
  for (const field of ['organization', 'product', 'version']) {
    writeFileSync(
      file,
      JSON.stringify({ ...identity, [field]: 'other', items: [], revoked: scope.sources }),
    )
    assert.throws(() => readKnowledgeExport(root, scope, 'export.json'), /another product/)
  }
  writeFileSync(file, '{unreviewed text')
  assert.throws(() => readKnowledgeExport(root, scope, 'export.json'), {
    message: 'Invalid knowledge export JSON',
  })
  writeFileSync(file, JSON.stringify({ items, other: true }))
  assert.throws(() => readKnowledgeExport(root, scope, 'export.json'))
  writeFileSync(file, ' '.repeat(4 * 1024 * 1024 + 1))
  assert.throws(() => readKnowledgeExport(root, scope, 'export.json'), /bounded/)
  writeFileSync(file, original)
  linkSync(file, join(root, 'copy.json'))
  assert.throws(() => readKnowledgeExport(root, scope, 'copy.json'), /regular/)
})

test('linked stores, misplaced databases and altered contents fail closed', (t) => {
  const first = fixture(t)
  const second = fixture(t)
  const scoped = fixture(t)
  ingestKnowledge(first.root, scope, { items })
  ingestKnowledge(second.root, { ...scope, product: 'other' }, { items: [code] })
  copyFileSync(second.file(), first.file())
  assert.throws(() => readKnowledge(first.root, scope), /identity mismatch/)
  const db = new DatabaseSync(second.file())
  try {
    db.exec("UPDATE items SET body='{}'")
  } finally {
    db.close()
  }
  assert.throws(() => readKnowledge(second.root, { ...scope, product: 'other' }), /Damaged/)
  mkdirSync(join(scoped.root, '.qa'))
  symlinkSync(
    join(first.root, '.qa', 'knowledge'),
    join(scoped.root, '.qa', 'knowledge'),
    'junction',
  )
  assert.throws(() => ingestKnowledge(scoped.root, scope, { items }))
})

test('a restored item cannot reuse a damaged body from a historical revision', (t) => {
  const { root, file } = fixture(t)
  const initial = ingestKnowledge(root, scope, { items: [base] })
  const current = ingestKnowledge(root, scope, { items: [{ ...base, text: 'Updated rule' }] })
  const db = new DatabaseSync(file())
  try {
    db.prepare("UPDATE items SET body='{}' WHERE hash=?").run(present(initial.items[0]).digest)
  } finally {
    db.close()
  }
  assert.throws(() => ingestKnowledge(root, scope, { items: [base] }), /Damaged/)
  assert.deepEqual(readKnowledge(root, scope), current)
})

test('source refresh drops only obsolete descendants and revocation still purges them from history', (t) => {
  const { root } = fixture(t)
  const unrelated = { ...base, id: 'other', text: 'Different rule' }
  const versionB = { ...scope, version: 'B' }
  const independent = ingestKnowledge(root, versionB, { items: [{ ...code, version: 'B' }] })
  ingestKnowledge(root, scope, { items: [...items, unrelated] })
  const current = ingestKnowledge(root, scope, { items: [base] })
  assert.deepEqual(ids(current.items), ids(items))
  const updated = ingestKnowledge(root, scope, { items: [unrelated] })
  assert.deepEqual(ids(updated.items), ['implemented', 'other'])
  ingestKnowledge(root, scope, { items: [], revoked: ['manual'] })
  assert.equal(readKnowledge(root, versionB).revision, independent.revision)
  assert.ok(
    knowledgeHistory(root, scope).every((view) =>
      view.items.every((item) => item.id === 'implemented'),
    ),
  )
})
