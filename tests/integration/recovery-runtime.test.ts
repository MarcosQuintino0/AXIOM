import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { save } from '../../src/core/store.js'
import type { ExperimentResult } from '../../src/tools/browser.js'
import { BrowserRuntime } from '../../src/tools/browser-session.js'
import { field, port, present } from '../support/fixtures.js'

const cases = [
  {
    fault: 'closed browser',
    read: { action: 'text', target: 'output' },
    actual: { ref: 'amount' },
  },
  {
    fault: 'disconnected API',
    read: { action: 'api', url: '/invoice' },
    actual: { ref: 'amount', path: ['body', 'total'] },
  },
  {
    fault: 'missing database',
    read: { action: 'database', table: 'invoice', columns: ['total'], where: { id: 1 } },
    actual: { ref: 'amount', path: ['rows', 0, 'total'] },
  },
]

async function laboratory(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-recovery-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let disconnected = 0
  let online = false
  const server = createServer((request, response) => {
    if (request.url !== '/invoice') {
      response.setHeader('Content-Type', 'text/html')
      response.end('<h1>Invoice</h1><output>45</output>')
    } else if (online) {
      response.end(JSON.stringify({ total: '45' }))
    } else {
      disconnected++
      response.destroy()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
  })
  save(join(root, 'mission.json'), {
    mode: 'explore',
    environment: 'lab',
    authorized: true,
    url: 'http://127.0.0.1:' + port(server),
    prompt: 'Check the invoice total',
    budget: { maxRuns: 2 },
    database: { path: 'fixture.sqlite', tables: { invoice: ['id', 'total'] } },
  })
  return {
    root,
    reconnect() {
      assert.ok(disconnected > 0)
      online = true
    },
  }
}

function restoreDatabase(root: string) {
  const file = join(root, 'fixture.sqlite')
  assert.equal(existsSync(file), false)
  const db = new DatabaseSync(file)
  try {
    db.exec('CREATE TABLE invoice(id INTEGER, total TEXT)')
    db.prepare('INSERT INTO invoice VALUES (?, ?)').run(1, '45')
  } finally {
    db.close()
  }
}

function closeBrowserOnSelection(t: TestContext) {
  const select = BrowserRuntime.prototype.selectSession
  return t.mock.method(
    BrowserRuntime.prototype,
    'selectSession',
    async function (this: BrowserRuntime, ...args: Parameters<typeof select>) {
      await select.call(this, ...args)
      if (args[1].action === 'session') await present(this.browser).close()
    },
  )
}

async function verifyReplay(root: string) {
  const file = join(root, '.qa', 'E1', 'result.json')
  const original = readFileSync(file)
  const before = await main(root, ['status'])
  assert.equal(before.runs.length, 1)
  const first = present(before.runs[0])
  assert.equal(first.id, 'E1')
  assert.equal(first.status, 'error')
  assert.equal(first.checked, false)
  assert.equal(first.failureKey, undefined)

  const replay = await main(root, ['replay', 'E1'])
  assert.equal(replay.status, 'passed', JSON.stringify(replay.error))
  assert.equal(replay.id, 'E2')
  const after = await main(root, ['status'])
  assert.equal(after.id, before.id)
  assert.equal(after.runs.length, 2)
  assert.deepEqual(after.runs[0], first)
  assert.equal(after.runs[1]?.replayOf, first.id)
  assert.equal(after.runs[1]?.checked, true)
  assert.equal(after.runs[1]?.planHash, first.planHash)
  assert.deepEqual(readFileSync(file), original)
  await assert.rejects(main(root, ['replay', 'E1']), /orçamento esgotado/)
}

for (const { fault, read, actual } of cases) {
  test(
    'an explicit replay after a ' + fault + ' preserves partial evidence and charges both attempts',
    async (t) => {
      const lab = await laboratory(t)
      const { root } = lab
      const plan = join(root, 'plan.json')
      const browser = read.action === 'text' ? closeBrowserOnSelection(t) : undefined
      const steps = [
        { action: 'text', target: 'h1' },
        ...(browser ? [{ action: 'session', name: 'primary' }] : []),
        { ...read, saveAs: 'amount' },
        { action: 'assert', actual, operator: 'equals', expected: '45' },
      ]
      save(plan, { steps })
      const failed = await main(root, ['run', plan])
      assert.equal(failed.status, 'error')
      assert.deepEqual(field(failed, 'uncheckedAssertions'), [steps.length])
      const evidence = await main<ExperimentResult>(root, ['evidence', 'E1'])
      assert.equal(evidence.status, 'error')
      assert.equal(evidence.error?.action, read.action)
      assert.equal(evidence.error?.step, steps.length - 1)
      assert.equal(evidence.observations.length, steps.length - 2)
      assert.equal(evidence.observations[0]?.value, 'Invoice')
      assert.ok(existsSync(present(evidence.artifacts.log)))
      if (browser) {
        assert.match(present(evidence.error).message, /closed/i)
        assert.equal(evidence.artifacts.screenshot, undefined)
        browser.mock.restore()
      }
      if (read.action === 'api') lab.reconnect()
      if (read.action === 'database') {
        assert.match(present(evidence.error).message, /ENOENT/)
        restoreDatabase(root)
      }
      await verifyReplay(root)
    },
  )
}
