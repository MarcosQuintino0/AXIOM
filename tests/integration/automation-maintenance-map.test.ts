import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'

import type { AccessPlan } from '../../src/modules/automation/access/index.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import type { publishApiMap } from '../../src/modules/automation/maintenance/map/index.js'
import type { ApiMap } from '../../src/modules/automation/maintenance/map/model.js'
import type { CandidatesReport } from '../../src/modules/automation/risk/candidates/index.js'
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

test('links the saved identifiers of both planning commands to a proof in the map', async (t) => {
  const { root, save, request } = mapWorkspace(t)
  const endpoint = OPERATION
  const fields = save('qa/campos.json', {
    schema: 1,
    operations: [
      {
        id: 'cancelar',
        endpoint,
        fields: [
          {
            location: 'body',
            name: 'motivo',
            type: 'string',
            required: true,
            nullable: false,
            sources: [{ origin: 'contract', source: 'openapi.json' }],
          },
        ],
      },
    ],
  })
  const access = save('qa/acesso.json', {
    schema: 1,
    revision: '1',
    operations: [
      {
        id: 'cancelar',
        endpoint,
        effect: 'write',
        credentials: 'header',
        csrf: 'no',
        ownerships: ['other'],
      },
    ],
    profiles: [{ id: 'cliente' }],
    sessions: ['valid'],
    decisions: [],
  })
  const candidates = (await automationCommand(root, [
    'risk',
    'candidates',
    fields,
  ])) as CandidatesReport
  const plan = (await automationCommand(root, ['access', 'plan', access])) as AccessPlan
  assert.equal(plan.counts.missing, 1)
  const item = candidates.candidates.find(({ technique }) => technique === 'omission')
  assert.ok(item)
  const { id, definition } = item
  const links = [{ kind: 'field', id, definition, requirement: 'RES-01-A' }]
  const coverage = save('qa/cobertura.json', { schema: 1, fields, access, links })
  const path = request({ inventory: 'qa/fontes.json', coverage })
  const result = (await automationCommand(root, ['maintenance', 'map', path])) as Published
  const text = readFileSync(join(result.directory, 'mapa-api.json'), 'utf8')
  const map = JSON.parse(text) as ApiMap
  assert.deepEqual(
    [map.coverage?.counts.fields?.proven, map.coverage?.counts.access?.undecided],
    [1, 1],
  )
  assert.deepEqual(result.summary.presence, { confirmed: 2, candidate: 0, unknown: 0 })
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
