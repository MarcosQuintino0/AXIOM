import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'

import type { Delivery } from '../../src/contracts/product-map.js'
import { contents, delivery } from '../support/product-map-evidence.js'
import {
  emptyListing,
  listed,
  namedSession,
  openMission,
  otherRisk,
  plannedRisk,
  planWorkspace,
} from '../support/product-map-plans.js'

type Workspace = Awaited<ReturnType<typeof planWorkspace>>

const zero = '0'.repeat(64)

/** Run a command with an operator grant and prove it fails without writing anything. */
async function rejectsWithoutWrites(
  workspace: Workspace,
  command: 'plan-preview' | 'plan-record' | 'plans',
  grant: object,
  { request = {}, reason }: { request?: Record<string, unknown>; reason?: RegExp } = {},
) {
  const token = (await workspace.planPreview()).token
  workspace.prepare(grant, request)
  const before = contents(workspace.root)
  const extra = command === 'plan-record' ? [token] : []
  const run = workspace.invoke(command, extra)
  await (reason ? assert.rejects(run, reason) : assert.rejects(run))
  assert.deepEqual(contents(workspace.root), before, command + ' wrote after a rejection')
}

/** Record grants that are malformed, not closed or that cite another identity. */
function invalidRecordGrants(workspace: Workspace) {
  const { producer, consumer } = workspace
  const { blind: _blind, ...unspecified } = workspace.recordGrant()
  const { risk: _risk, ...withoutRisk } = workspace.recordGrant()
  return {
    schema: workspace.recordGrant({ schema: 2 }),
    blind: workspace.recordGrant({ blind: true }),
    unspecified,
    access: workspace.recordGrant({ access: 'read' }),
    extra: workspace.recordGrant({ note: 'please record' }),
    consumer: workspace.recordGrant({ consumer: consumer.identity }),
    actorText: workspace.recordGrant({ actor: 'Ana from support' }),
    actorEmpty: workspace.recordGrant({ actor: '' }),
    withoutRisk,
    unknownRisk: workspace.recordGrant({ risk: 'R9' }),
    riskText: workspace.recordGrant({ risk: String(plannedRisk.title) }),
    parentPath: workspace.recordGrant({ producer: { ...producer, path: '../receipt' } }),
    absolutePath: workspace.recordGrant({
      producer: { ...producer, path: join(workspace.root, 'receipt') },
    }),
    missingPath: workspace.recordGrant({ producer: { ...producer, path: 'missing' } }),
    session: workspace.recordGrant({
      producer: { ...producer, session: consumer.identity.session },
    }),
    missionHash: workspace.recordGrant({ producer: { ...producer, missionHash: zero } }),
    producerExtra: workspace.recordGrant({ producer: { ...producer, title: 'x' } }),
  }
}

/** Read grants that omit the consumer, carry a risk or cite another identity. */
function invalidReadGrants(workspace: Workspace) {
  const consumer = workspace.consumer.identity
  const { consumer: _consumer, ...withoutConsumer } = workspace.readGrant()
  const { producer: _producer, ...withoutProducer } = workspace.readGrant()
  const { actor: _actor, ...withoutActor } = workspace.readGrant()
  return {
    risk: workspace.readGrant({ risk: 'R1' }),
    access: workspace.readGrant({ access: 'record' }),
    blind: workspace.readGrant({ blind: true }),
    withoutConsumer,
    withoutProducer,
    withoutActor,
    consumerHash: workspace.readGrant({ consumer: { ...consumer, missionHash: zero } }),
    consumerPath: workspace.readGrant({ consumer: { ...consumer, path: '../consumer' } }),
  }
}

test('invalid record grants are rejected by preview and record without writing', async (t) => {
  const workspace = await planWorkspace(t)
  for (const [name, grant] of Object.entries(invalidRecordGrants(workspace))) {
    await t.test(name, async () => {
      await rejectsWithoutWrites(workspace, 'plan-preview', grant)
      await rejectsWithoutWrites(workspace, 'plan-record', grant)
    })
  }
  assert.deepEqual(await workspace.planList(), emptyListing)
})

test('invalid read grants are rejected without writing', async (t) => {
  const workspace = await planWorkspace(t)
  const first = await workspace.planHandoff()
  for (const [name, grant] of Object.entries(invalidReadGrants(workspace)))
    await t.test(name, () => rejectsWithoutWrites(workspace, 'plans', grant))
  assert.deepEqual(await workspace.planList(), { ...emptyListing, plans: [listed('R1', first)] })
})

test('blind, unspecified or unmapped sessions can neither produce nor consume plans', async (t) => {
  const workspace = await planWorkspace(t)
  const { mapDelivery: _delivery, ...unmapped } = openMission
  const { blind: _blind, ...unspecified } = openMission
  const missions = { blind: { ...openMission, blind: true }, unspecified, unmapped }
  for (const [name, mission] of Object.entries(missions)) {
    const session = await namedSession(t, workspace.root, name, mission, [plannedRisk])
    await t.test(name, async () => {
      const producer = session.identity
      await rejectsWithoutWrites(workspace, 'plan-preview', workspace.recordGrant({ producer }))
      await rejectsWithoutWrites(workspace, 'plan-record', workspace.recordGrant({ producer }))
      await rejectsWithoutWrites(workspace, 'plans', workspace.readGrant({ producer }))
      const consumer = session.identity
      await rejectsWithoutWrites(workspace, 'plans', workspace.readGrant({ consumer }))
    })
  }
})

test('a blind or mismatched request is rejected before any plan is read or written', async (t) => {
  const workspace = await planWorkspace(t)
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ['blind', { blind: true }, /Blind or unspecified/],
    ['revision', { revision: 'r2' }, /Criterion revision mismatch/],
    ['delivery', { delivery: { ...delivery, components: { api: 'api-38' } } }, /delivery mismatch/],
    ['environment', { delivery: { ...delivery, environment: 'staging' } }, /delivery mismatch/],
  ]
  for (const [name, request, reason] of cases) {
    await t.test(name, async () => {
      for (const command of ['plan-preview', 'plan-record'] as const)
        await rejectsWithoutWrites(workspace, command, workspace.recordGrant(), { request, reason })
      await rejectsWithoutWrites(workspace, 'plans', workspace.readGrant(), { request, reason })
    })
  }
  workspace.prepare(workspace.recordGrant(), { criterion: 'unknown-criterion' })
  await assert.rejects(workspace.invoke('plan-preview'))
})

test('sessions declared for another delivery dimension are rejected as producer or consumer', async (t) => {
  const workspace = await planWorkspace(t)
  // A different environment cannot open a lab session, so it is covered by the request check.
  const others: Record<string, Delivery> = {
    version: { ...delivery, version: '2.8' },
    profile: { ...delivery, profile: 'expanded' },
    component: { ...delivery, components: { api: 'api-40' } },
    added: { ...delivery, components: { ...delivery.components, web: 'web-12' } },
  }
  for (const [name, at] of Object.entries(others)) {
    const mission = { ...openMission, mapDelivery: at, version: at.version }
    const session = await namedSession(t, workspace.root, 'other-' + name, mission, [otherRisk])
    await t.test(name, async () => {
      const producer = session.identity
      await rejectsWithoutWrites(workspace, 'plan-preview', workspace.recordGrant({ producer }))
      await rejectsWithoutWrites(workspace, 'plans', workspace.readGrant({ producer }))
      const consumer = session.identity
      await rejectsWithoutWrites(workspace, 'plans', workspace.readGrant({ consumer }))
    })
  }
})
