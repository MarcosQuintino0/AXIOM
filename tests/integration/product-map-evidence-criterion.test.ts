import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { ingestKnowledge } from '../../src/context/knowledge/index.js'
import type { Binding, Observation } from '../../src/contracts/product-map.js'
import { read, save } from '../../src/core/persistence/json.js'
import type { RunState } from '../../src/core/types.js'
import { present } from '../support/fixtures.js'
import {
  assertPrivate,
  criterionWorkspace,
  evidenceOf,
  noEvidence,
  proof,
} from '../support/product-map-criterion.js'
import {
  contents,
  delivery,
  knowledgeScope,
  totalResult,
  totalRule,
} from '../support/product-map-evidence.js'

test('the CLI answers a criterion from approved knowledge and its sealed passed proof without writing', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref } = await workspace.record(totalResult(18))
  workspace.grant(scope, [ref])

  const answer = await workspace.query()
  assert.deepEqual(answer, {
    schema: 1,
    status: 'found',
    delivery,
    criterion: 'saved-total',
    revision: 'r1',
    layer: 'backend',
    authority: 'approved',
    knowledge: {
      ...workspace.knowledge.reference,
      asOf: knowledgeScope.asOf,
      revision: workspace.knowledge.view.revision,
    },
    covered: true,
    execution: 'passed',
    inconclusiveAttempts: 0,
    proofs: [proof(scope, ref, 'passed')],
  })
  assertPrivate(answer, workspace.root)

  const before = contents(workspace.root)
  const cli = fileURLToPath(new URL('../../src/cli.mjs', import.meta.url))
  const result = spawnSync(
    process.execPath,
    [cli, '--root', workspace.root, 'product-map', 'criterion', 'map.json', 'request.json'],
    { encoding: 'utf8' },
  )
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), answer)
  assert.deepEqual(await workspace.query(), answer)
  assert.deepEqual(contents(workspace.root), before)
})

test('a sealed functional failure is reported as a failed proof and never as a pass', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref } = await workspace.record(totalResult(19))
  workspace.grant(scope, [ref])

  const answer = await workspace.query()
  assert.equal(answer.authority, 'approved')
  assert.equal(answer.covered, true)
  assert.equal(answer.execution, 'failed')
  assert.deepEqual(answer.proofs, [proof(scope, ref, 'failed')])
})

test('without sealed evidence the criterion is uncovered, not run and has no proofs', async (t) => {
  const workspace = await criterionWorkspace(t)
  const empty = await workspace.query()
  assert.equal(empty.authority, 'approved')
  assert.deepEqual(evidenceOf(empty), noEvidence)

  await workspace.record(totalResult(18))
  assert.deepEqual(evidenceOf(await workspace.query()), noEvidence)
})

test('a technical stop remains inconclusive and is never shown as a pass', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref } = await workspace.record(totalResult(18, { technical: true }))
  workspace.grant(scope, [ref])

  const answer = await workspace.query()
  assert.equal(answer.execution, 'inconclusive')
  assert.equal(answer.covered, false)
  assert.deepEqual(answer.proofs, [])
})

test('an unsealed run or a link without an explicit result receipt never yields a checked proof', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref } = await workspace.record(totalResult(18))
  workspace.grant(scope, [{ ...ref, resultHash: '0'.repeat(64) }])
  await assert.rejects(workspace.query(), /Result receipt mismatch/)
  const { resultHash: _resultHash, ...implicit } = ref
  workspace.grant(scope, [implicit])
  assert.deepEqual(evidenceOf(await workspace.query()), noEvidence)

  const { file, root: folder } = workspace.session
  const state = read<RunState>(file)
  const run = present(state.runs.find(({ id }) => id === ref.run))
  delete run.resultHash
  delete run.finished
  run.status = 'interrupted'
  save(file, state)
  rmSync(join(folder, '.qa', ref.run, 'result.json'))
  workspace.grant(scope, [ref])
  await assert.rejects(workspace.query(), /Result receipt mismatch/)
})

test('external, historical and unrelated observations never become proofs or coverage', async (t) => {
  const workspace = await criterionWorkspace(t)
  const external: Binding = {
    id: 'total-external',
    criterion: 'saved-total',
    revision: 'r1',
    kind: 'automated',
    test: 'Save cart total externally',
    status: 'reviewed',
    reviewer: 'anita',
    testRevision: 'external-1',
  }
  const unrelated: Binding = { ...external, id: 'tax-external', criterion: 'saved-tax' }
  const observe = (binding: string, outcome: Observation['outcome'], at = delivery) => ({
    binding,
    run: binding + '-' + outcome,
    delivery: at,
    testRevision: 'external-1',
    checked: true,
    outcome,
  })
  workspace.map.criteria.push({
    ...workspace.criterion,
    id: 'saved-tax',
    expected: 'Saved tax is 2',
    authority: 'approved',
    reviewer: 'policy owner',
  })
  workspace.map.bindings = [external, unrelated]
  workspace.map.observations = [
    observe(external.id, 'passed'),
    observe(external.id, 'failed', { ...delivery, components: { api: 'api-38' } }),
    observe(unrelated.id, 'failed'),
  ]
  assert.deepEqual(evidenceOf(await workspace.query()), noEvidence)

  const { scope, ref, binding } = await workspace.record(totalResult(18))
  workspace.map.bindings = [binding, external, unrelated]
  workspace.grant(scope, [ref])
  const sealed = await workspace.query()
  assert.equal(sealed.execution, 'passed')
  assert.deepEqual(sealed.proofs, [proof(scope, ref, 'passed')])
  assertPrivate(sealed, workspace.root)
})

test('stale or conflicting authority withholds coverage and execution even with a sealed pass', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref } = await workspace.record(totalResult(18))
  workspace.grant(scope, [ref])

  save(join(workspace.root, 'grant.json'), { ...knowledgeScope, asOf: '2026-07-13' })
  const expired = await workspace.query()
  assert.equal(expired.authority, 'stale')
  assert.deepEqual(evidenceOf(expired), noEvidence)

  save(join(workspace.root, 'grant.json'), knowledgeScope)
  const contrary = {
    ...totalRule,
    id: 'pilot-exception',
    source: 'exceptions',
    text: 'During the pilot the old total is kept',
    claim: { key: 'cart-total', value: 'old total' },
  }
  ingestKnowledge(workspace.root, knowledgeScope, { items: [contrary] })
  const conflict = await workspace.query()
  assert.equal(conflict.authority, 'conflict')
  assert.deepEqual(evidenceOf(conflict), noEvidence)
})

test('a conclusive pass cannot erase the count of interrupted comparisons', async (t) => {
  const workspace = await criterionWorkspace(t)
  const first = await workspace.record(totalResult(18))
  const second = await workspace.record(totalResult(18, { technical: true }))
  workspace.grant(first.scope, [first.ref, second.ref])
  const answer = await workspace.query()
  assert.equal(answer.inconclusiveAttempts, 1)
  assert.equal(answer.execution, 'passed')
  assert.deepEqual(answer.proofs, [proof(first.scope, first.ref, 'passed')])
})
