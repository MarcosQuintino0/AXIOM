import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { recentMissions, recordMission } from '../../src/cli/product/journal.js'
import type { ResolvedProduct } from '../../src/cli/product/types.js'
import { digest } from '../../src/core/shared/hash.js'
import type { Mission, RunContext } from '../../src/core/types.js'

const delivery = {
  organization: 'org-a',
  product: 'shop',
  version: '1.2.0',
  environment: 'staging',
  profile: 'default',
  components: { api: '1.2.0' },
}
const secret = 'Synthetic client secret text'

function setup(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'qa-journal-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const home = join(base, 'home')
  const root = join(base, 'mission')
  const dir = join(root, '.qa')
  mkdirSync(home)
  mkdirSync(dir, { recursive: true })
  const mission: Mission = {
    mode: 'explore',
    prompt: secret,
    version: '1.2.0',
    mapDelivery: delivery,
  }
  const closed = '2026-12-18T10:00:00.000Z'
  const report = {
    id: 'session-1',
    version: '1.2.0',
    closed,
    findings: [{ title: secret }],
    coverage: [1, 2],
  }
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report))
  const state = {
    id: 'session-1',
    missionHash: 'm'.repeat(8),
    opened: closed,
    runs: [],
    events: [],
    hypotheses: [],
    contextCalls: 0,
    closed,
    reportHash: digest(readFileSync(join(dir, 'report.json'))),
  }
  const ctx: RunContext = { state, dir, mission, root, flush: () => undefined }
  const scope = {
    organization: 'org-a',
    product: 'shop',
    version: '1.2.0',
    asOf: closed,
    sources: ['docs'],
    blind: false,
  }
  const profile = {
    id: 'p1',
    workspace: root,
    delivery,
    access: 'record' as const,
    integrations: [],
  }
  const product: ResolvedProduct = { profile, home, root, mission, scope }
  return { ctx, product, home, dir }
}

test('records a sealed close once and lists it without client content', (t) => {
  const { ctx, product, home } = setup(t)
  assert.equal(recordMission(product, ctx).status, 'recorded')
  assert.equal(recordMission(product, ctx).status, 'existing')
  const [entry, ...rest] = recentMissions(product)
  assert.equal(rest.length, 0)
  assert.deepEqual(entry?.counts, { findings: 1, coverage: 2, runs: 0, hypotheses: 0 })
  const journal = join(home, '.qa', 'journal')
  const files = readdirSync(journal)
  assert.equal(files.length, 1)
  assert.ok(!readFileSync(join(journal, files[0] ?? ''), 'utf8').includes(secret))
})

test('stays disabled for read profiles, other deliveries and altered reports', (t) => {
  const { ctx, product, dir } = setup(t)
  const reader = { ...product, profile: { ...product.profile, access: 'read' as const } }
  assert.equal(recordMission(reader, ctx).status, 'disabled')
  const other = {
    ...product,
    profile: { ...product.profile, delivery: { ...delivery, environment: 'prod' } },
  }
  assert.equal(recordMission(other, ctx).status, 'disabled')
  const open = { ...ctx, state: { ...ctx.state } }
  delete open.state.closed
  assert.equal(recordMission(product, open).status, 'disabled')
  writeFileSync(join(dir, 'report.json'), '{}')
  assert.equal(recordMission(product, ctx).status, 'disabled')
  assert.deepEqual(recentMissions(product), [])
})

test('isolates slices and ignores tampered entries', (t) => {
  const { ctx, product, home } = setup(t)
  recordMission(product, ctx)
  const sources = { ...product, scope: { ...product.scope, sources: ['docs', 'tickets'] } }
  assert.deepEqual(recentMissions(sources), [])
  const version = { ...product, scope: { ...product.scope, version: '1.3.0' } }
  assert.deepEqual(recentMissions(version), [])
  const journal = join(home, '.qa', 'journal')
  const name = readdirSync(journal)[0] ?? ''
  const entry = JSON.parse(readFileSync(join(journal, name), 'utf8')) as Record<string, unknown>
  writeFileSync(join(journal, name), JSON.stringify({ ...entry, session: 'other' }))
  assert.deepEqual(recentMissions(product), [])
})

test('refuses a linked journal area', (t) => {
  const { ctx, product, home } = setup(t)
  const outside = mkdtempSync(join(tmpdir(), 'qa-journal-out-'))
  t.after(() => rmSync(outside, { recursive: true, force: true }))
  try {
    symlinkSync(outside, join(home, '.qa'), 'junction')
  } catch {
    t.skip('links unavailable')
    return
  }
  assert.equal(recordMission(product, ctx).status, 'disabled')
  assert.deepEqual(readdirSync(outside), [])
})

test('scan limit keeps the newest receipt even with many older files', (t) => {
  const { ctx, product, home } = setup(t)
  recordMission(product, ctx)
  const dir = join(home, '.qa', 'journal')
  const scope = readdirSync(dir)[0]?.slice(0, 64) ?? ''
  for (let i = 0; i < 1001; i++) {
    writeFileSync(
      join(dir, scope + '-20250101000000000-' + String(i).padStart(64, '0') + '.json'),
      '{}',
    )
  }
  assert.equal(recentMissions(product)[0]?.session, ctx.state.id)
})
