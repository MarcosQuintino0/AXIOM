import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import {
  ingestKnowledge,
  type KnowledgeItem,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import { storeLocation } from '../../src/context/knowledge/paths.js'
import { read, save } from '../../src/core/persistence/json.js'
import type { RunState } from '../../src/core/types.js'
import { present } from '../support/fixtures.js'
import { contents, delivery, knowledgeScope, totalResult } from '../support/product-map-evidence.js'
import {
  assertPlanPrivate,
  byRisk,
  editRisk,
  emptyListing,
  listed,
  namedSession,
  openMission,
  type PlanListing,
  plannedRisk,
  type PlanPreview,
  type PlanReceipt,
  planWorkspace,
} from '../support/product-map-plans.js'

/** Knowledge outside the criterion's rule and decision that still advances the head revision. */
const unrelatedNote: KnowledgeItem = {
  kind: 'document',
  id: 'pilot-note',
  source: 'exceptions',
  version: delivery.version,
  origin: 'pilot.md',
  line: 2,
  text: 'The pilot keeps its own checklist',
}

test('a planned risk is previewed, recorded and listed for another session without other writes', async (t) => {
  const workspace = await planWorkspace(t)
  const evidence = await workspace.record(totalResult(18))
  workspace.grant(evidence.scope, [evidence.ref])
  const answer = await workspace.query()
  const knowledge = readKnowledge(workspace.root, knowledgeScope)
  const sessions = [workspace.session.root, workspace.consumer.root].map(contents)

  workspace.prepare(workspace.readGrant())
  let before = contents(workspace.root)
  assert.deepEqual(await workspace.invoke<PlanListing>('plans'), emptyListing)
  assert.deepEqual(contents(workspace.root), before, 'listing a store without plans writes')

  workspace.prepare(workspace.recordGrant())
  before = contents(workspace.root)
  const preview = await workspace.invoke<PlanPreview>('plan-preview')
  assert.deepEqual(preview, { schema: 1, status: 'preview', risk: 'R1', token: preview.token })
  assert.ok(typeof preview.token === 'string' && preview.token.length > 0)
  assert.deepEqual(contents(workspace.root), before, 'preview writes')

  const receipt = await workspace.invoke<PlanReceipt>('plan-record', [preview.token])
  assert.deepEqual(Object.keys(receipt).sort(), [
    'key',
    'receipt',
    'recordedAt',
    'schema',
    'status',
  ])
  assert.equal(receipt.schema, 1)
  assert.equal(receipt.status, 'recorded')
  assert.ok(Number.isFinite(Date.parse(receipt.recordedAt)))
  const store = storeLocation(workspace.root, knowledgeScope, false).file
  const outsideStore = ([path]: string[]) => path !== store
  assert.deepEqual(contents(workspace.root).filter(outsideStore), before.filter(outsideStore))

  workspace.prepare(workspace.readGrant())
  before = contents(workspace.root)
  const listing = await workspace.invoke<PlanListing>('plans')
  assert.deepEqual(listing, { ...emptyListing, plans: [listed('R1', receipt)] })
  assert.deepEqual(contents(workspace.root), before, 'listing writes')
  for (const output of [preview, receipt, listing]) assertPlanPrivate(output, workspace.root)

  assert.deepEqual(await workspace.query(), answer, 'a plan changed authority or coverage')
  assert.deepEqual(readKnowledge(workspace.root, knowledgeScope), knowledge)
  assert.deepEqual([workspace.session.root, workspace.consumer.root].map(contents), sessions)
})

test('recording the same plan again returns the original receipt, even after an unrelated head change', async (t) => {
  const workspace = await planWorkspace(t)
  const first = await workspace.planHandoff()
  const preview = await workspace.planPreview()
  assert.deepEqual(await workspace.planRecord(preview.token), first)
  assert.deepEqual(await workspace.planRecord(preview.token), first)

  const revision = readKnowledge(workspace.root, knowledgeScope).revision
  const head = ingestKnowledge(workspace.root, knowledgeScope, { items: [unrelatedNote] })
  assert.ok(head.revision > revision)
  await assert.rejects(workspace.planRecord(preview.token))

  const renewed = await workspace.planPreview()
  assert.notEqual(renewed.token, preview.token)
  assert.deepEqual(await workspace.planRecord(renewed.token), first)
  assert.deepEqual(await workspace.planList(), { ...emptyListing, plans: [listed('R1', first)] })
})

test('plans are listed per risk to any named non-blind consumer, including the producer', async (t) => {
  const workspace = await planWorkspace(t)
  const first = await workspace.planHandoff()
  const second = await workspace.planHandoff({ risk: 'R2' })
  assert.notEqual(first.key, second.key)
  assert.notEqual(first.receipt, second.receipt)

  const expected = { ...emptyListing, plans: [listed('R1', first), listed('R2', second)] }
  const third = await namedSession(t, workspace.root, 'third')
  for (const consumer of [workspace.consumer.identity, workspace.producer, third.identity])
    assert.deepEqual(byRisk(await workspace.planList({ consumer })), expected)
})

test('plans stay scoped to their producer session', async (t) => {
  const workspace = await planWorkspace(t)
  const first = await workspace.planHandoff()
  const other = await namedSession(t, workspace.root, 'other', openMission, [plannedRisk])
  assert.deepEqual(await workspace.planList({ producer: other.identity }), emptyListing)

  const second = await workspace.planHandoff({ producer: other.identity })
  assert.notEqual(second.key, first.key)
  assert.deepEqual(await workspace.planList({ producer: other.identity }), {
    ...emptyListing,
    plans: [listed('R1', second)],
  })
  assert.deepEqual(await workspace.planList(), { ...emptyListing, plans: [listed('R1', first)] })
})

test('a changed or missing risk is stale, conflicts on record and is listed again once restored', async (t) => {
  const workspace = await planWorkspace(t)
  const first = await workspace.planHandoff()
  const file = workspace.session.file

  const restore = editRisk(file, 'R1', () => ({ title: 'Saved total kept after a fresh read' }))
  assert.deepEqual(await workspace.planList(), { ...emptyListing, stale: 1 })
  await assert.rejects(workspace.planHandoff())
  restore()
  assert.deepEqual(await workspace.planList(), { ...emptyListing, plans: [listed('R1', first)] })

  const reinstate = editRisk(file, 'R1', () => undefined)
  assert.deepEqual(await workspace.planList(), { ...emptyListing, stale: 1 })
  await assert.rejects(workspace.planPreview())
  reinstate()
  assert.deepEqual(await workspace.planList(), { ...emptyListing, plans: [listed('R1', first)] })
})

test('a token is bound to its grant and a changed actor conflicts with the recorded plan', async (t) => {
  const workspace = await planWorkspace(t)
  const preview = await workspace.planPreview()
  const other = await workspace.planPreview({ risk: 'R2' })
  const tampered = preview.token.slice(0, -1) + (preview.token.endsWith('0') ? '1' : '0')
  await assert.rejects(workspace.planRecord('not-a-token'))
  await assert.rejects(workspace.planRecord(tampered))
  await assert.rejects(workspace.planRecord(other.token))
  await assert.rejects(workspace.planRecord(preview.token, { actor: 'investigator-3' }))
  assert.deepEqual(await workspace.planList(), emptyListing)

  const first = await workspace.planRecord(preview.token)
  await assert.rejects(workspace.planHandoff({ actor: 'investigator-3' }))
  assert.deepEqual(await workspace.planList(), { ...emptyListing, plans: [listed('R1', first)] })
})

test('plans require current approved authority and are restored with it', async (t) => {
  const workspace = await planWorkspace(t)
  const first = await workspace.planHandoff()
  const scopeFile = join(workspace.root, 'grant.json')

  save(scopeFile, { ...knowledgeScope, asOf: '2026-07-13' })
  assert.equal((await workspace.query()).authority, 'stale')
  await assert.rejects(workspace.planList())
  await assert.rejects(workspace.planPreview())
  save(scopeFile, knowledgeScope)
  assert.deepEqual(await workspace.planList(), { ...emptyListing, plans: [listed('R1', first)] })

  ingestKnowledge(workspace.root, knowledgeScope, { items: [unrelatedNote] })
  ingestKnowledge(workspace.root, knowledgeScope, { items: [], revoked: ['exceptions'] })
  assert.deepEqual(await workspace.planList(), { ...emptyListing, plans: [listed('R1', first)] })

  ingestKnowledge(workspace.root, knowledgeScope, { items: [], revoked: ['reviews'] })
  assert.equal((await workspace.query()).authority, 'stale')
  await assert.rejects(workspace.planList())
  await assert.rejects(workspace.planPreview())
})

test('concurrent record commands on a legacy store return exactly one receipt', async (t) => {
  const workspace = await planWorkspace(t)
  const { token } = await workspace.planPreview()
  const cli = fileURLToPath(new URL('../../src/cli.mjs', import.meta.url))
  const args = [
    cli,
    '--root',
    workspace.root,
    'product-map',
    'plan-record',
    'map.json',
    'request.json',
    'plan-grant.json',
    token,
  ]
  const runs = await Promise.all(
    Array.from({ length: 4 }, () => promisify(execFile)(process.execPath, args)),
  )
  const expected = await workspace.planRecord(token)
  for (const run of runs) assert.deepEqual(JSON.parse(run.stdout), expected)
  assert.deepEqual(await workspace.planList(), { ...emptyListing, plans: [listed('R1', expected)] })
})

test('field order preserves the handoff but duplicate risk IDs withhold it', async (t) => {
  const workspace = await planWorkspace(t)
  const receipt = await workspace.planHandoff()
  const file = workspace.session.file
  const state = read<RunState>(file)
  const risks = present(state.candidates)
  const risk = present(risks.find((row) => row.id === 'R1'))
  save(file, {
    ...state,
    candidates: risks.map((row) => Object.fromEntries(Object.entries(row).reverse())),
  })
  const current = await workspace.planList()
  assert.deepEqual(current, { ...emptyListing, plans: [listed('R1', receipt)] })
  assert.doesNotMatch(JSON.stringify(current), /riskDigest/)
  assert.deepEqual(await workspace.planHandoff(), receipt)
  save(file, { ...state, candidates: [...risks, risk] })
  assert.deepEqual(await workspace.planList(), { ...emptyListing, stale: 1 })
  await assert.rejects(workspace.planPreview(), /ambiguous/)
})
