import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'

import { automationCommand } from '../../src/modules/automation/index.js'
import type { publishApiMap } from '../../src/modules/automation/maintenance/map/index.js'
import type { ApiMap } from '../../src/modules/automation/maintenance/map/model.js'
import { OPERATION } from '../support/maintenance-fixtures.js'
import { mapWorkspace } from '../support/maintenance-map.js'

type Published = Awaited<ReturnType<typeof publishApiMap>>

const listing = (root: string) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .sort()

test('publishes the same map twice in new snapshots without touching the suite', async (t) => {
  const { root, path } = mapWorkspace(t)
  const suite = listing(join(root, 'suite'))
  const run = async () => (await automationCommand(root, ['maintenance', 'map', path])) as Published
  const first = await run()
  const second = await run()
  assert.notEqual(first.directory, second.directory)
  assert.equal(first.fingerprint, second.fingerprint)
  assert.deepEqual(first.files, ['mapa-api.json', 'mapa-api.html'])
  for (const file of first.files)
    assert.equal(
      readFileSync(join(first.directory, file), 'utf8'),
      readFileSync(join(second.directory, file), 'utf8'),
    )
  assert.ok(relative(root, first.directory).startsWith('.qa'))
  assert.deepEqual(listing(join(root, 'suite')), suite)
  const text = readFileSync(join(first.directory, 'mapa-api.json'), 'utf8')
  assert.ok(!text.includes(root) && !text.includes(root.replaceAll('\\', '\\\\')))
  assert.doesNotMatch(text, /cancelada|r-1/u)
  const map = JSON.parse(text) as ApiMap
  assert.deepEqual(
    map.operations.map(({ endpoint }) => endpoint),
    // The inventory spelling is kept; the requirement file writes {id}.
    ['GET /reservas', OPERATION.replace('{id}', '{reservaId}')],
  )
  const [list, cancel] = map.operations
  assert.equal(list?.rules.length, 0)
  assert.equal(list?.inInventory, true)
  assert.equal(cancel?.official[0]?.authority, 'approved')
  const node = cancel?.rules[0]?.cases[0]?.steps[0]?.requirements[0]
  assert.deepEqual(
    [node?.proof.state, node?.approval, node?.testReview],
    ['proven', 'approved', 'reviewed-in-map'],
  )
  assert.equal(first.summary.operationsWithoutRule, 1)
  assert.equal(first.summary.proofs.proven, 1)
})

test('publishes without an inventory and says so', async (t) => {
  const { root, request } = mapWorkspace(t)
  const path = request({})
  const result = (await automationCommand(root, ['maintenance', 'map', path])) as Published
  const text = readFileSync(join(result.directory, 'mapa-api.json'), 'utf8')
  assert.match(text, /Sem inventário/u)
  assert.equal(result.summary.operations, 1)
  assert.equal(result.summary.operationsInInventory, 0)
})
