import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { main } from '../../src/cli.js'
import { digest, save, withRun } from '../../src/core/store.js'
import type { RunContext } from '../../src/core/types.js'
import { intelligence } from '../../src/modules/intelligence.js'
import { auditLibrary, recall, remember } from '../../src/modules/library.js'
import { cost } from '../../src/modules/metrics.js'
import { review } from '../../src/modules/review.js'
import { present, record } from '../support/fixtures.js'

const project = 'synthetic-library'
const decision = {
  finding: 'F1',
  verdict: 'confirmed',
  reason: 'Synthetic reason observed twice',
  reviewer: 'Independent synthetic reviewer',
  reproduction: 'Synthetic checklist replay',
}
const rule = {
  finding: 'F1',
  rule: 'Synthetic totals include every listed fee',
  applies: 'Synthetic checkout total',
  source: 'Synthetic acceptance note',
  version: 'v1',
  expires: '2090-01-01',
}
const sealedFiles = [
  'E1/plan.json',
  'E1/result.json',
  'E2/plan.json',
  'E2/result.json',
  'E3/result.json',
  'E3/plan.json',
]

function missionFor(extras: Record<string, unknown> = {}) {
  return {
    project,
    version: 'v1',
    mode: 'explore',
    prompt: 'Synthetic library check',
    url: 'http://127.0.0.1:3000',
    environment: 'lab',
    authorized: true,
    ...extras,
  }
}

function sealRun(ctx: RunContext, id: string, marker: string) {
  mkdirSync(join(ctx.dir, id))
  const plan = join(ctx.dir, id, 'plan.json')
  const result = join(ctx.dir, id, 'result.json')
  save(plan, { steps: [{ action: 'assert', operator: 'equals', expected: 12 }], marker })
  save(result, { status: 'failed', error: { action: 'assert', step: 1 }, marker })
  return {
    id,
    status: 'failed',
    steps: 1,
    planHash: digest(readFileSync(plan)),
    resultHash: digest(readFileSync(result)),
  }
}

/** A closed synthetic session whose finding cites a run and its replay. */
async function session(t: TestContext, replayOf = 'E1') {
  const parent = await mkdtemp(join(await realpath(tmpdir()), 'qa-library-integrity-'))
  const configured = process.env.QA_MEMORY_DIR
  process.env.QA_MEMORY_DIR = join(parent, 'library')
  t.after(async () => {
    if (configured === undefined) delete process.env.QA_MEMORY_DIR
    else process.env.QA_MEMORY_DIR = configured
    await rm(parent, { recursive: true, force: true, maxRetries: 3 })
  })
  const root = join(parent, 'origin')
  await mkdir(root)
  save(join(root, 'mission.json'), missionFor())
  await withRun(root, 'setup', (ctx) => {
    const runs = [
      sealRun(ctx, 'E3', 'synthetic-preparation'),
      sealRun(ctx, 'E1', 'synthetic-plan-marker'),
      { ...sealRun(ctx, 'E2', 'synthetic-replay-marker'), replayOf },
    ]
    const file = join(ctx.dir, 'report.json')
    save(file, {
      schema: 1,
      id: ctx.state.id,
      version: 'v1',
      runs,
      findings: [
        {
          id: 'F1',
          title: 'Synthetic finding title',
          steps: 'Prepare with E3 and open the synthetic total',
          observed: 'Product message E404',
          impact: 'Synthetic impact',
          run: 'E1',
          replay: 'E2',
        },
      ],
    })
    ctx.state.closed = new Date().toISOString()
    ctx.state.reportHash = digest(readFileSync(file))
  })
  const call = <T>(action: (ctx: RunContext) => T) => withRun(root, 'library', action)
  return {
    parent,
    root,
    dir: join(root, '.qa'),
    library: join(parent, 'library', digest(project)),
    call,
    audit: () => call((ctx) => auditLibrary(ctx)),
  }
}

async function append(path: string) {
  const original = await readFile(path)
  await writeFile(path, Buffer.concat([original, Buffer.from(' ')]))
  return () => writeFile(path, original)
}

test('credits a rule only while the report, the run and the replay keep their sealed bytes', async (t) => {
  const s = await session(t)
  await s.call((ctx) => review(ctx, decision))
  const { id } = await s.call((ctx) => remember(ctx, rule))
  assert.deepEqual(
    (await main(s.root, ['recall', 'fee'])).map((entry) => entry.id),
    [id],
  )
  assert.deepEqual(await s.audit(), [{ id, status: 'current' }])

  for (const file of [...sealedFiles, 'report.json']) {
    const restore = await append(join(s.dir, file))
    assert.deepEqual(await main(s.root, ['recall']), [], file)
    assert.deepEqual(await s.audit(), [{ id, status: 'altered' }], file)
    await assert.rejects(
      s.call((ctx) => remember(ctx, rule)),
      file === 'report.json' ? /Relato aberto ou alterado/ : /Evidência do achado alterada/,
      file,
    )
    await restore()
  }

  await rm(join(s.dir, 'E2', 'result.json'))
  assert.deepEqual(await main(s.root, ['recall']), [])
  assert.deepEqual(await s.audit(), [{ id, status: 'unavailable' }])
  await assert.rejects(
    s.call((ctx) => remember(ctx, rule)),
    /evidência íntegra/,
  )
})

test('an in-place review edit that keeps timestamp and verdict stops reuse and re-crediting', async (t) => {
  const s = await session(t)
  await s.call((ctx) => review(ctx, decision))
  const { id } = await s.call((ctx) => remember(ctx, rule))
  const file = join(s.dir, 'reviews.json')
  const original = await readFile(file)
  const [credited] = JSON.parse(original.toString('utf8'))

  for (const key of ['reason', 'reviewer', 'reproduction']) {
    await writeFile(file, JSON.stringify([{ ...credited, [key]: 'Edited synthetic text' }]))
    assert.deepEqual(await main(s.root, ['recall']), [], key)
    assert.deepEqual(await s.audit(), [{ id, status: 'altered' }], key)
    for (const text of [rule.rule, 'Another synthetic rule about fees'])
      await assert.rejects(
        s.call((ctx) => remember(ctx, { ...rule, rule: text })),
        /Revisão alterada sem novo veredito/,
        key,
      )
  }
  await writeFile(file, JSON.stringify([{ ...credited, issue: 'SYN-1' }]))
  assert.deepEqual(await s.audit(), [{ id, status: 'altered' }])

  const reordered = Object.fromEntries(Object.entries(record(credited)).reverse())
  await writeFile(file, JSON.stringify([reordered], null, 4))
  assert.deepEqual(await s.audit(), [{ id, status: 'current' }])
  await writeFile(file, original)
  assert.equal((await main(s.root, ['recall'])).length, 1)
})

test('a later verdict supersedes or revokes the credit and never resurrects the old rule', async (t) => {
  const s = await session(t)
  await s.call((ctx) => review(ctx, decision))
  const { id } = await s.call((ctx) => remember(ctx, rule))
  // Distinct verdict instants: an identical record at the same millisecond is the same review.
  const later = (verdict: string) =>
    new Promise((done) => setTimeout(done, 5)).then(() =>
      s.call((ctx) => review(ctx, { ...decision, verdict })),
    )

  await later('confirmed')
  assert.deepEqual(await s.audit(), [{ id, status: 'superseded' }])
  await later('refuted')
  assert.deepEqual(await s.audit(), [{ id, status: 'revoked' }])
  await assert.rejects(
    s.call((ctx) => remember(ctx, rule)),
    /revisão confirmada vigente/,
  )
  await later('confirmed')
  assert.deepEqual(await s.audit(), [{ id, status: 'superseded' }])
  assert.deepEqual(await main(s.root, ['recall']), [])

  await s.call((ctx) => remember(ctx, rule))
  assert.deepEqual(await s.audit(), [{ id, status: 'current' }])
})

test('a legacy record without review proof stays unproven until stored again', async (t) => {
  const s = await session(t)
  const latest = await s.call((ctx) => review(ctx, decision))
  const reportHash = latest.reportHash
  const id = digest(JSON.stringify([reportHash, 'F1', rule.rule]))
  const { finding, ...fields } = rule
  const legacy = join(s.library, id + '.json')
  mkdirSync(s.library, { recursive: true })
  save(legacy, {
    id,
    rule: {
      schema: 1,
      ...fields,
      reviewer: decision.reviewer,
      provenance: { reportHash, finding, title: 'Synthetic finding title', reviewedAt: latest.at },
    },
    origin: s.dir,
  })
  const bytes = await readFile(legacy)

  assert.deepEqual(await main(s.root, ['recall']), [])
  assert.deepEqual(await s.audit(), [{ id, status: 'unproven' }])
  const restore = await append(join(s.dir, 'E2', 'result.json'))
  assert.deepEqual(await s.audit(), [{ id, status: 'altered' }])
  await restore()
  assert.deepEqual(await readFile(legacy), bytes, 'reading never upgrades a legacy record')

  await s.call((ctx) => remember(ctx, rule))
  assert.deepEqual(await s.audit(), [{ id, status: 'current' }])
  assert.equal((await main(s.root, ['recall'])).length, 1)
})

test('rejects unsafe origins, redirected evidence and forged entries', async (t) => {
  const s = await session(t)
  await s.call((ctx) => review(ctx, decision))
  const { id } = await s.call((ctx) => remember(ctx, rule))
  const file = join(s.library, id + '.json')
  const stored = record(JSON.parse(await readFile(file, 'utf8')))

  for (const origin of [s.root, '.qa', join(s.dir, '..', '..', 'library', '.qa')]) {
    save(file, { ...stored, origin })
    assert.deepEqual(await s.audit(), [{ id, status: 'unavailable' }], origin)
  }
  save(file, { ...stored, rule: { ...record(stored.rule), rule: 'Forged synthetic rule' } })
  assert.deepEqual(await s.audit(), [{ id, status: 'invalid' }])
  save(file, stored)
  assert.deepEqual(await s.audit(), [{ id, status: 'current' }])

  const outside = join(s.parent, 'outside-E1')
  await rename(join(s.dir, 'E1'), outside)
  await symlink(outside, join(s.dir, 'E1'), 'junction')
  assert.deepEqual(await s.audit(), [{ id, status: 'unavailable' }])
  assert.deepEqual(await main(s.root, ['recall']), [])
})

test('stores only digests of the review and sealed evidence', async (t) => {
  const s = await session(t)
  await s.call((ctx) => review(ctx, decision))
  const { id } = await s.call((ctx) => remember(ctx, rule))
  const text = await readFile(join(s.library, id + '.json'), 'utf8')
  for (const secret of [
    decision.reason,
    decision.reproduction,
    'Synthetic finding title',
    'synthetic-plan-marker',
    'synthetic-replay-marker',
  ])
    assert.ok(!text.includes(secret), secret)
  const provenance = record(record(record(JSON.parse(text)).rule).provenance)
  assert.deepEqual(Object.keys(provenance).sort(), [
    'finding',
    'reportHash',
    'reviewFingerprint',
    'reviewedAt',
  ])
  assert.match(String(provenance.reviewFingerprint), /^[a-f0-9]{64}$/)
})

test('the archived v1 session is credited only while its original bytes are intact', async (t) => {
  const archive = fileURLToPath(new URL('../fixtures/compatibility/v1/', import.meta.url))
  const files = ['mission.json', 'state.json', 'report.json', 'E1/plan.json', 'E1/result.json']
  const originals = await Promise.all(files.map((file) => readFile(join(archive, file))))
  const parent = await mkdtemp(join(await realpath(tmpdir()), 'qa-library-legacy-'))
  const configured = process.env.QA_MEMORY_DIR
  process.env.QA_MEMORY_DIR = join(parent, 'library')
  t.after(async () => {
    if (configured === undefined) delete process.env.QA_MEMORY_DIR
    else process.env.QA_MEMORY_DIR = configured
    try {
      for (const [index, file] of files.entries())
        assert.deepEqual(await readFile(join(archive, file)), originals[index], file)
    } finally {
      await rm(parent, { recursive: true, force: true, maxRetries: 3 })
    }
  })
  const root = join(parent, 'session')
  const dir = join(root, '.qa')
  await mkdir(dir, { recursive: true })
  await copyFile(join(archive, 'mission.json'), join(root, 'mission.json'))
  for (const file of ['state.json', 'report.json', 'E1'])
    await cp(join(archive, file), join(dir, file), { recursive: true })
  // The archived mission predates project scoping; scope it in memory so its hash stays intact.
  const scoped = (ctx: RunContext): RunContext => ({
    ...ctx,
    mission: { ...ctx.mission, project: 'synthetic-cart' },
  })
  const call = <T>(action: (ctx: RunContext) => T) =>
    withRun(root, 'library', (ctx) => action(scoped(ctx)))

  await call((ctx) => review(ctx, decision))
  const { id } = await call((ctx) => remember(ctx, { ...rule, version: '1' }))
  assert.deepEqual(
    (await call((ctx) => recall(ctx))).map((entry) => entry.id),
    [id],
  )
  for (const file of ['E1/plan.json', 'E1/result.json']) {
    const restore = await append(join(dir, file))
    assert.deepEqual(await call((ctx) => recall(ctx)), [], file)
    assert.deepEqual(await call((ctx) => auditLibrary(ctx)), [{ id, status: 'altered' }], file)
    await restore()
  }
  assert.equal((await call((ctx) => recall(ctx))).length, 1)
})

test('graph stops crediting a rule whose replay result changed', async (t) => {
  const s = await session(t)
  await s.call((ctx) => review(ctx, decision))
  await s.call((ctx) => remember(ctx, rule))
  const current = join(s.parent, 'current')
  await mkdir(current)
  save(join(current, 'mission.json'), missionFor())
  const graph = () =>
    withRun(current, 'graph', (ctx) => intelligence(ctx, 'graph', { query: 'fee' }))
  assert.ok((await graph()).nodes.some(({ kind }) => kind === 'rule'))
  await append(join(s.dir, 'E2', 'result.json'))
  const altered = present(await graph())
  assert.ok(altered.nodes.every(({ kind }) => kind !== 'rule'))
})

test('rejects a replay explicitly linked to a different original', async (t) => {
  const s = await session(t, 'E3')
  await s.call((ctx) => review(ctx, decision))
  await assert.rejects(
    s.call((ctx) => remember(ctx, rule)),
    /Evidência do achado alterada/,
  )
})

test('missing or malformed review history prevents reuse even when the report is intact', async (t) => {
  const s = await session(t)
  await s.call((ctx) => review(ctx, decision))
  const { id } = await s.call((ctx) => remember(ctx, rule))
  const path = join(s.dir, 'reviews.json')
  await rm(path)
  assert.deepEqual(await s.audit(), [{ id, status: 'unavailable' }])
  await writeFile(path, '[null]')
  assert.deepEqual(await s.audit(), [{ id, status: 'unavailable' }])
})

test('cost credits a distinct finding only while its cited evidence remains intact', async (t) => {
  const s = await session(t)
  await s.call((ctx) => review(ctx, decision))
  const metrics = () => s.call((ctx) => cost(ctx))
  assert.equal((await metrics()).distinct, 1)
  for (const path of sealedFiles) {
    const restore = await append(join(s.dir, path))
    const current = await metrics()
    assert.equal(current.distinct, 0, path)
    assert.equal(current.confirmed, 0, path)
    assert.equal(current.pending, 1, path)
    assert.equal(current.costPerIssue, null, path)
    await restore()
    assert.equal((await metrics()).distinct, 1, path)
  }
})

test('a restored earlier history cannot restore credit to the library or cost', async (t) => {
  const s = await session(t)
  const file = join(s.dir, 'reviews.json')
  await s.call((ctx) => review(ctx, decision))
  const { id } = await s.call((ctx) => remember(ctx, rule))
  const old = await readFile(file)
  const distinct = async () => (await s.call((ctx) => cost(ctx))).distinct
  assert.equal(await distinct(), 1)
  await s.call((ctx) => review(ctx, { ...decision, verdict: 'refuted' }))
  const current = await readFile(file)
  assert.equal(await distinct(), 0)
  await writeFile(file, old)
  assert.deepEqual(await s.audit(), [{ id, status: 'superseded' }])
  assert.deepEqual(await main(s.root, ['recall']), [])
  assert.equal(await distinct(), 0)
  await writeFile(file, current)
  assert.deepEqual(await s.audit(), [{ id, status: 'revoked' }])
  assert.equal(await distinct(), 0)
})
