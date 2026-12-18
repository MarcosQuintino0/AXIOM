import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { ingestKnowledge } from '../../src/context/knowledge/index.js'
import { save } from '../../src/core/persistence/json.js'
import { type CriterionAnswer, proof } from '../support/product-map-criterion.js'
import { contents, delivery, knowledgeScope, totalResult } from '../support/product-map-evidence.js'
import {
  assertSealed,
  type CatalogEntry,
  notIndexed,
  refreshRequired,
  type RoutingOutput,
  routingWorkspace,
  storeFiles,
  unavailable,
  withoutReferences,
} from '../support/product-map-routing.js'

const alpha = { id: 'alpha', path: 'catalog-a.json' }
const beta = { id: 'beta', path: 'catalog-b.json' }
const gamma = { id: 'gamma', path: 'catalog-c.json' }
const paths = [alpha.path, beta.path, gamma.path]
const direct = { directIfMissing: true }
const directUnavailable = { ...unavailable, index: 'missing', read: 'direct' }

function directAnswer(catalog: string, answer: CriterionAnswer, omitted = 0) {
  const markers = { index: 'missing', read: 'direct' }
  return { schema: 1, status: 'resolved', catalog, answer, omitted, ...markers }
}

/** Granted catalogs citing one sealed pass; `gamma` carries no knowledge reference. Not indexed. */
async function directWorkspace(t: TestContext, catalogs: CatalogEntry[] = [alpha]) {
  const routing = await routingWorkspace(t)
  const { scope, ref } = await routing.workspace.record(totalResult(18))
  routing.workspace.grant(scope, [ref])
  for (const entry of catalogs) {
    const map = entry === gamma ? withoutReferences(routing.workspace.map) : routing.workspace.map
    routing.publish(entry.path, map)
  }
  routing.declare(catalogs)
  return routing
}

/** Repeat the last lookup and require an identical answer without any file change. */
async function assertReadOnly(
  routing: Awaited<ReturnType<typeof routingWorkspace>>,
  expected: RoutingOutput,
) {
  const before = contents(routing.root)
  assert.deepEqual(await routing.invokeLookup(), expected)
  assert.deepEqual(contents(routing.root), before)
}

test('an absent index admits an explicit direct read of one granted catalog without writing', async (t) => {
  const routing = await directWorkspace(t)
  const found = await routing.criterion(alpha.path)
  assert.equal(found.status, 'found')

  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), notIndexed)
  assert.deepEqual(await routing.lookup({ catalog: 'alpha', directIfMissing: false }), notIndexed)

  const answer = await routing.lookup({ catalog: 'alpha', ...direct })
  assert.deepEqual(answer, directAnswer('alpha', found))
  assertSealed(answer, routing.root, paths)
  await assertReadOnly(routing, answer)
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), notIndexed)
})

test('a direct read keeps the proof limit, canonical order and omission count', async (t) => {
  const routing = await routingWorkspace(t)
  const first = await routing.workspace.record(totalResult(18))
  const second = await routing.workspace.record(totalResult(19))
  const third = await routing.workspace.record(totalResult(18, { technical: true }))
  routing.workspace.grant(first.scope, [first.ref, second.ref, third.ref])
  routing.publish(alpha.path)
  routing.declare([alpha])

  const found = await routing.criterion(alpha.path)
  assert.equal(found.proofs?.length, 2)
  for (const limit of [undefined, 2, 100]) {
    const answer = await routing.lookup({ catalog: 'alpha', limit, ...direct })
    assert.deepEqual(answer, directAnswer('alpha', found))
  }
  const limited = await routing.lookup({ catalog: 'alpha', limit: 1, ...direct })
  const kept = { ...found, proofs: [proof(first.scope, first.ref, 'passed')] }
  assert.deepEqual(limited, directAnswer('alpha', kept, 1))
  assert.equal(limited.answer?.execution, 'unstable')
  assert.equal(limited.answer?.inconclusiveAttempts, 1)
  await assertReadOnly(routing, limited)
})

test('an index purged by an unrelated revocation reads directly, a revoked rule stays unavailable', async (t) => {
  const routing = await directWorkspace(t, [alpha, beta])
  assert.equal((await routing.rebuild()).status, 'indexed')

  ingestKnowledge(routing.root, knowledgeScope, { items: [], revoked: ['exceptions'] })
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), notIndexed)
  const found = await routing.criterion(alpha.path)
  const answer = await routing.lookup({ catalog: 'alpha', ...direct })
  assert.deepEqual(answer, directAnswer('alpha', found))
  assert.equal(answer.answer?.authority, 'approved')
  await assertReadOnly(routing, answer)

  ingestKnowledge(routing.root, knowledgeScope, { items: [], revoked: ['guide'] })
  assert.deepEqual(await routing.criterion(alpha.path), unavailable)
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), notIndexed)
  for (const catalog of ['alpha', 'beta']) {
    const revoked = await routing.lookup({ catalog, ...direct })
    assert.deepEqual(revoked, directUnavailable, catalog)
    assertSealed(revoked, routing.root, ['alpha', 'beta', ...paths])
    await assertReadOnly(routing, revoked)
  }
})

test('direct reads require an exact granted catalog and never disclose other catalogs', async (t) => {
  const routing = await directWorkspace(t, [alpha, beta, gamma])
  const store = storeFiles(routing.root)
  const refused: [Record<string, unknown>, RegExp][] = [
    [{ ...direct }, /exact granted catalog/],
    [{ catalog: 'delta', ...direct }, /not granted/],
    [{ catalog: 'alpha', directIfMissing: 'true' }, /boolean/],
    [{ catalog: 'alpha', directIfMissing: 1 }, /boolean/],
    [{ catalog: 'alpha', blind: true, ...direct }, /Blind/],
  ]
  for (const [changes, reason] of refused) {
    await assert.rejects(routing.lookup(changes), reason, JSON.stringify(changes))
    assert.deepEqual(storeFiles(routing.root), store, JSON.stringify(changes))
  }
  assert.deepEqual(await routing.lookup(), notIndexed)

  const chosen = await routing.lookup({ catalog: 'beta', ...direct })
  assert.deepEqual(chosen, directAnswer('beta', await routing.criterion(beta.path)))

  const hidden = ['alpha', 'beta', 'saved-total', ...paths]
  const absent: Record<string, unknown>[] = [
    { catalog: 'gamma' },
    { catalog: 'alpha', criterion: 'missing-row' },
    { catalog: 'alpha', revision: 'r2' },
  ]
  for (const changes of absent) {
    const answer = await routing.lookup({ ...changes, ...direct })
    assert.deepEqual(answer, directUnavailable, JSON.stringify(changes))
    assertSealed(answer, routing.root, hidden)
    await assertReadOnly(routing, answer)
  }
  assert.deepEqual(storeFiles(routing.root), store)
})

test('a missing granted catalog file is refused without revealing its path', async (t) => {
  const routing = await directWorkspace(t)
  const store = storeFiles(routing.root)
  rmSync(join(routing.root, alpha.path))
  await assert.rejects(routing.lookup({ catalog: 'alpha', ...direct }), (error: unknown) => {
    assert.ok(error instanceof Error)
    assert.match(error.message, /Routing catalog alpha is unavailable or invalid/)
    for (const detail of [alpha.path, routing.root]) assert.ok(!error.message.includes(detail))
    return true
  })
  assert.deepEqual(storeFiles(routing.root), store)
})

test('a current, stale, ambiguous or unauthorized index never falls back to a direct read', async (t) => {
  const routing = await directWorkspace(t, [alpha, beta, gamma])
  assert.equal((await routing.rebuild()).references, 2)

  const resolved = await routing.lookup({ catalog: 'alpha' })
  assert.equal(resolved.status, 'resolved')
  assert.deepEqual(await routing.lookup({ catalog: 'alpha', ...direct }), resolved)
  assert.deepEqual(await routing.lookup({ catalog: 'gamma', ...direct }), unavailable)
  assert.deepEqual(await routing.lookup(), { schema: 1, status: 'ambiguous', count: 2 })
  await assert.rejects(routing.lookup({ ...direct }), /exact granted catalog/)

  const { map, criterion } = routing.workspace
  routing.publish(alpha.path, { ...map, criteria: [{ ...criterion, module: 'Checkout' }] })
  for (const catalog of ['alpha', 'beta'])
    assert.deepEqual(await routing.lookup({ catalog, ...direct }), refreshRequired, catalog)
  routing.publish(alpha.path)

  const grant = join(routing.root, 'grant.json')
  save(grant, { ...knowledgeScope, asOf: '2026-07-05' })
  assert.deepEqual(await routing.lookup({ catalog: 'alpha', ...direct }), refreshRequired)
  save(grant, knowledgeScope)
  assert.deepEqual(await routing.lookup({ catalog: 'alpha', ...direct }), resolved)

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
  const stale = await routing.lookup({ catalog: 'alpha', ...direct })
  assert.deepEqual(stale, refreshRequired)
  await assertReadOnly(routing, stale)
})
