import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import type { ExperimentResult } from '../../src/contracts/planning.js'
import type { Delivery } from '../../src/contracts/product-map.js'
import { read, save } from '../../src/core/persistence/json.js'
import { present } from '../support/fixtures.js'
import {
  assertPrivate,
  type CriterionAnswer,
  criterionWorkspace,
  evidenceOf,
  noEvidence,
  proof,
} from '../support/product-map-criterion.js'
import {
  contents,
  delivery,
  sessionFixture,
  temporary,
  testPlan,
  totalResult,
} from '../support/product-map-evidence.js'

type Workspace = Awaited<ReturnType<typeof criterionWorkspace>>

/** Deliveries that differ from the current one in exactly one non-identity dimension. */
const otherDeliveries = {
  version: { ...delivery, version: '2.8' },
  environment: { ...delivery, environment: 'staging' },
  profile: { ...delivery, profile: 'expanded' },
  component: { ...delivery, components: { api: 'api-40' } },
  added: { ...delivery, components: { ...delivery.components, web: 'web-12' } },
} satisfies Record<string, Delivery>

/**
 * Seal a run in a separate QA session whose mission declares `at`, and return a distinct
 * reviewed binding plus the map session entry that grants exactly that run.
 */
async function otherSession(
  t: TestContext,
  workspace: Workspace,
  name: string,
  at: Delivery,
  response: ExperimentResult = totalResult(18),
) {
  const mission = { mapDelivery: at, version: at.version, environment: at.environment }
  const folder = await sessionFixture(t, mission, join(workspace.root, name))
  const { scope, ref, binding } = await folder.run(testPlan, [2], response)
  const id = 'total-' + name
  const entry = (declared?: Delivery) => ({
    path: name,
    session: scope.session,
    missionHash: scope.missionHash,
    links: [{ ...ref, binding: id }],
    ...(declared && { delivery: declared }),
  })
  return { binding: { ...binding, id }, entry }
}

test('a sealed pass from a session declared for another delivery dimension is never evidence', async (t) => {
  const workspace = await criterionWorkspace(t)
  for (const [name, at] of Object.entries(otherDeliveries)) {
    const other = await otherSession(
      t,
      workspace,
      'other-' + name,
      name === 'environment' ? delivery : at,
    )
    workspace.map.bindings = [other.binding]
    workspace.map.sessions = [other.entry(at)]
    const answer = await workspace.query()
    assert.equal(answer.status, 'found', name)
    assert.equal(answer.authority, 'approved', name)
    assert.deepEqual(answer.delivery, delivery, name)
    assert.deepEqual(evidenceOf(answer), noEvidence, name)
    assertPrivate(answer, workspace.root)
  }
})

test('a session declared for another organization or product is rejected', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref } = await workspace.record(totalResult(18))
  for (const declared of [
    { ...delivery, organization: 'south' },
    { ...delivery, product: 'billing' },
  ]) {
    workspace.grant(scope, [ref])
    const [entry] = workspace.map.sessions
    workspace.map.sessions = [{ ...present(entry), delivery: declared }]
    await assert.rejects(workspace.query(), /different product/, JSON.stringify(declared))
  }
})

test('only the current delivery contributes proofs when sessions for several deliveries are granted', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref, binding } = await workspace.record(totalResult(18))
  workspace.grant(scope, [ref])
  const current = present(workspace.map.sessions[0])
  const older = await otherSession(t, workspace, 'older', otherDeliveries.version, totalResult(19))
  const staging = await otherSession(t, workspace, 'staging', delivery)
  workspace.map.bindings = [binding, older.binding, staging.binding]
  workspace.map.sessions = [
    current,
    older.entry(otherDeliveries.version),
    { ...staging.entry(otherDeliveries.environment), path: 'must-not-be-read' },
  ]

  const answer = await workspace.query()
  assert.equal(answer.authority, 'approved')
  assert.equal(answer.covered, true)
  assert.equal(answer.execution, 'passed')
  assert.deepEqual(answer.proofs, [proof(scope, ref, 'passed')])
  assertPrivate(answer, workspace.root)
})

test('a session granted only for another criterion is excluded without being opened', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref, binding } = await workspace.record(totalResult(18))
  workspace.grant(scope, [ref])
  const current = present(workspace.map.sessions[0])
  workspace.map.criteria.push({
    ...workspace.criterion,
    id: 'saved-tax',
    expected: 'Saved tax is 2',
    authority: 'approved',
    reviewer: 'policy owner',
  })
  const tax = { ...binding, id: 'tax-v1', criterion: 'saved-tax' }
  workspace.map.bindings = [binding, tax]
  workspace.map.sessions = [
    current,
    {
      path: 'absent-session',
      session: 'absent',
      missionHash: 'f'.repeat(64),
      links: [{ ...ref, binding: tax.id }],
    },
  ]

  const answer = await workspace.query()
  assert.equal(answer.criterion, 'saved-total')
  assert.equal(answer.execution, 'passed')
  assert.deepEqual(answer.proofs, [proof(scope, ref, 'passed')])
  assertPrivate(answer, workspace.root)
})

test('a grant that claims the current delivery for a session sealed under another one throws', async (t) => {
  const workspace = await criterionWorkspace(t)
  for (const name of ['version', 'profile', 'component'] as const) {
    const at = otherDeliveries[name]
    const other = await otherSession(t, workspace, 'claimed-' + name, at)
    workspace.map.bindings = [other.binding]
    for (const declared of [undefined, delivery]) {
      workspace.map.sessions = [other.entry(declared)]
      await assert.rejects(workspace.query(), /Mission delivery mismatch/, name)
    }
  }
})

test('checked runs that disagree for the same binding are unstable, never a pass', async (t) => {
  const workspace = await criterionWorkspace(t)
  const first = await workspace.record(totalResult(18))
  const second = await workspace.record(totalResult(19))
  assert.equal(first.binding.testRevision, second.binding.testRevision)
  workspace.grant(second.scope, [first.ref, second.ref])

  const answer = await workspace.query()
  assert.equal(answer.authority, 'approved')
  assert.equal(answer.covered, true)
  assert.equal(answer.execution, 'unstable')
  assert.deepEqual(answer.proofs, [
    proof(first.scope, first.ref, 'passed'),
    proof(second.scope, second.ref, 'failed'),
  ])
  assertPrivate(answer, workspace.root)
})

test('a sealed pass gives no evidence for another revision, an unreviewed binding, a manual criterion or candidate authority', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref, binding } = await workspace.record(totalResult(18))
  workspace.grant(scope, [ref])
  const baseline = await workspace.query()
  assert.equal(baseline.execution, 'passed')

  const variations: [string, () => void, string][] = [
    ['revision', () => (workspace.map.bindings = [{ ...binding, revision: 'r0' }]), 'approved'],
    ['rejected', () => (workspace.map.bindings = [{ ...binding, status: 'rejected' }]), 'approved'],
    ['declared', () => (workspace.map.bindings = [{ ...binding, status: 'declared' }]), 'approved'],
    [
      'manual',
      () => (workspace.map.criteria = [{ ...workspace.criterion, mode: 'manual' }]),
      'approved',
    ],
    [
      'candidate',
      () => {
        const [reference] = workspace.map.knowledge?.references as Record<string, unknown>[]
        workspace.map.knowledge = {
          scopeFile: 'grant.json',
          references: [{ ...reference, decision: workspace.knowledge.guide.id }],
        }
      },
      'candidate',
    ],
  ]
  for (const [name, change, authority] of variations) {
    const knowledge = workspace.map.knowledge
    change()
    const answer = await workspace.query()
    assert.equal(answer.status, 'found', name)
    assert.equal(answer.authority, authority, name)
    assert.deepEqual(evidenceOf(answer), noEvidence, name)
    workspace.map.bindings = [binding]
    workspace.map.criteria = [workspace.criterion]
    workspace.map.knowledge = knowledge
  }
  assert.deepEqual(await workspace.query(), baseline)
})

test('live inventory drift through an alias grant withholds coverage and execution', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref } = await workspace.record(totalResult(18))
  workspace.grant(scope, [ref])
  const docs = temporary(t, 'product-map-docs-')
  writeFileSync(join(docs, 'policy.md'), '# Saved totals are kept')
  const grant = 'docs=' + docs
  const sources = [
    { id: 'policy', kind: 'document', path: 'policy.md', module: 'Cart', root: 'docs' },
  ]
  save(join(workspace.root, 'files.json'), { schema: 1, delivery, sources })
  const scan = await main<{ directory: string }>(workspace.root, [
    'product-map',
    'scan',
    'files.json',
    grant,
  ])
  const { inventory } = read<{ inventory: unknown }>(join(scan.directory, 'draft.json'))
  save(join(workspace.root, 'map.json'), { ...workspace.map, inventory })
  save(join(workspace.root, 'request.json'), workspace.request)
  const query = (...grants: string[]) =>
    main<CriterionAnswer>(workspace.root, [
      'product-map',
      'criterion',
      'map.json',
      'request.json',
      ...grants,
    ])

  const initial = contents(workspace.root)
  const unchanged = await query(grant)
  assert.deepEqual(contents(workspace.root), initial)
  assert.equal(unchanged.authority, 'approved')
  assert.equal(unchanged.execution, 'passed')
  assert.deepEqual(unchanged.proofs, [proof(scope, ref, 'passed')])
  assertPrivate(unchanged, workspace.root)
  assertPrivate(unchanged, docs)
  await assert.rejects(query(), /grant/)

  writeFileSync(join(docs, 'policy.md'), '# Saved totals are recalculated')
  const changed = contents(docs)
  const drifted = await query(grant)
  assert.deepEqual(contents(workspace.root), initial)
  assert.deepEqual(contents(docs), changed)
  assert.equal(drifted.status, 'found')
  assert.equal(drifted.authority, 'stale')
  assert.deepEqual(evidenceOf(drifted), noEvidence)
  assertPrivate(drifted, workspace.root)
  assertPrivate(drifted, docs)
})
