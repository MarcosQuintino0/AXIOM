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

  const variations: Record<string, unknown>[] = [
    { note: 'extra field' },
    { schema: 2 },
    { blind: true },
    { blind: undefined },
    { delivery: undefined },
    { criterion: '' },
    { revision: 'r2' },
    { scopeFile: 'other.json' },
    { scopeFile: '../grant.json' },
    { delivery: { ...delivery, components: { api: 'api-40' } } },
    { delivery: { ...delivery, components: { ...delivery.components, web: 'web-12' } } },
    { delivery: { ...delivery, profile: 'expanded' } },
    { delivery: { ...delivery, environment: 'staging' } },
    { delivery: { ...delivery, organization: 'south' } },
    { delivery: { ...delivery, product: 'other' } },
    { delivery: { ...delivery, version: '4.0' } },
  ]
  for (const change of variations)
    await assert.rejects(workspace.query(change), JSON.stringify(change))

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
  await assert.rejects(workspace.query({ scopeFile: 'other.json' }), 'missing scope')

  workspace.map.knowledge = undefined
  await assert.rejects(workspace.query(), /Knowledge configuration/)
})

/** Every file except the request, which each variation rewrites before the query. */
function outputs(root: string) {
  return contents(root).filter(([path]) => !/[\\/]request\.json$/.test(String(path)))
}
