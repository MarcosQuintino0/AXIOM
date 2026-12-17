import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { ingestKnowledge } from '../../src/context/knowledge/index.js'
import { storeLocation } from '../../src/context/knowledge/paths.js'
import { save } from '../../src/core/persistence/json.js'
import { contents, delivery, knowledgeScope, totalResult } from '../support/product-map-evidence.js'
import {
  assertSealed,
  type CatalogEntry,
  notIndexed,
  refreshRequired,
  routingWorkspace,
  storeFiles,
  unavailable,
} from '../support/product-map-routing.js'

const alpha = { id: 'alpha', path: 'catalog-a.json' }
const beta = { id: 'beta', path: 'catalog-b.json' }
const otherDelivery = { ...delivery, components: { api: 'api-40' } }

/** A copy of a map whose knowledge references point to another scope file. */
function scopedTo(map: { knowledge?: Record<string, unknown> | undefined }, scopeFile: string) {
  return { ...map, knowledge: { ...map.knowledge, scopeFile } }
}

/** Two identical granted catalogs with a sealed pass, indexed and resolved through `alpha`. */
async function indexedWorkspace(t: TestContext) {
  const routing = await routingWorkspace(t)
  const { scope, ref } = await routing.workspace.record(totalResult(18))
  routing.workspace.grant(scope, [ref])
  routing.publish(alpha.path)
  routing.publish(beta.path)
  routing.declare([alpha, beta])
  save(join(routing.root, 'other.json'), knowledgeScope)
  const indexed = await routing.rebuild()
  assert.equal(indexed.status, 'indexed')
  const resolved = await routing.lookup({ catalog: 'alpha' })
  assert.equal(resolved.status, 'resolved')
  return { routing, indexed, resolved }
}

test('a changed catalog or a narrowed declaration requires a refresh until the original inputs return', async (t) => {
  const { routing, resolved } = await indexedWorkspace(t)
  const { map, criterion } = routing.workspace

  routing.publish(alpha.path, { ...map, criteria: [{ ...criterion, module: 'Checkout' }] })
  for (const changes of [{ catalog: 'alpha' }, { catalog: 'beta' }, {}]) {
    const answer = await routing.lookup(changes)
    assert.deepEqual(answer, refreshRequired, JSON.stringify(changes))
    assertSealed(answer, routing.root)
  }
  routing.publish(alpha.path)
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), resolved)

  routing.manifest('read.json', 'read', [alpha])
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), refreshRequired)
  routing.manifest('read.json', 'read', [alpha, { ...beta, id: 'renamed' }])
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), refreshRequired)
  routing.declare([alpha, beta])
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), resolved)
})

test('a changed or narrowed knowledge grant and a new knowledge head require a refresh', async (t) => {
  const { routing, resolved } = await indexedWorkspace(t)
  const grant = join(routing.root, 'grant.json')
  const grants = [
    { ...knowledgeScope, asOf: '2026-07-05' },
    { ...knowledgeScope, sources: ['guide', 'rules', 'exceptions'] },
  ]
  for (const changed of grants) {
    save(grant, changed)
    assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), refreshRequired)
    assert.deepEqual(await routing.lookup(), refreshRequired)
    save(grant, knowledgeScope)
    assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), resolved)
  }

  ingestKnowledge(routing.root, knowledgeScope, {
    items: [
      {
        kind: 'document',
        id: 'appendix',
        source: 'exceptions',
        version: delivery.version,
        origin: 'appendix.md',
        line: 1,
        text: 'Totals appear on the receipt',
      },
    ],
  })
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), refreshRequired)
})

test('a failed rebuild writes nothing and the previous index serves the restored inputs', async (t) => {
  const { routing, resolved } = await indexedWorkspace(t)
  const { map, criterion } = routing.workspace
  const file = join(routing.root, beta.path)
  const broken: [string, () => void][] = [
    ['invalid JSON', () => writeFileSync(file, '{ "schema": 1, ')],
    ['missing file', () => rmSync(file)],
    ['other delivery', () => routing.publish(beta.path, { ...map, delivery: otherDelivery })],
    ['other grant', () => routing.publish(beta.path, scopedTo(map, 'other.json'))],
    [
      'dangling reference',
      () => routing.publish(beta.path, { ...map, criteria: [{ ...criterion, id: 'other-row' }] }),
    ],
  ]
  for (const [name, breakCatalog] of broken) {
    breakCatalog()
    const before = contents(routing.root)
    await assert.rejects(routing.rebuild(), name)
    assert.deepEqual(contents(routing.root), before, name)
    routing.publish(beta.path)
    assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), resolved, name)
    assert.deepEqual(await routing.lookup(), { schema: 1, status: 'ambiguous', count: 2 }, name)
  }
})

test('any new revocation purges the index and a revoked rule never resolves after a rebuild', async (t) => {
  const { routing } = await indexedWorkspace(t)

  ingestKnowledge(routing.root, knowledgeScope, { items: [], revoked: ['exceptions'] })
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), notIndexed)
  assert.equal((await routing.rebuild()).references, 2)
  const rebuilt = await routing.lookup({ catalog: 'alpha' })
  assert.equal(rebuilt.status, 'resolved')
  assert.equal(rebuilt.answer?.authority, 'approved')

  ingestKnowledge(routing.root, knowledgeScope, { items: [], revoked: ['guide'] })
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), notIndexed)
  assert.deepEqual(await routing.lookup(), notIndexed)
  const after = storeFiles(routing.root)
  await assert.rejects(routing.rebuild(), /unavailable knowledge rule/)
  assert.deepEqual(storeFiles(routing.root), after)
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), notIndexed)
  assert.deepEqual(await routing.lookup(), notIndexed)
  assert.deepEqual(await routing.criterion(alpha.path), unavailable)
})

test('blind or wrongly scoped operators are refused before catalogs are read and nothing is written', async (t) => {
  const { routing, resolved } = await indexedWorkspace(t)
  const store = storeFiles(routing.root)
  const absent = [{ id: 'absent', path: 'absent.json' }]

  routing.manifest('blind-rebuild.json', 'rebuild', absent, { blind: true })
  routing.manifest('blind-read.json', 'read', absent, { blind: true })
  await assert.rejects(routing.rebuild('blind-rebuild.json'), /Blind or unspecified manifests/)
  await assert.rejects(
    routing.lookup({ catalog: 'absent' }, 'blind-read.json'),
    /Blind or unspecified manifests/,
  )
  routing.manifest('permitted.json', 'rebuild', absent)
  await assert.rejects(routing.rebuild('permitted.json'), /Routing catalog absent is unavailable/)
  await assert.rejects(routing.rebuild('read.json'), /access/)
  await assert.rejects(routing.lookup({ catalog: 'alpha', blind: true }), /Blind/)
  await assert.rejects(routing.lookup({ catalog: 'alpha', blind: undefined }), /Blind/)

  save(join(routing.root, 'grant.json'), { ...knowledgeScope, blind: true })
  await assert.rejects(routing.rebuild(), /Blind/)
  await assert.rejects(routing.lookup({ catalog: 'alpha' }), /Blind/)
  save(join(routing.root, 'grant.json'), knowledgeScope)

  assert.deepEqual(storeFiles(routing.root), store)
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), resolved)
})

test('malformed manifests are rejected without touching the product store', async (t) => {
  const { routing, indexed, resolved } = await indexedWorkspace(t)
  const store = storeFiles(routing.root)
  const many = Array.from({ length: 65 }, (_, index) => ({
    id: 'c' + index,
    path: 'c' + index + '.json',
  }))
  const variations: [string, CatalogEntry[], Record<string, unknown>][] = [
    ['unknown field', [alpha], { note: 'extra' }],
    ['schema', [alpha], { schema: 2 }],
    ['unspecified blind', [alpha], { blind: undefined }],
    ['access', [alpha], { access: 'write' }],
    ['no catalogs', [], {}],
    ['too many catalogs', many, {}],
    ['duplicate id', [alpha, { ...beta, id: 'alpha' }], {}],
    ['duplicate path', [alpha, { ...beta, path: alpha.path }], {}],
    ['case duplicate', [alpha, { ...beta, path: 'Catalog-A.json' }], {}],
    ['separator duplicate', [alpha, { ...beta, path: './catalog-a.json' }], {}],
    ['absolute path', [{ ...alpha, path: join(routing.root, alpha.path) }], {}],
    ['parent path', [{ ...alpha, path: '../catalog-a.json' }], {}],
    ['catalog field', [Object.assign({}, alpha, { title: 'Checkout' })], {}],
    ['empty id', [{ ...alpha, id: '' }], {}],
    ['other delivery', [alpha, beta], { delivery: otherDelivery }],
    ['other grant', [alpha, beta], { scopeFile: 'other.json' }],
  ]
  for (const [name, catalogs, changes] of variations) {
    routing.manifest('rebuild.json', 'rebuild', catalogs, changes)
    await assert.rejects(routing.rebuild(), name)
    assert.deepEqual(storeFiles(routing.root), store, name)
  }
  routing.declare([alpha, beta])
  assert.deepEqual(await routing.rebuild(), indexed)
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), resolved)
})

test('malformed lookup requests are rejected without touching the product store', async (t) => {
  const { routing, resolved } = await indexedWorkspace(t)
  const store = storeFiles(routing.root)
  const variations: Record<string, unknown>[] = [
    { note: 'extra' },
    { schema: 2 },
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { limit: '3' },
    { catalog: '' },
    { catalog: 'unknown' },
    { scopeFile: 'other.json' },
    { delivery: otherDelivery },
    { delivery: undefined },
    { criterion: '' },
  ]
  for (const changes of variations) {
    const name = JSON.stringify(changes)
    await assert.rejects(routing.lookup({ catalog: 'alpha', ...changes }), name)
    assert.deepEqual(storeFiles(routing.root), store, name)
  }
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), resolved)
})

test('journal recovery requires a separate grant and preserves the active generation', async (t) => {
  const { routing, resolved } = await indexedWorkspace(t)
  const recover = (file: string) => main(routing.root, ['product-map', 'index-recover', file])
  for (const file of ['read.json', 'rebuild.json']) await assert.rejects(recover(file), /access/)
  routing.manifest('recover.json', 'recover', [], { blind: true, catalogs: undefined })
  await assert.rejects(recover('recover.json'), /Blind/)
  routing.manifest('recover.json', 'recover', [], { catalogs: undefined })
  assert.deepEqual(await recover('recover.json'), { schema: 1, status: 'verified' })
  assert.deepEqual(await recover('recover.json'), { schema: 1, status: 'verified' })
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), resolved)
})

test('an interrupted replacement recovers the previous generation through a writable open', async (t) => {
  const { routing, resolved } = await indexedWorkspace(t)
  const db = storeLocation(routing.root, knowledgeScope, false).file
  const source = [
    "const { DatabaseSync }=require('node:sqlite')",
    'const db=new DatabaseSync(process.argv[1])',
    "db.exec('PRAGMA cache_size=2; BEGIN IMMEDIATE; UPDATE routes SET data=zeroblob(1048576)')",
    'process.exit(75)',
  ].join('\n')
  const aborted = spawnSync(process.execPath, ['--input-type=commonjs', '-e', source, db], {
    encoding: 'utf8',
    timeout: 30000,
  })
  assert.equal(aborted.status, 75, aborted.stderr)
  assert.ok(existsSync(db + '-journal'))
  await assert.rejects(routing.lookup({ catalog: 'alpha' }), /readonly database/i)
  assert.ok(existsSync(db + '-journal'))
  routing.manifest('recover.json', 'recover', [], { catalogs: undefined })
  assert.deepEqual(await main(routing.root, ['product-map', 'index-recover', 'recover.json']), {
    schema: 1,
    status: 'verified',
  })
  assert.ok(!existsSync(db + '-journal'))
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), resolved)
})
