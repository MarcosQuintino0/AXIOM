import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

import { main } from '../../src/cli.js'
import { save } from '../../src/core/store.js'
import { databaseReader } from '../../src/modules/database.js'
import { port, present } from '../support/fixtures.js'

test('verifies persistence through the browser using only the tables and columns allowed by the mission', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-db-'))
  const db = new DatabaseSync(join(root, 'data.sqlite'))
  db.exec(
    "CREATE TABLE items(id INTEGER, cents INTEGER, internal TEXT); INSERT INTO items VALUES(1, 456, 'privado'); CREATE VIEW peek AS SELECT * FROM items",
  )
  const server = createServer((req, res) => res.end('<p>456</p>'))
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => {
    server.close()
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const mission = {
    version: 'um',
    prompt: 'Comparar valores',
    environment: 'lab',
    authorized: true,
    mode: 'explore' as const,
    url: 'http://127.0.0.1:' + port(server),
    database: { path: 'data.sqlite', tables: { items: ['id', 'cents'], peek: ['id'] } },
  }
  const reader = present(databaseReader({ root, mission }))
  const step = {
    action: 'database',
    table: 'items',
    columns: ['cents'],
    where: { id: 1 },
    saveAs: 'persisted',
  }
  assert.deepEqual(await reader(step), { rows: [{ cents: 456 }], hasMore: false })
  for (const extra of [
    { table: 'peek', columns: ['id'] },
    { table: 'other' },
    { columns: ['internal'] },
    { where: { internal: 'x' } },
    { sql: 'SELECT 1' },
    { where: {} },
    { limit: 500 },
  ])
    await assert.rejects(reader({ ...step, ...extra }))
  assert.equal(databaseReader({ root, mission: {} }), undefined)
  save(join(root, 'mission.json'), mission)
  const input = join(root, 'plan.json')
  save(input, {
    steps: [
      step,
      {
        action: 'assert',
        actual: { ref: 'persisted', path: ['rows', 0, 'cents'] },
        operator: 'equals',
        expected: 456,
      },
    ],
  })
  const result = await main(root, ['run', input])
  assert.equal(result.status, 'passed', JSON.stringify(result.error))
  const invoke = (cmd: string, body: unknown, finding?: string) => {
    save(input, body)
    return main<{ status: string; id: string }>(
      root,
      finding ? [cmd, finding, input] : [cmd, input],
    )
  }
  const alternate = new DatabaseSync(join(root, 'corrected.sqlite'))
  alternate.exec('CREATE TABLE items(id INTEGER, cents INTEGER);INSERT INTO items VALUES(1, 500)')
  alternate.close()
  const fields = {
    hypothesis: 'Cobrança',
    expected: '500',
    source: 'manual',
    alternative: 'Massa divergente',
  }
  const failed = await invoke('run', {
    ...fields,
    steps: [
      step,
      {
        action: 'assert',
        actual: { ref: 'persisted', path: ['rows', 0, 'cents'] },
        operator: 'equals',
        expected: 500,
      },
    ],
  })
  assert.equal(failed.status, 'failed')
  await invoke('close', {
    summary: 'Diferença',
    discarded: [],
    limitations: [],
    findings: [
      {
        ...fields,
        title: 'Diferença',
        steps: 'Consultar o item',
        observed: '456',
        run: failed.id,
        impact: 'Preço incorreto',
      },
    ],
  })
  await invoke('review', {
    finding: 'F1',
    verdict: 'confirmed',
    reason: 'Cálculo',
    reproduction: 'Conferido no controle',
    reviewer: 'QA',
  })
  await main(root, ['bug', 'F1'])
  const params = { setup: 'Item único restaurado', url: mission.url, version: 'dois' }
  await assert.rejects(invoke('retest', params, 'F1'), /databasePath/)
  assert.equal(
    (await invoke('retest', { ...params, databasePath: 'corrected.sqlite' }, 'F1')).status,
    'fixed',
  )
})
