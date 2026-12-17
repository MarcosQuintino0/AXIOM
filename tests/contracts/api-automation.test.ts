import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { digest } from '../../src/core/shared/hash.js'
import { dataAttemptKey } from '../../src/modules/automation/api/data/attempt.js'
import { reconcileCleanup } from '../../src/modules/automation/api/receipts.js'
import { deliveryIdentity } from '../../src/modules/automation/delivery.js'
import { parseScope } from '../../src/modules/automation/review.js'

const entry = fileURLToPath(new URL('../../src/cli.mjs', import.meta.url))
const delivery = {
  organization: 'Example',
  product: 'notices',
  environment: 'lab',
  version: '1',
  profile: 'basic',
  components: { api: 'a1' },
}
function lab(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'api-contract-'))
  const root = join(base, 'input')
  mkdirSync(root)
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }))
  const save = (name: string, value: unknown) =>
    writeFileSync(join(root, name), JSON.stringify(value))
  const command = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, [entry, '--root', root, 'automation', ...args], {
        cwd: root,
        encoding: 'utf8',
        stdio: 'pipe',
      }),
    )
  return { base, root, save, command }
}

test('discovery suggests route equivalents but never borrows coverage or a mismatched delivery', (t) => {
  const { save, command } = lab(t)
  save('open.json', {
    openapi: '3.0.0',
    paths: { '/notices/{id}': { get: { operationId: 'readNotice' } } },
  })
  save('sources.json', {
    schema: 1,
    delivery,
    sources: [
      { kind: 'openapi', id: 'A', path: 'open.json' },
      { kind: 'backend', id: 'B', path: 'missing.ts' },
    ],
  })
  const criteria = [
    {
      id: 'hide',
      revision: '1',
      layer: 'backend',
      operation: 'GET /notices/{notice}',
      module: 'notices',
      area: 'archive',
      authority: 'approved',
      expected: 'Hide old notices',
      source: 'R',
      reviewer: 'review',
      mode: 'automated',
      risk: 'high',
    },
  ]
  const catalog = { schema: 1, delivery, criteria, bindings: [], observations: [] }
  save('map.json', catalog)
  const discover = () => command('api', 'discover', 'sources.json', '--catalog', 'map.json')
  const output = discover()
  assert.equal(output.operations.length, 2)
  assert.deepEqual(output.operations[0].possibleAliases, ['GET /notices/{notice}'])
  assert.deepEqual(output.operations[0].criteria, [])
  assert.equal(output.operations[1].criteria[0].action, 'review-gap')
  assert.equal(output.operations[1].missingFromInventory, true)
  assert.deepEqual(output.unavailable, ['B'])
  save('map.json', { ...catalog, delivery: { ...delivery, version: '2' } })
  assert.throws(discover, /delivery differ/)
})

test('API workflow starts with independent analysis and an empty campaign cannot certify quality', (t) => {
  const { command, save } = lab(t)
  const missionInput = {
    schemaVersion: 1,
    mission: {
      id: 'agenda',
      objective: 'Schedule appointment',
      environment: 'local',
      operations: ['create'],
      sources: [{ id: 'R', kind: 'approved_rule', reference: 'AC@2' }],
      actors: { planner: 'a', critic: 'b', author: 'c', reviewer: 'd', owner: 'e' },
      startedAt: '2026-12-16T12:00:00.000Z',
      budget: { maxEvents: 30, maxWorkUnits: 60, maxElapsedMs: 3600000, maxReturnsPerStageItem: 2 },
    },
    events: [],
  }
  save('mission.json', missionInput)
  const historical = command('api', 'workflow', 'mission.json')
  assert.equal(historical.next.action, 'collect_analyses')
  assert.equal(historical.observedAt, missionInput.mission.startedAt)
  const oldInput = {
    ...missionInput,
    mission: { ...missionInput.mission, startedAt: '2000-01-01T00:00:00.000Z' },
  }
  save('old.json', oldInput)
  const observation = command('api', 'workflow', 'old.json', '--now')
  save('snapshot.json', { ...oldInput, asOf: observation.observedAt })
  const live = command('api', 'workflow', 'old.json', '--previous', 'snapshot.json', '--now')
  assert.equal(live.continuity.matched, true)
  assert.ok(live.observedAt >= observation.observedAt)
  save('pilot.json', {
    schemaVersion: 1,
    samples: [
      {
        tranche: 'development',
        track: 'open',
        version: 'v1',
        flow: 'pilot',
        manifest: 'manifest:pilot/v1',
        metrics: [],
      },
    ],
  })
  const sample = command('api', 'metrics', 'pilot.json').samples[0]
  assert.equal(sample.status, 'pending')
  assert.equal(sample.metrics.length, 51)
  assert.equal(sample.pending.length, 51)
})

test('--with-data installs the API 1.4.0 lifecycle and runner phase without a CLI dependency', (t) => {
  const { command, base } = lab(t)
  const workspace = join(base, 'suites')
  command('project', 'init', workspace)
  command('project', 'create', workspace, 'api', 'notices-api', 'notices', '--with-data')
  const cwd = join(workspace, 'notices-api')
  const manifest = JSON.parse(readFileSync(join(cwd, 'tools/manifest.json'), 'utf8'))
  assert.equal(manifest.profile, 'api')
  assert.equal(manifest.version, '1.4.0')
  const moduleText = [
    "import assert from 'node:assert/strict'",
    "import * as api from './tools/core/api-data-index.ts'",
    "import { phases } from './tools/core/api-capture-model.ts'",
    "for (const name of ['prepareData', 'openDataJournal', 'observeCleanup', 'recoverData']) assert.equal(typeof api[name], 'function')",
    "assert.deepEqual(phases, ['preparation', 'transport', 'readback', 'runner', 'cleanup'])",
  ].join('\n')
  execFileSync(process.execPath, ['--input-type=module', '-e', moduleText], {
    cwd,
  })
  assert.throws(
    () => command('project', 'create', workspace, 'playwright', 'site', 'notices', '--with-data'),
    /API projects only/,
  )
})

test('mandatory write attempts require final reviewed receipts from the same delivery', async (t) => {
  const { root, save, command } = lab(t)
  const scope = {
    delivery,
    required: [
      { id: 'C', revision: '1', layer: 'backend', binding: 'T', testRevision: 's', runs: ['r'] },
    ],
  }
  const plan = parseScope(scope)
  const attempt = dataAttemptKey({
    delivery: deliveryIdentity(delivery).token,
    testRevision: 's',
    caseId: 'C',
    run: 'r',
  })
  const origins = [{ binding: 'T', testRevision: 's', run: 'r', caseId: 'C', project: 'suite' }]
  const verify = (data: unknown) => reconcileCleanup(root, plan, data, origins)
  const entry = {
    schema: 1,
    identity: { mission: 'm', suite: 'suite', case: 'C', attempt, worker: 'w' },
    area: 'a',
    target: 'lab',
    reservation: 'c8aa7412-fc8a-4b84-91e6-d4c28e31a923',
    resources: [{ key: 'item', id: '1', reference: 'owned', stage: 'undone' }],
    state: 'clean',
    reason: null,
    recovered: false,
    settlement: 'e1',
    observation: 'e2',
    abandonment: null,
  }
  const link = {
    caseId: 'C',
    attempt,
    criterion: 'C',
    revision: '1',
    binding: 'T',
    testRevision: 's',
    run: 'r',
    receipt: 'receipt.json',
    sha256: digest(JSON.stringify(entry)),
  }
  const index = {
    schema: 1,
    delivery,
    mission: 'm',
    suite: 'suite',
    target: 'lab',
    reviewer: 'review',
    links: [link],
  }
  save('receipt.json', entry)
  assert.equal((await verify(index)).checked, 1)
  const criterion = scope.required[0]
  const origin = origins[0]
  assert.ok(criterion && origin)
  const mixed = parseScope({
    delivery,
    required: [
      { ...criterion, dataMode: 'write' },
      { ...criterion, id: 'C2', binding: 'T2', dataMode: 'write' },
      { ...criterion, id: 'C3', binding: 'T3', dataMode: 'read' },
    ],
  })
  const capture = [
    origin,
    { ...origin, binding: 'T2' },
    { ...origin, binding: 'T3', caseId: 'read' },
  ]
  const second = { ...link, criterion: 'C2', binding: 'T2' }
  const checkMixed = (other: unknown) =>
    reconcileCleanup(root, mixed, { ...index, links: [link, other] }, capture)
  assert.partialDeepStrictEqual(await checkMixed(second), { checked: 1, bindings: 2 })
  await assert.rejects(checkMixed({ ...second, receipt: 'another.json' }), /one native attempt/)
  await assert.rejects(
    reconcileCleanup(root, mixed, { ...index, links: [link, second] }, capture.slice(0, 2)),
    /Missing attempts/,
  )
  await assert.rejects(reconcileCleanup(root, mixed, index, capture))

  for (const invalid of [
    { ...index, links: [] },
    { ...index, links: [link, link] },
    { ...index, links: [{ ...link, caseId: 'z' }] },
    { ...index, mission: 'other' },
    { ...index, delivery: { ...delivery, profile: 'other' } },
  ])
    await assert.rejects(verify(invalid))
  const pending = { ...entry, state: 'pending' }
  save('receipt.json', pending)
  await assert.rejects(verify(index), /hash mismatch/)
  await assert.rejects(
    verify({
      ...index,
      links: [{ ...link, sha256: digest(JSON.stringify(pending)) }],
    }),
    /Unresolved/,
  )
  save('scope.json', scope)
  assert.throws(() => command('api', 'gate', 'catalog.json', 'scope.json'), /pinned control/)
})

test('capture pairs the original frozen plan with a separate report without letting the report fill a gap', (t) => {
  const { save, command } = lab(t)
  const scope = {
    organization: 'org',
    product: 'notices',
    project: 'api-notices',
    profile: 'api',
    environment: 'local',
    testRevision: 's1',
  }
  const identity = { schema: 1, scope, delivery: 'del-1' }
  const expected = [{ run: 'R', caseId: 'C1', retry: 0, repeat: 0 }]
  const report = { ...identity, run: 'R', status: 'passed', globalError: false, attempts: [] }
  save('frozen.json', { ...identity, expected })
  save('report.json', report)
  const read = () => command('api', 'capture', 'frozen.json', '--report', 'report.json')
  const pending = read()
  assert.deepEqual(pending.batch.expected, expected)
  assert.deepEqual(pending.batch.traces, [])
  assert.equal(pending.promotion, 'manual-review')
  save('report.json', { ...report, delivery: 'other' })
  assert.throws(read, /report identity/)
  save('frozen.json', { ...identity, expected, report })
  assert.throws(read, /separate frozen capture plan/)
})
