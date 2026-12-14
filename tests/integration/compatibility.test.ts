import assert from 'node:assert/strict'
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { main } from '../../src/cli.js'
import { field, record } from '../support/fixtures.js'

const archive = fileURLToPath(new URL('../fixtures/compatibility/v1/', import.meta.url))
const evidence = ['report.json', 'E1/plan.json', 'E1/result.json']

async function copySession(t: TestContext) {
  // Preserve the archived hashes. Regenerating them here would hide incompatible changes.
  const files = ['mission.json', 'state.json', ...evidence]
  const originals = await Promise.all(files.map((file) => readFile(join(archive, file))))
  const root = await mkdtemp(join(await realpath(tmpdir()), 'qa legacy '))
  t.after(async () => {
    try {
      for (const [index, file] of files.entries()) {
        assert.deepEqual(await readFile(join(archive, file)), originals[index], file)
      }
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 3 })
    }
  })
  const dir = join(root, '.qa')
  await mkdir(dir)
  await copyFile(join(archive, 'mission.json'), join(root, 'mission.json'))
  for (const file of ['state.json', 'report.json', 'E1']) {
    await cp(join(archive, file), join(dir, file), { recursive: true })
  }
  return { root, dir }
}

test('a numeric-version session reopens with original evidence, review and dashboard', async (t) => {
  const { root, dir } = await copySession(t)
  const mission = await main(root, ['mission'])
  assert.equal(field(mission, 'version'), '1')
  const state = await main(root, ['status'])
  assert.equal(state.id, 'synthetic-cart-v1')
  assert.deepEqual(field(state, 'extension'), { marker: 'preserve' })
  assert.deepEqual(state.events.slice(0, 2), [
    { command: 'run', status: 'ok' },
    { command: 'close', status: 'ok' },
  ])
  const plan = await main(root, ['evidence', 'E1', 'plan'])
  assert.equal(field(plan, 'source'), 'Synthetic cart contract 1')
  assert.deepEqual(await main(root, ['evidence', 'E1', '1']), {
    step: 1,
    action: 'text',
    saveAs: 'total',
    value: '10',
  })

  const handoff = record(await main(root, ['handoff', 'F1']))
  assert.equal(handoff.session, state.id)
  assert.equal(handoff.version, '1')
  assert.equal(handoff.title, 'Missing service fee')
  assert.equal(handoff.expected, '12 credits')
  assert.equal(handoff.observed, '10 credits')
  assert.ok(!Object.hasOwn(handoff, 'cause'))
  assert.deepEqual(handoff.evidence, [
    {
      id: 'E1',
      plan: 'E1/plan.json',
      observations: 'E1/result.json',
      resultHash: state.runs[0]?.resultHash,
      at: '2025-06-01T10:02:00.000Z',
    },
  ])

  const { path } = await main(root, ['dashboard'])
  const page = await readFile(path, 'utf8')
  assert.match(page, /Missing service fee/)
  assert.match(page, /Wrong total/)
  assert.doesNotMatch(page, /href="F1\.html"/)

  for (const file of evidence) {
    assert.deepEqual(await readFile(join(dir, file)), await readFile(join(archive, file)), file)
  }
  assert.deepEqual(
    await readFile(join(root, 'mission.json')),
    await readFile(join(archive, 'mission.json')),
  )
  const saved = record(JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')))
  const prior = record(JSON.parse(await readFile(join(archive, 'state.json'), 'utf8')))
  assert.deepEqual({ ...saved, events: prior.events }, prior)
  assert.ok(Array.isArray(saved.events))
  assert.deepEqual(saved.events.slice(0, 2), prior.events)
  assert.deepEqual(
    saved.events.slice(2).map((event) => field(event, 'command')),
    ['mission', 'status', 'evidence', 'evidence', 'handoff', 'dashboard'],
  )
})

test('legacy reports and observations still require their original byte hashes', async (t) => {
  const { root, dir } = await copySession(t)
  for (const file of ['report.json', 'E1/result.json']) {
    const path = join(dir, file)
    const bytes = await readFile(path, 'utf8')
    await writeFile(path, bytes + ' ')
  }
  await assert.rejects(main(root, ['handoff', 'F1']), /Relato aberto ou alterado/)
  await assert.rejects(main(root, ['dashboard']), /Relatório alterado/)
  await assert.rejects(main(root, ['evidence', 'E1', '1']), /Evidência alterada: E1/)
})

test('a session with an unsupported schema is rejected without rewriting its state', async (t) => {
  const { root, dir } = await copySession(t)
  const path = join(dir, 'state.json')
  const state = JSON.parse(await readFile(path, 'utf8'))
  const unsupported = JSON.stringify({ ...state, schema: 999 })
  await writeFile(path, unsupported)
  await assert.rejects(main(root, ['status']), /Unsupported session schema/)
  assert.equal(await readFile(path, 'utf8'), unsupported)
})
