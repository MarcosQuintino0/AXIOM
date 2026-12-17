import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'

import { main } from '../../src/cli.js'
import { ingestKnowledge } from '../../src/context/knowledge/index.js'
import { save } from '../../src/core/persistence/json.js'
import { criterionWorkspace } from '../support/product-map-criterion.js'
import { contents, delivery, knowledgeScope, totalResult } from '../support/product-map-evidence.js'

const unavailable = { schema: 1, status: 'unavailable' }

test('a missing criterion, an absent knowledge reference or an unavailable rule reveal nothing', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref } = await workspace.record(totalResult(18))
  workspace.grant(scope, [ref])

  assert.deepEqual(await workspace.query({ criterion: 'missing-row' }), unavailable)
  assert.deepEqual(await workspace.query({ criterion: 'missing-row', revision: 'r9' }), unavailable)

  const references = workspace.map.knowledge?.references
  workspace.map.knowledge = { scopeFile: 'grant.json', references: [] }
  assert.deepEqual(await workspace.query(), unavailable)
  workspace.map.knowledge = { scopeFile: 'grant.json', references }

  ingestKnowledge(workspace.root, knowledgeScope, { items: [], revoked: ['guide'] })
  assert.deepEqual(await workspace.query(), unavailable)
  assert.deepEqual(await workspace.query({ revision: 'other' }), unavailable)
})

test('malformed, blind or differently scoped requests are rejected without writing', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref } = await workspace.record(totalResult(18))
  workspace.grant(scope, [ref])
  save(join(workspace.root, 'other.json'), knowledgeScope)
  await workspace.query()
  const before = outputs(workspace.root)

  const variations: [Record<string, unknown>, RegExp][] = [
    [{ note: 'extra field' }, /Unexpected field/],
    [{ schema: 2 }, /request schema/],
    [{ blind: true }, /Blind or unspecified/],
    [{ blind: undefined }, /Blind or unspecified/],
    [{ delivery: undefined }, /Expected a JSON object/],
    [{ criterion: '' }, /bounded nonempty/],
    [{ revision: 'r2' }, /Criterion revision mismatch/],
    [{ scopeFile: 'other.json' }, /Knowledge scope file mismatch/],
    [{ scopeFile: '../grant.json' }, /Knowledge scope file mismatch/],
    [{ delivery: { ...delivery, components: { api: 'api-40' } } }, /Request delivery mismatch/],
    [
      { delivery: { ...delivery, components: { ...delivery.components, web: 'web-12' } } },
      /Request delivery mismatch/,
    ],
    [{ delivery: { ...delivery, profile: 'expanded' } }, /Request delivery mismatch/],
    [{ delivery: { ...delivery, environment: 'staging' } }, /Request delivery mismatch/],
    [{ delivery: { ...delivery, organization: 'south' } }, /Request delivery mismatch/],
    [{ delivery: { ...delivery, product: 'other' } }, /Request delivery mismatch/],
    [{ delivery: { ...delivery, version: '4.0' } }, /Request delivery mismatch/],
  ]
  for (const [change, reason] of variations)
    await assert.rejects(workspace.query(change), reason, JSON.stringify(change))

  await assert.rejects(
    main(workspace.root, ['product-map', 'criterion', 'map.json']),
    /Expected product-map criterion/,
  )
  assert.deepEqual(outputs(workspace.root), before)
})

test('a map without a knowledge grant or with a blind grant cannot answer', async (t) => {
  const workspace = await criterionWorkspace(t)
  const { scope, ref } = await workspace.record(totalResult(18))
  workspace.grant(scope, [ref])
  await workspace.query()

  save(join(workspace.root, 'grant.json'), { ...knowledgeScope, blind: true })
  await assert.rejects(workspace.query(), /Blind or unspecified/)
  save(join(workspace.root, 'grant.json'), knowledgeScope)

  workspace.map.knowledge = { scopeFile: 'other.json', references: [] }
  await assert.rejects(workspace.query({ scopeFile: 'other.json' }), { code: 'ENOENT' })

  workspace.map.knowledge = undefined
  await assert.rejects(workspace.query(), /Knowledge configuration/)
})

/** Every file except the request, which each variation rewrites before the query. */
function outputs(root: string) {
  return contents(root).filter(([path]) => !/[\\/]request\.json$/.test(String(path)))
}
