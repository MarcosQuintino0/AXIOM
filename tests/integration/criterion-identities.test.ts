import assert from 'node:assert/strict'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import type { Delivery } from '../../src/contracts/product-map.js'
import { save } from '../../src/core/persistence/json.js'
import { evidenceOf, noEvidence } from '../support/product-map-criterion.js'
import { contents, delivery, totalResult } from '../support/product-map-evidence.js'
import {
  assertSealed,
  notIndexed,
  refreshRequired,
  routingWorkspace,
  storeFiles,
} from '../support/product-map-routing.js'

const alpha = { id: 'alpha', path: 'catalog-a.json' }
const staging = { id: 'staging', path: 'catalog-staging.json' }
const absent = [{ id: 'absent', path: 'absent.json' }]
const stagingDelivery: Delivery = { ...delivery, environment: 'staging' }

/** The same delivery identity written with every key, including components, in reverse order. */
const reordered: Delivery = {
  components: Object.fromEntries(Object.entries(delivery.components).reverse()),
  profile: delivery.profile,
  environment: delivery.environment,
  version: delivery.version,
  product: delivery.product,
  organization: delivery.organization,
}

/** True when a refusal names a missing field instead of an unopened catalog or grant. */
function refusedField(error: unknown) {
  assert.ok(error instanceof Error)
  assert.match(error.message, /specify the delivery organization/i)
  assert.doesNotMatch(error.message, /catalog|scope|ENOENT/i)
  return true
}

/** One granted lab catalog with a sealed pass, indexed and resolved. */
async function indexedLab(t: TestContext) {
  const routing = await routingWorkspace(t)
  const { scope, ref } = await routing.workspace.record(totalResult(18))
  routing.workspace.grant(scope, [ref])
  routing.publish(alpha.path)
  routing.declare([alpha])
  const indexed = await routing.rebuild()
  assert.equal(indexed.status, 'indexed')
  assert.equal(indexed.references, 1)
  const resolved = await routing.lookup()
  assert.equal(resolved.status, 'resolved')
  return { routing, indexed, resolved }
}

test('a reordered spelling of the same delivery reuses the single index entry instead of adding one', async (t) => {
  const { routing, indexed, resolved } = await indexedLab(t)
  routing.manifest('rebuild.json', 'rebuild', [alpha], { delivery: reordered })
  routing.manifest('read.json', 'read', [alpha], { delivery: reordered })

  assert.deepEqual(await routing.rebuild(), indexed)
  assert.deepEqual(await routing.lookup({ delivery: reordered }), resolved)
  assert.deepEqual(await routing.lookup(), resolved)
  routing.declare([alpha])
  assert.deepEqual(await routing.lookup({ delivery: reordered }), resolved)
  assert.deepEqual(await routing.rebuild(), indexed)
})

test('a delivery without organization is refused before any catalog, grant or store is opened', async (t) => {
  const routing = await routingWorkspace(t)
  const anonymous = { ...delivery, organization: undefined }
  const unopened = { scopeFile: 'absent-grant.json' }
  routing.manifest('anonymous-rebuild.json', 'rebuild', absent, {
    ...unopened,
    delivery: anonymous,
  })
  routing.manifest('anonymous-read.json', 'read', absent, { ...unopened, delivery: anonymous })
  routing.manifest('read.json', 'read', absent, unopened)
  const request = { ...routing.workspace.request, ...unopened }
  save(join(routing.root, 'lookup.json'), request)
  const before = contents(routing.root)

  await assert.rejects(routing.rebuild('anonymous-rebuild.json'), refusedField)
  await assert.rejects(routing.invokeLookup('anonymous-read.json'), refusedField)
  assert.deepEqual(contents(routing.root), before)

  for (const organization of [undefined, null, '', '  ']) {
    save(join(routing.root, 'lookup.json'), { ...request, delivery: { ...delivery, organization } })
    const withRequest = contents(routing.root)
    await assert.rejects(routing.invokeLookup('read.json'), refusedField)
    assert.deepEqual(contents(routing.root), withRequest)
  }
})

test('a catalog rewritten in a future format is refused and left byte for byte unchanged', async (t) => {
  const { routing, indexed, resolved } = await indexedLab(t)
  routing.publish(alpha.path, { ...routing.workspace.map, schema: 2 })
  save(join(routing.root, 'lookup.json'), routing.workspace.request)
  const before = contents(routing.root)

  await assert.rejects(routing.rebuild(), /schema 1/)
  assert.deepEqual(contents(routing.root), before)
  const answer = await routing.invokeLookup()
  assert.deepEqual(answer, refreshRequired)
  assertSealed(answer, routing.root, [alpha.path])
  assert.deepEqual(contents(routing.root), before)

  routing.publish(alpha.path)
  assert.deepEqual(await routing.lookup(), resolved)
  assert.deepEqual(await routing.rebuild(), indexed)
})

test('the same criterion indexed for another environment resolves only within its own delivery', async (t) => {
  const { routing, resolved } = await indexedLab(t)
  const { map } = routing.workspace
  routing.publish(staging.path, { ...map, delivery: stagingDelivery, bindings: [], sessions: [] })
  const changes = { delivery: stagingDelivery }
  routing.manifest('staging-rebuild.json', 'rebuild', [staging], changes)
  routing.manifest('staging-read.json', 'read', [staging], changes)

  assert.deepEqual(await routing.lookup(changes, 'staging-read.json'), notIndexed)
  const indexed = await routing.rebuild('staging-rebuild.json')
  assert.equal(indexed.catalogs, 1)
  assert.equal(indexed.references, 1)

  const direct = await routing.criterion(staging.path, changes)
  assert.deepEqual(direct.delivery, stagingDelivery)
  assert.deepEqual(evidenceOf(direct), noEvidence)
  assert.deepEqual(await routing.lookup(changes, 'staging-read.json'), {
    schema: 1,
    status: 'resolved',
    catalog: 'staging',
    answer: direct,
    omitted: 0,
  })
  assert.deepEqual(await routing.lookup(), resolved)
  await assert.rejects(routing.lookup({}, 'staging-read.json'), /Request delivery mismatch/)
  await assert.rejects(routing.lookup(changes), /Request delivery mismatch/)
})

test('the same criterion requested for another organization or version never reaches this index', async (t) => {
  const { routing, resolved } = await indexedLab(t)
  const store = storeFiles(routing.root)
  const others: [string, Delivery][] = [
    ['organization', { ...delivery, organization: 'south' }],
    ['version', { ...delivery, version: '2.8' }],
  ]
  for (const [name, other] of others) {
    routing.manifest('foreign-rebuild.json', 'rebuild', [alpha], { delivery: other })
    routing.manifest('foreign-read.json', 'read', [alpha], { delivery: other })
    await assert.rejects(routing.rebuild('foreign-rebuild.json'), /Knowledge scope mismatch/, name)
    const lookup = routing.lookup({ delivery: other }, 'foreign-read.json')
    await assert.rejects(lookup, /Knowledge scope mismatch/, name)
    assert.deepEqual(storeFiles(routing.root), store, name)
  }
  assert.deepEqual(await routing.lookup(), resolved)
})
