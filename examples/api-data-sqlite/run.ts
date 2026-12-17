import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { prepareData } from '../../src/modules/automation/api/data/index.js'
import { fixturePlan } from './config.js'
import { withDatabase } from './database.js'
import { createSqliteExample } from './example.js'

const example = await createSqliteExample()
try {
  const session = prepareData(example.journal, example.policy, fixturePlan(), example.adapter)
  const attempt = await session.run(async ({ write }) => {
    const order = await write('order')
    const item = await write('item')
    const prepared = withDatabase(example.databasePath, true, (db) =>
      db.prepare('SELECT quantity, parent_id FROM fixtures WHERE id = ?').get(item),
    )
    assert.equal(prepared?.parent_id, order)
    assert.equal(prepared?.quantity, 2)
  })
  if (attempt.cleanup.state === 'failed') {
    const diagnostics = await example.diagnostics(session.id).catch(() => [])
    console.error(JSON.stringify({ receipt: attempt.cleanup, diagnostics }))
  }
  if (attempt.outcome === 'interrupted') throw attempt.error
  assert.equal(attempt.cleanup.reason, 'observation-pending')

  const observer = fileURLToPath(new URL('./observe-process.ts', import.meta.url))
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [...process.execArgv, observer, example.directory, session.id],
    { timeout: 10_000 },
  )
  process.stdout.write(stdout)
  assert.equal(example.journal.receipt(session.id)?.state, 'clean')
} finally {
  await example.close()
}
