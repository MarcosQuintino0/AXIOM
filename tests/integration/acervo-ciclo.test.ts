import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { readKnowledge } from '../../src/context/knowledge/index.js'
import { read } from '../../src/core/persistence/json.js'
import type { RunState } from '../../src/core/types.js'
import { contents, knowledgeScope } from '../support/product-map-evidence.js'
import {
  assertPlanPrivate,
  emptyListing,
  listed,
  planWorkspace,
} from '../support/product-map-plans.js'

/** Withdraw the operator authorization of a session mission; returns a byte-exact restore. */
function revoke(folder: string) {
  const file = join(folder, 'mission.json')
  const original = readFileSync(file)
  const mission = JSON.parse(original.toString('utf8')) as Record<string, unknown>
  writeFileSync(file, JSON.stringify({ ...mission, authorized: false }, null, 2))
  return () => writeFileSync(file, original)
}

test('a risk handed off to an independent session follows the current origin and authorization, never copying a verdict', async (t) => {
  const workspace = await planWorkspace(t)
  const consumerState = join(workspace.consumer.root, '.qa', 'state.json')
  const consumerBefore = read<RunState>(consumerState)
  const answer = await workspace.query()

  // Mission 1 records the planned risk with an explicit record grant.
  const receipt = await workspace.planHandoff()
  const knowledge = readKnowledge(workspace.root, knowledgeScope)

  // Mission 2, without the original conversation, lists and sees only the reference.
  const handed = { ...emptyListing, plans: [listed('R1', receipt)] }
  const listing = await workspace.planList()
  assert.deepEqual(listing, handed)
  assertPlanPrivate(listing, workspace.root)
  for (const plan of listing.plans)
    assert.deepEqual(Object.keys(plan).sort(), ['key', 'receipt', 'recordedAt', 'risk'])

  // The handoff neither copies risks or verdicts into the consumer nor grants coverage credit.
  assert.deepEqual(read<RunState>(consumerState), consumerBefore)
  assert.deepEqual(await workspace.query(), answer, 'the handoff changed authority or coverage')

  // Revoking the consumer after the handoff withholds the listing without writing anything.
  const before = contents(workspace.root)
  const restoreConsumer = revoke(workspace.consumer.root)
  await assert.rejects(workspace.planList(), /authorized=true/)
  restoreConsumer()
  assert.deepEqual(contents(workspace.root), before, 'a revoked read wrote')

  // Revoking the producer blocks both preview and a previously prepared write, also without writes.
  const { token } = await workspace.planPreview({ risk: 'R2' })
  const prepared = contents(workspace.root)
  const restoreProducer = revoke(workspace.session.root)
  await assert.rejects(workspace.invoke('plan-preview'), /authorized=true/)
  await assert.rejects(workspace.invoke('plan-record', [token]), /authorized=true/)
  restoreProducer()
  assert.deepEqual(contents(workspace.root), prepared, 'a revoked producer wrote')

  // Restored authorization shows the same single receipt: no duplicate or new credit appeared.
  assert.deepEqual(await workspace.planList(), handed)
  assert.deepEqual(await workspace.planHandoff(), receipt)
  assert.deepEqual(readKnowledge(workspace.root, knowledgeScope), knowledge)
  assert.deepEqual(await workspace.query(), answer)
  assert.deepEqual(read<RunState>(consumerState), consumerBefore)
})
