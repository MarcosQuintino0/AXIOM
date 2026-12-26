import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'

import type { Browser } from 'playwright'

import type { Agent } from '../../src/modules/axiom/claude-agent.js'
import { type FailureLab, openFailureLab } from '../../src/modules/axiom/failure-lab/lab.js'
import { marketSpace } from '../../src/modules/axiom/market.js'
import { diagnosis, scripted } from '../support/failure-lab.js'

const inUse = /laboratório de falhas.*outro painel/i
const noBrowser = () => Promise.reject(new Error('no browser'))

function temporary(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-failure-owner-'))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  return folder
}

/** Agent whose first call waits, as a paid call in progress does. */
function held() {
  const { agent: answer, contexts } = scripted(diagnosis('environment'))
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const agent: Agent = async (call, signal) => {
    const reply = answer(call, signal)
    await gate
    return reply
  }
  return { agent, contexts, release }
}
async function until(ready: () => boolean) {
  for (let turn = 0; turn < 250 && !ready(); turn++) await pause(20)
  assert.ok(ready(), 'the expected state was not reached in time')
}
/** Open a second time, closing it when it wrongly works, so that the test never leaks. */
async function refused(open: () => { close: () => Promise<void> }) {
  let second: { close: () => Promise<void> } | undefined
  try {
    assert.throws(() => {
      second = open()
    }, inUse)
  } finally {
    await second?.close()
  }
}
async function pendingCall(lab: FailureLab, contexts: string[]) {
  lab.execute()
  await lab.idle()
  const [failure] = lab.failures()
  assert.ok(failure)
  const id = lab.investigate(failure.id)
  await until(() => contexts.length === 1)
  return id
}

test('a second opening leaves the pending call of the first one alone', async (t) => {
  const folder = temporary(t)
  const { agent, contexts, release } = held()
  const other = scripted(diagnosis('environment'))
  const options = { folder, allowAssistant: true, browser: noBrowser }
  const lab = openFailureLab({ ...options, agent })
  try {
    const id = await pendingCall(lab, contexts)
    const before = lab.investigation(id)
    assert.equal(before?.status, 'running')
    await refused(() => openFailureLab({ ...options, agent: other.agent }))
    assert.deepEqual(lab.investigation(id), before)
    assert.equal(lab.investigate(before.failure.id), id, 'no second paid investigation starts')
    release()
    await lab.idle()
    assert.equal(lab.investigation(id)?.status, 'done')
    assert.equal(lab.investigations().length, 1)
    assert.equal(contexts.length, 2)
    assert.equal(other.contexts.length, 0)
  } finally {
    release()
    await lab.close()
  }
})

test('a second opening leaves a running pipeline alone', async (t) => {
  const folder = temporary(t)
  let stop = () => {}
  const browser = () =>
    new Promise<Browser>((_, reject) => {
      stop = () => reject(new Error('no browser'))
    })
  const lab = openFailureLab({ folder, allowAssistant: false, browser })
  try {
    lab.execute()
    const before = lab.pipelines()
    assert.deepEqual(
      before.map((run) => run.status),
      ['running', 'running'],
    )
    await refused(() => openFailureLab({ folder, allowAssistant: false }))
    assert.deepEqual(lab.pipelines(), before)
  } finally {
    const closed = lab.close()
    // The browser of the first run was asked for in a later turn.
    await pause(0)
    stop()
    await closed
  }
})

test('a second simulation in the same folder does not reach the failures of the first', async (t) => {
  const folder = temporary(t)
  const { agent, contexts, release } = held()
  const options = { folder, allowAssistant: true, delay: 1 }
  const failures = openFailureLab({
    folder: join(folder, 'mercado-demo'),
    allowAssistant: true,
    agent,
    browser: noBrowser,
  })
  const market = marketSpace({ ...options, failures })
  try {
    const id = await pendingCall(failures, contexts)
    await refused(() => marketSpace(options))
    assert.equal(failures.investigation(id)?.status, 'running')
    release()
    await failures.idle()
    assert.equal(failures.investigation(id)?.status, 'done')
  } finally {
    release()
    await market.close()
  }
})

test('the folder is free again after closing and after an opening that failed', async (t) => {
  const folder = temporary(t)
  const options = { folder, allowAssistant: false, browser: noBrowser }
  const first = openFailureLab(options)
  first.execute()
  await first.idle()
  await first.close()
  const file = join(folder, 'failure-lab', 'failures.db')
  assert.ok(existsSync(file))
  const damage = (from: string, to: string) => {
    const db = new DatabaseSync(file)
    db.prepare('UPDATE records SET digest=replace(digest,?,?)').run(from, to)
    db.close()
  }
  damage('a', 'z')
  assert.throws(() => openFailureLab(options), /alterado fora do painel/)
  damage('z', 'a')
  const again = openFailureLab(options)
  assert.equal(again.pipelines().length, 2)
  await again.close()
})
