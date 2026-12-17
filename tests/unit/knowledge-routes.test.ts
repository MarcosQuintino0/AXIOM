import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeItem,
  type KnowledgeScope,
} from '../../src/context/knowledge/index.js'
import { purgeRoutes } from '../../src/context/knowledge/route-table.js'
import {
  lookupRoutes,
  rebuildRoutes,
  type RouteBatch,
  type RouteScope,
} from '../../src/context/knowledge/routes.js'
import { isRecord } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { present } from '../support/fixtures.js'

const scope: KnowledgeScope = {
  organization: 'north',
  product: 'orders',
  version: 'A',
  asOf: '2026-01-05',
  blind: false,
  sources: ['manual', 'code'],
}
const rule: KnowledgeItem = {
  id: 'fee',
  source: 'manual',
  kind: 'rule',
  text: 'Synthetic fee rule',
  origin: 'manual.md',
  line: 1,
  version: 'A',
}
const implemented: KnowledgeItem = { ...rule, id: 'code', source: 'code', kind: 'code' }
const key = (id: string, revision = 1) => digest(JSON.stringify([id, revision]))
const alias = (name: string) => digest('alias:' + name)
const first = { catalog: alias('first'), content: digest('{"criteria":[]}') }
// Distinct aliases may declare byte-identical catalogs.
const second = { catalog: alias('second'), content: first.content }
const delivery = digest(JSON.stringify({ synthetic: 'delivery' }))
const index = (revision = 1, sources = [first, second]): RouteScope => ({
  delivery,
  revision,
  sources,
})
const batches = (): RouteBatch[] => [
  { ...first, keys: [key('fee'), key('discount')] },
  { ...second, keys: [key('fee')] },
]

function fixture(t: TestContext, ingest = true) {
  const root = mkdtempSync(join(tmpdir(), 'qa routes '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  if (ingest) ingestKnowledge(root, scope, { items: [rule, implemented] })
  const directory = join(root, '.qa', 'knowledge')
  const file = () =>
    join(directory, present(readdirSync(directory).find((entry) => entry.endsWith('.sqlite'))))
  return { root, directory, file }
}

function edit(file: string, action: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(file)
  try {
    action(db)
  } finally {
    db.close()
  }
}

function reseal(file: string, change: (payload: Record<string, unknown>) => void) {
  edit(file, (db) => {
    const row = present(db.prepare('SELECT data FROM routes').get())
    const payload: unknown = JSON.parse(String(row.data))
    assert.ok(isRecord(payload))
    change(payload)
    const data = JSON.stringify(payload)
    db.prepare('UPDATE routes SET data=?, seal=?').run(data, digest(data))
  })
}

test('missing and legacy stores report not-indexed without any write', (t) => {
  const empty = fixture(t, false)
  assert.deepEqual(lookupRoutes(empty.root, scope, index(), key('fee')), { status: 'not-indexed' })
  assert.throws(() => rebuildRoutes(empty.root, scope, index(), batches()), /existing product/)
  assert.equal(existsSync(join(empty.root, '.qa')), false)
  const legacy = fixture(t)
  const before = readFileSync(legacy.file())
  const listing = readdirSync(legacy.directory)
  assert.deepEqual(lookupRoutes(legacy.root, scope, index(), key('fee')), {
    status: 'not-indexed',
  })
  assert.deepEqual(readFileSync(legacy.file()), before)
  assert.deepEqual(readdirSync(legacy.directory), listing)
  edit(legacy.file(), (db) => {
    purgeRoutes(db)
    assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='routes'").get(), undefined)
  })
})

test('blind or malformed requests fail before opening private storage', (t) => {
  const { root } = fixture(t)
  const blind = { ...scope, blind: true }
  assert.throws(() => lookupRoutes(root, blind, index(), key('fee')), /Blind/)
  assert.throws(() => rebuildRoutes(root, blind, index(), batches()), /Blind/)
  const invalidIndexes: unknown[] = [
    { ...index(), extra: true },
    { delivery, revision: 1 },
    index(0),
    index(1.5),
    index(1, []),
    index(1, [first, first]),
    index(1, [{ ...first, content: 'raw catalog text' }]),
    { ...index(), delivery: 'Delivery' },
  ]
  for (const invalid of invalidIndexes) {
    assert.throws(() => {
      Reflect.apply(lookupRoutes, undefined, [root, scope, invalid, key('fee')])
    })
  }
  assert.throws(() => lookupRoutes(root, scope, index(), 'fee'), /route key/)
})

test('rebuild counts triples per catalog and locates keys independently of input order', (t) => {
  const { root } = fixture(t)
  const built = rebuildRoutes(root, scope, index(), batches())
  assert.equal(built.references, 3)
  assert.match(built.fingerprint, /^[a-f0-9]{64}$/)
  const shuffled = batches()
    .reverse()
    .map((batch) => ({ ...batch, keys: [...batch.keys].reverse() }))
  assert.deepEqual(rebuildRoutes(root, scope, index(1, [second, first]), shuffled), built)
  assert.deepEqual(lookupRoutes(root, scope, index(), key('fee')), {
    status: 'located',
    catalogs: [first.catalog, second.catalog].sort(),
  })
  assert.deepEqual(lookupRoutes(root, scope, index(), key('discount')), {
    status: 'located',
    catalogs: [first.catalog],
  })
  assert.deepEqual(lookupRoutes(root, scope, index(), key('fee', 2)), {
    status: 'located',
    catalogs: [],
  })
  const other = { ...index(), delivery: digest('other delivery') }
  assert.deepEqual(lookupRoutes(root, scope, other, key('fee')), { status: 'not-indexed' })
})

test('rejected rebuilds keep the previous generation usable', (t) => {
  const { root } = fixture(t)
  const built = rebuildRoutes(root, scope, index(), batches())
  const expected = lookupRoutes(root, scope, index(), key('fee'))
  const tooMany = Array.from({ length: 50_001 }, (_, position) => key('r' + position))
  const invalid: [RouteScope, unknown][] = [
    [index(), [batches()[0]]],
    [index(), [...batches(), batches()[0]]],
    [index(), [{ ...first, keys: [key('fee'), key('fee')] }, batches()[1]]],
    [index(), [{ ...first, keys: ['raw title'] }, batches()[1]]],
    [index(), [{ ...first, keys: [], path: 'catalog.json' }, batches()[1]]],
    [index(), [{ ...first, content: digest('changed'), keys: [] }, batches()[1]]],
    [index(), [{ ...first, keys: tooMany }, batches()[1]]],
    [index(2), batches()],
  ]
  for (const [scopeIndex, input] of invalid) {
    assert.throws(() => {
      Reflect.apply(rebuildRoutes, undefined, [root, scope, scopeIndex, input])
    })
    assert.deepEqual(lookupRoutes(root, scope, index(), key('fee')), expected)
  }
  assert.deepEqual(rebuildRoutes(root, scope, index(), batches()), built)
})

test('changed sources, grants, versions, dates and heads require a refresh', (t) => {
  const { root } = fixture(t)
  rebuildRoutes(root, scope, index(), batches())
  const refresh = { status: 'refresh-required' }
  const changed = { ...first, content: digest('edited catalog') }
  assert.deepEqual(lookupRoutes(root, scope, index(1, [changed, second]), key('fee')), refresh)
  assert.deepEqual(lookupRoutes(root, scope, index(1, [first]), key('fee')), refresh)
  for (const narrowed of [
    { sources: ['code'] },
    { sources: ['code', 'manual', 'tickets'] },
    { version: 'B' },
    { asOf: '2026-01-06' },
  ]) {
    assert.deepEqual(lookupRoutes(root, { ...scope, ...narrowed }, index(), key('fee')), refresh)
  }
  // A historical view before the indexed head is never served from the index.
  ingestKnowledge(root, { ...scope, asOf: '2026-01-07' }, { items: [{ ...rule, text: 'New' }] })
  assert.deepEqual(lookupRoutes(root, scope, index(), key('fee')), refresh)
  assert.deepEqual(lookupRoutes(root, scope, index(2), key('fee')), refresh)
  assert.throws(() => rebuildRoutes(root, scope, index(2), batches()), /revision changed/)
  assert.throws(() => rebuildRoutes(root, scope, index(1), batches()), /revision changed/)
  const later = { ...scope, asOf: '2026-01-07' }
  rebuildRoutes(root, later, index(2), batches())
  assert.equal(lookupRoutes(root, later, index(2), key('fee')).status, 'located')
})

test('revocation invalidates and purging removes every generation of the product', (t) => {
  const { root, file } = fixture(t)
  rebuildRoutes(root, scope, index(), batches())
  ingestKnowledge(root, scope, { items: [], revoked: ['manual'] })
  assert.deepEqual(lookupRoutes(root, scope, index(), key('fee')), {
    status: 'not-indexed',
  })
  edit(file(), (db) => {
    db.exec('BEGIN IMMEDIATE')
    purgeRoutes(db)
    db.exec('COMMIT')
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM routes').get()?.count, 0)
  })
  assert.deepEqual(lookupRoutes(root, scope, index(2), key('fee')), { status: 'not-indexed' })
})

test('forged, misplaced or altered rows fail closed', (t) => {
  const forgeries: ((payload: Record<string, unknown>) => void)[] = [
    (payload) => (payload.references = 2),
    (payload) => (payload.owner = digest('another product')),
    (payload) => (payload.delivery = digest('another delivery')),
    (payload) => (payload.extra = 'title'),
    (payload) => (payload.schema = 2),
    (payload) => (payload.catalogs = []),
    (payload) => {
      const catalogs: unknown = payload.catalogs
      assert.ok(Array.isArray(catalogs))
      for (const entry of catalogs) {
        assert.ok(isRecord(entry) && Array.isArray(entry.keys))
        // Reversing the two-key catalog breaks the strict ascending order.
        entry.keys = Array.from(entry.keys).reverse()
      }
    },
  ]
  for (const forge of forgeries) {
    const { root, file } = fixture(t)
    rebuildRoutes(root, scope, index(), batches())
    reseal(file(), forge)
    assert.throws(() => lookupRoutes(root, scope, index(), key('fee')), /route/)
  }
  const { root, file } = fixture(t)
  rebuildRoutes(root, scope, index(), batches())
  edit(file(), (db) =>
    db.exec('UPDATE routes SET data=replace(data,\'"schema":1\',\'"schema":1 \')'),
  )
  assert.throws(() => lookupRoutes(root, scope, index(), key('fee')), /Damaged route index/)
})

test('rows hold only digests and identical inputs seal identically across stores', (t) => {
  const left = fixture(t)
  const right = fixture(t)
  const built = rebuildRoutes(left.root, scope, index(), batches())
  assert.deepEqual(rebuildRoutes(right.root, scope, index(), batches()), built)
  edit(left.file(), (db) => {
    const rows = db.prepare('SELECT delivery,data,seal FROM routes').all()
    assert.equal(rows.length, 1)
    const data = String(present(rows[0]).data)
    assert.equal(present(rows[0]).seal, built.fingerprint)
    assert.match(data, /^[a-z0-9{}[\]",:]+$/)
    assert.doesNotMatch(data, /first|second|manual|Synthetic|orders|north/)
  })
})

test('a hundred thousand references rebuild and resolve to the exact catalog', (t) => {
  const { root } = fixture(t)
  const sources = Array.from({ length: 4 }, (_, position) => ({
    catalog: alias('map' + position),
    content: digest('content' + position),
  }))
  const large = sources.map((entry, position) => ({
    ...entry,
    keys: Array.from({ length: 25_000 }, (_, item) => key('c' + item, position + 1)),
  }))
  assert.equal(rebuildRoutes(root, scope, index(1, sources), large).references, 100_000)

  const located = lookupRoutes(root, scope, index(1, sources), key('c24999', 3))

  assert.deepEqual(located, { status: 'located', catalogs: [present(sources[2]).catalog] })
  const another = lookupRoutes(root, scope, index(1, sources), key('c1', 1))
  assert.deepEqual(another, { status: 'located', catalogs: [present(sources[0]).catalog] })
  assert.deepEqual(lookupRoutes(root, scope, index(1, sources), key('c25000', 1)), {
    status: 'located',
    catalogs: [],
  })
})
