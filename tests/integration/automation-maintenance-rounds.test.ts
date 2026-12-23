import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { createExample } from '../../examples/automation-maintenance/example.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import type { ApiMap } from '../../src/modules/automation/maintenance/map/model.js'

const REQUEST = 'qa/manutencao.json'
const READ_ONLY = [
  'proofs',
  'comparisons',
  'impact',
  'efficacy',
  'risks',
  'tasks',
  'redundancies',
] as const

function example(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-maintenance-rounds-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return createExample(root)
}

const run = (root: string, operation: string, ...extra: string[]) =>
  automationCommand(root, ['maintenance', operation, REQUEST, ...extra])

function field(value: unknown, name: string): unknown {
  assert.ok(typeof value === 'object' && value !== null)
  return Object.entries(value).find(([key]) => key === name)?.[1]
}

test('every report runs on the same request, repeats itself and hides values', async (t) => {
  const root = example(t)
  for (const operation of READ_ONLY) {
    const report = await run(root, operation)
    assert.equal(field(report, 'schema'), 1, operation)
    assert.deepEqual(await run(root, operation), report, operation)
    assert.doesNotMatch(JSON.stringify(report), /r-1|00000000-0000|"paga"|"encerrada"/u, operation)
  }
})

test('the sheet of each queued item can be asked by the ID shown in the index', async (t) => {
  const root = example(t)
  const items = field(await run(root, 'tasks'), 'items')
  assert.ok(Array.isArray(items) && items.length)
  for (const item of items) {
    const id = field(item, 'id')
    assert.ok(typeof id === 'string')
    const sheet = await run(root, 'tasks', id)
    assert.equal(field(sheet, 'kind'), 'automation-task')
    assert.equal(field(field(sheet, 'size'), 'sheetBytes'), field(item, 'sheetBytes'))
  }
})

test('the map summarizes the rounds with the numbers of their own reports', async (t) => {
  const root = example(t)
  const directory = field(await run(root, 'map'), 'directory')
  assert.ok(typeof directory === 'string')
  const map = JSON.parse(readFileSync(join(directory, 'mapa-api.json'), 'utf8')) as ApiMap
  assert.deepEqual(map.rounds.comparisons, field(await run(root, 'comparisons'), 'summary'))
  assert.deepEqual(map.rounds.risks, field(await run(root, 'risks'), 'counts'))
  const items = field(await run(root, 'tasks'), 'items')
  assert.ok(Array.isArray(items))
  assert.equal(map.rounds.tasks?.items, items.length)
})

test('proofs, impact and map block the same silent swap of a critical value', async (t) => {
  const root = example(t)
  const rewrite = (path: string, change: (item: Record<string, unknown>) => void) => {
    const file = join(root, path)
    const data = JSON.parse(readFileSync(file, 'utf8')) as {
      requirements: Record<string, unknown>[]
    }
    const found = data.requirements.find(({ id }) => id === 'RES-01-RELEITURA')
    assert.ok(found)
    change(found)
    writeFileSync(file, JSON.stringify(data))
  }
  const request = JSON.parse(readFileSync(join(root, REQUEST), 'utf8')) as {
    baseline: { requirements: string }
  }
  rewrite(request.baseline.requirements, (item) => {
    item.critical = true
  })
  rewrite('suite/docs/requisitos.json', (item) => {
    item.critical = true
    item.expected = 'valor-trocado'
  })
  for (const operation of ['proofs', 'impact', 'map']) {
    const report = await run(root, operation)
    assert.equal(field(report, 'status'), 'blocked', operation)
    assert.doesNotMatch(JSON.stringify(report), /valor-trocado/u, operation)
  }
})

test('refuses wrong usage before reading any request', async (t) => {
  const root = example(t)
  const wrong = [
    ['comparisons', REQUEST, 'extra'],
    ['redundancies', REQUEST, 'extra'],
    ['tasks', REQUEST, 'item', 'extra'],
    ['benchmark', REQUEST, 'extra'],
    ['exchange', REQUEST, 'extra'],
    ['benchmark'],
    ['toString', REQUEST],
  ]
  for (const args of wrong)
    await assert.rejects(
      automationCommand(root, ['maintenance', ...args]),
      /Expected automation maintenance/u,
      args.join(' '),
    )
})

test('routes benchmark and exchange to their own input formats', async (t) => {
  const root = example(t)
  for (const operation of ['benchmark', 'exchange'])
    await assert.rejects(run(root, operation), (error: unknown) => {
      assert.ok(error instanceof Error)
      assert.doesNotMatch(error.message, /Expected automation maintenance|Cannot find module/u)
      return true
    })
})
