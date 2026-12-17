import assert from 'node:assert/strict'
import { cpSync } from 'node:fs'
import test from 'node:test'

import { main } from '../../src/cli.js'
import { proof } from '../support/product-map-criterion.js'
import { contents, temporary, totalResult } from '../support/product-map-evidence.js'
import {
  assertSealed,
  notIndexed,
  outsideStore,
  type RoutingOutput,
  routingWorkspace,
  storeText,
  unavailable,
  withoutReferences,
} from '../support/product-map-routing.js'

const alpha = { id: 'alpha', path: 'catalog-a.json' }
const beta = { id: 'beta', path: 'catalog-b.json' }
const gamma = { id: 'gamma', path: 'catalog-c.json' }
const paths = [alpha.path, beta.path, gamma.path, 'moved-a.json']

test('a rebuilt index resolves the same answer as the criterion command and lookups never write', async (t) => {
  const routing = await routingWorkspace(t)
  const { scope, ref } = await routing.workspace.record(totalResult(18))
  routing.workspace.grant(scope, [ref])
  routing.publish(alpha.path)
  routing.declare([alpha])

  assert.deepEqual(await routing.lookup(), notIndexed)
  const legacy = contents(routing.root)
  assert.deepEqual(await routing.lookup(), notIndexed)
  assert.deepEqual(contents(routing.root), legacy)

  const outside = outsideStore(routing.root)
  const indexed = await routing.rebuild()
  assert.equal(indexed.status, 'indexed')
  assert.equal(indexed.catalogs, 1)
  assert.equal(indexed.references, 1)
  assert.equal(typeof indexed.fingerprint, 'string')
  assert.deepEqual(outsideStore(routing.root), outside)
  assertSealed(indexed, routing.root, paths)

  const found = await routing.criterion(alpha.path)
  assert.deepEqual(found.proofs, [proof(scope, ref, 'passed')])
  const resolved = await routing.lookup()
  assert.deepEqual(resolved, {
    schema: 1,
    status: 'resolved',
    catalog: 'alpha',
    answer: found,
    omitted: 0,
  })
  assertSealed(resolved, routing.root, paths)

  const before = contents(routing.root)
  assert.deepEqual(await routing.invokeLookup(), resolved)
  assert.deepEqual(contents(routing.root), before)
  assert.deepEqual(await routing.lookup({ catalog: 'alpha' }), resolved)
  const selected = contents(routing.root)
  assert.deepEqual(await routing.invokeLookup(), resolved)
  assert.deepEqual(contents(routing.root), selected)
  assert.deepEqual(await routing.rebuild(), indexed)
})

test('a proof limit keeps canonical order, reports omissions and preserves the full statistics', async (t) => {
  const routing = await routingWorkspace(t)
  const first = await routing.workspace.record(totalResult(18))
  const second = await routing.workspace.record(totalResult(19))
  const third = await routing.workspace.record(totalResult(18, { technical: true }))
  routing.workspace.grant(first.scope, [first.ref, second.ref, third.ref])
  routing.publish(alpha.path)
  routing.declare([alpha])
  await routing.rebuild()

  const found = await routing.criterion(alpha.path)
  assert.equal(found.execution, 'unstable')
  assert.equal(found.inconclusiveAttempts, 1)
  assert.deepEqual(found.proofs, [
    proof(first.scope, first.ref, 'passed'),
    proof(second.scope, second.ref, 'failed'),
  ])
  const full = { schema: 1, status: 'resolved', catalog: 'alpha', answer: found, omitted: 0 }
  for (const limit of [undefined, 2, 100]) assert.deepEqual(await routing.lookup({ limit }), full)

  const limited = await routing.lookup({ limit: 1 })
  assert.deepEqual(limited, {
    ...full,
    answer: { ...found, proofs: [proof(first.scope, first.ref, 'passed')] },
    omitted: 1,
  })
  assert.equal(limited.answer?.execution, 'unstable')
  assert.equal(limited.answer?.inconclusiveAttempts, 1)
  assertSealed(limited, routing.root, paths)
})

test('identical catalogs under distinct ids need an operator choice and a chosen catalog has no substitute', async (t) => {
  const routing = await routingWorkspace(t)
  const { scope, ref } = await routing.workspace.record(totalResult(18))
  routing.workspace.grant(scope, [ref])
  routing.publish(alpha.path)
  routing.publish(beta.path)
  routing.publish(gamma.path, withoutReferences(routing.workspace.map))
  routing.declare([alpha, beta, gamma])

  const indexed = await routing.rebuild()
  assert.equal(indexed.status, 'indexed')
  assert.equal(indexed.catalogs, 3)
  assert.equal(indexed.references, 2)

  const ambiguous = await routing.lookup()
  assert.deepEqual(ambiguous, { schema: 1, status: 'ambiguous', count: 2 })
  assertSealed(ambiguous, routing.root, paths)

  const chosen = await routing.lookup({ catalog: 'beta' })
  assert.deepEqual(chosen, {
    schema: 1,
    status: 'resolved',
    catalog: 'beta',
    answer: await routing.criterion(beta.path),
    omitted: 0,
  })
  assert.deepEqual(await routing.lookup({ catalog: 'gamma' }), unavailable)
  assert.deepEqual(await routing.lookup({ criterion: 'missing-row' }), unavailable)
  await assert.rejects(routing.lookup({ catalog: 'delta' }))
})

test('every eligible catalog and criterion pair counts and the index ignores declaration order', async (t) => {
  const routing = await routingWorkspace(t)
  const { scope, ref } = await routing.workspace.record(totalResult(18))
  routing.workspace.grant(scope, [ref])
  const { map, criterion, knowledge } = routing.workspace
  routing.publish(alpha.path)
  routing.publish(beta.path, {
    ...map,
    criteria: [...map.criteria, { ...criterion, id: 'saved-copy' }],
    knowledge: {
      scopeFile: 'grant.json',
      references: ['saved-total', 'saved-copy'].map((id) => ({
        criterion: id,
        ...knowledge.reference,
      })),
    },
  })

  routing.declare([alpha, beta])
  const forward = await routing.rebuild()
  assert.equal(forward.catalogs, 2)
  assert.equal(forward.references, 3)
  routing.declare([beta, alpha])
  const reverse = await routing.rebuild()
  assert.deepEqual(reverse, forward)

  assert.deepEqual(await routing.lookup(), { schema: 1, status: 'ambiguous', count: 2 })
  const copy = await routing.lookup({ criterion: 'saved-copy' })
  assert.equal(copy.status, 'resolved')
  assert.equal(copy.catalog, 'beta')
  assert.equal(copy.answer?.criterion, 'saved-copy')
  assert.deepEqual(await routing.lookup({ criterion: 'saved-copy', catalog: 'alpha' }), unavailable)
})

test('a copied QA root and relocated catalog files keep the same routing identity', async (t) => {
  const routing = await routingWorkspace(t)
  const { scope, ref } = await routing.workspace.record(totalResult(18))
  routing.workspace.grant(scope, [ref])
  routing.publish(alpha.path)
  routing.declare([alpha])
  await routing.rebuild()
  const resolved = await routing.lookup()
  assert.equal(resolved.status, 'resolved')

  const copy = temporary(t, 'product-map-routing-copy-')
  cpSync(routing.root, copy, { recursive: true })
  const restored = await main<RoutingOutput>(copy, [
    'product-map',
    'lookup',
    'read.json',
    'lookup.json',
  ])
  assert.deepEqual(restored, resolved)
  assertSealed(restored, copy, paths)
  assertSealed(restored, routing.root)

  routing.publish('moved-a.json')
  routing.manifest('read.json', 'read', [{ id: 'alpha', path: 'moved-a.json' }])
  assert.deepEqual(await routing.lookup(), resolved)
})

test('the product store keeps no catalog ids, paths, criterion names or raw text from the index', async (t) => {
  const routing = await routingWorkspace(t)
  routing.publish(alpha.path)
  routing.publish(beta.path)
  routing.declare([alpha, beta])
  const hidden = ['catalog-a', 'catalog-b', 'alpha', 'beta', 'saved-total', routing.root]
  for (const detail of hidden) assert.ok(!storeText(routing.root).includes(detail), detail)
  const indexed = await routing.rebuild()
  assert.equal(indexed.references, 2)
  const text = storeText(routing.root)
  for (const detail of hidden) assert.ok(!text.includes(detail), 'Store kept ' + detail)
})
