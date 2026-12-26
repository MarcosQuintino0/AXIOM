import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import type { Agent } from '../../src/modules/axiom/claude-agent.js'
import { type FailureLab, openFailureLab } from '../../src/modules/axiom/failure-lab/lab.js'
import { FailureStore } from '../../src/modules/axiom/failure-lab/store.js'
import { sha256 } from '../../src/modules/axiom/missions/store.js'
import { diagnosis, scripted } from '../support/failure-lab.js'

const noBrowser = () => Promise.reject(new Error('no browser'))
const failing = 'saldo-apos-cancelamento'
/** One more than a page of the panel. */
const many = 101

function reopen(folder: string, agent: Agent = scripted(diagnosis('environment')).agent) {
  return openFailureLab({ folder, allowAssistant: true, browser: noBrowser, agent })
}
function inspect<T>(folder: string, read: (store: FailureStore) => T): T {
  const store = new FailureStore(join(folder, 'failure-lab'))
  try {
    return read(store)
  } finally {
    store.close()
  }
}
/** Write intact records in one transaction, because a hundred separate ones are slow. */
function seed(folder: string, kind: string, records: { number: number; value: object }[]) {
  const db = new DatabaseSync(join(folder, 'failure-lab', 'failures.db'))
  try {
    db.exec('BEGIN')
    const insert = db.prepare('INSERT OR REPLACE INTO records VALUES(?,?,?,?)')
    for (const { number, value } of records) {
      const body = JSON.stringify(value)
      insert.run(kind, number, body, sha256(body))
    }
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}
const numbers = (first: number) => Array.from({ length: many }, (_, index) => first + index)

/** A closed laboratory with `many` finished runs after the first one, each with its failures. */
async function crowded(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-retomada-'))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const lab = reopen(folder)
  lab.execute()
  await lab.idle()
  await lab.close()
  const run = inspect(folder, (store) => store.read('pipeline', 2))
  assert.ok(run)
  const copies = numbers(2).map((id) => ({ number: id, value: { ...run, id } }))
  seed(folder, 'pipeline', copies)
  return folder
}
/** Start one investigation for each run, from the oldest. */
const investigateAll = (lab: FailureLab) =>
  numbers(2).map((run) => lab.investigate(`${run}-${failing}`))

test('the oldest of 101 investigations is found and never paid twice', async (t) => {
  const folder = await crowded(t)
  let calls = 0
  const pending: Agent = (_call, signal) => {
    calls++
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    })
  }
  const lab = reopen(folder, pending)
  try {
    const ids = investigateAll(lab)
    assert.equal(new Set(ids).size, many)

    assert.equal(lab.investigate(`2-${failing}`), ids[0], 'a repeated click finds the first one')
    assert.equal(lab.failure(`2-${failing}`)?.investigation?.id, ids[0])
    assert.equal(lab.investigation(`F-${many + 1}`), undefined)
    const shown = lab.investigations().map((view) => view.id)
    assert.equal(shown.at(-1), ids[0], 'what is in progress never leaves the screen')
    assert.equal(new Set(shown).size, many)
  } finally {
    await lab.close()
  }
  assert.ok(calls <= 1, 'only the first of the queue may have called the agent')
})

test('a restart interrupts every investigation and run left open, however old', async (t) => {
  const folder = await crowded(t)
  const first = reopen(folder)
  first.investigate(`2-${failing}`)
  await first.close()
  const [view, run] = inspect(folder, (store) => [
    store.read('investigation', 1),
    store.read('pipeline', 1),
  ])
  assert.ok(view && run)
  const open = { status: 'running', ended: '' }
  const views = numbers(1).map((number) => ({
    number,
    value: {
      ...view,
      ...open,
      id: `F-${number}`,
      failure: { ...view.failure, id: `${number + 1}-${failing}` },
    },
  }))
  seed(folder, 'investigation', views)
  seed(folder, 'pipeline', [{ number: 1, value: { ...run, ...open } }])

  const { agent, contexts } = scripted(diagnosis('environment'))
  const lab = reopen(folder, agent)
  await lab.close()

  assert.equal(contexts.length, 0, 'nothing is repeated on its own')
  inspect(folder, (store) => {
    const stored = [...store.every('investigation')]
    assert.equal(stored.length, many)
    assert.ok(stored.every((entry) => entry.status === 'interrupted' && entry.ended !== ''))
    assert.equal(store.read('pipeline', 1)?.status, 'canceled')
    assert.equal(store.list('investigation').length, 100, 'the page keeps its limit')
  })
})

test('an old failure keeps the history from before its run', async (t) => {
  const lab = reopen(await crowded(t))
  try {
    const history = lab.failure(`2-${failing}`)?.history
    assert.deepEqual(
      history?.map((entry) => entry.pipeline),
      [1],
    )
    assert.equal(lab.pipelines().length, 100)
  } finally {
    await lab.close()
  }
})

test('the newest finished run is found behind a page of runs in the queue', async (t) => {
  const lab = reopen(await crowded(t))
  try {
    for (let turn = 0; turn < many; turn++) lab.execute()
    assert.equal(lab.failures()[0]?.pipeline, many + 1)
  } finally {
    await lab.close()
  }
})
