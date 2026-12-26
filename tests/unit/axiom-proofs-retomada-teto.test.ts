import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

import type { Missions } from '../../src/modules/axiom/missions/engine.js'
import { agentBench, investigate } from '../support/agents.js'
import { until, view } from '../support/missions.js'

const never = () => new Promise(() => {})
const lastEvent = (missions: Missions, id: string) => view(missions, id).events.at(-1)?.text ?? ''

/** Read or change the closed database, as another version of the panel would have left it. */
function database<T>(folder: string, work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(join(folder, 'missions.db'))
  try {
    return work(db)
  } finally {
    db.close()
  }
}
const ceilings = (folder: string) =>
  database(folder, (db) =>
    db
      .prepare('SELECT effort,usd FROM ceilings ORDER BY usd')
      .all()
      .map((row) => [row.effort, row.usd]),
  )

test('a restart with a higher limit keeps the one accepted at the start', async (t) => {
  const { missions, open, folder, calls } = await agentBench(t, { analyze: never }, { limit: 0.1 })
  const id = investigate(missions, 'light')
  await until(() => calls.length === 1)
  await missions.close()

  const restarted = open(true, 2)
  await restarted.idle()
  assert.deepEqual(
    calls.map((call) => call.budgetUsd),
    [0.1],
    'the call with an unknown cost used the whole limit',
  )
  assert.equal(view(restarted, id).reason, 'budget')
  assert.match(lastEvent(restarted, id), /teto aceito nesta tentativa, de US\$ 0,10/)
  await restarted.close()
  assert.deepEqual(ceilings(folder), [['light', 0.1]])
})

test('the limit is accepted at the start, even without a call before the restart', async (t) => {
  const { missions, open, calls } = await agentBench(t, {}, { limit: 0.1, costUsd: 0.08 })
  const id = investigate(missions, 'light')
  missions.pause(id)
  await missions.idle()
  await missions.close()
  assert.equal(calls.length, 0)

  const restarted = open(true, 2)
  restarted.resume(id)
  await restarted.idle()
  assert.deepEqual(
    calls.map((call) => call.budgetUsd),
    [0.1],
  )
  assert.equal(view(restarted, id).reason, 'budget')
})

test('a lower limit of the panel holds after a restart', async (t) => {
  const { missions, open, calls } = await agentBench(t, { analyze: never })
  const id = investigate(missions, 'light')
  await until(() => calls.length === 1)
  await missions.close()

  const restarted = open(true, 0.5)
  await restarted.idle()
  assert.equal(calls.length, 1)
  assert.equal(view(restarted, id).reason, 'budget')
  assert.doesNotMatch(lastEvent(restarted, id), /teto aceito/)
})

test('raising the effort accepts its own limit and keeps the first one', async (t) => {
  const { missions, open, folder, tasks } = await agentBench(t, {}, { limit: 1 })
  const id = investigate(missions, 'light')
  await missions.idle()
  await missions.close()

  const raised = open(true, 3)
  raised.raise(id, 'claude')
  await raised.idle()
  assert.ok(tasks().includes('judge'))
  await raised.close()
  await open(true, 5).close()
  assert.deepEqual(ceilings(folder), [
    ['light', 1],
    ['moderate', 3],
  ])
})

test('an attempt older than the records never goes over what its calls prove', async (t) => {
  const { missions, open, folder, calls } = await agentBench(t, { analyze: never }, { limit: 0.1 })
  const id = investigate(missions, 'light')
  await until(() => calls.length === 1)
  await missions.close()
  database(folder, (db) => db.exec('DROP TABLE ceilings'))

  const restarted = open(true, 2)
  await restarted.idle()
  assert.equal(calls.length, 1)
  assert.equal(view(restarted, id).reason, 'budget')
  assert.match(lastEvent(restarted, id), /não gravava o teto aceito.*abra outra tentativa/)
})

test('an older attempt continues inside the limit that its calls prove', async (t) => {
  const { missions, open, folder, calls, tasks } = await agentBench(t, {}, { costUsd: 0.2 })
  const id = investigate(missions, 'light')
  await missions.idle()
  await missions.close()
  // The last reading is asked again, as if the panel had closed before it.
  database(folder, (db) => {
    db.exec("DROP TABLE ceilings; DELETE FROM turns WHERE task='assess'")
    db.exec("UPDATE attempts SET status='queued',phase='run',outcome='',ended='',done=''")
  })

  const restarted = open(true, 5)
  await restarted.idle()
  assert.equal(tasks().at(-1), 'assess')
  assert.equal(calls.length, 4)
  // Two calls cost 0.2 each and the second one had 1 dollar, so 1.2 is proven and 0.8 is left.
  assert.ok(Math.abs((calls.at(-1)?.budgetUsd ?? 0) - 0.8) < 0.011)
  assert.equal(view(restarted, id).reason, '')
})

test('raising the effort records the limit even before the first review call', async (t) => {
  const { missions, open, folder } = await agentBench(t, {}, { limit: 1 })
  const id = investigate(missions, 'light')
  await missions.idle()
  await missions.close()

  const raised = open(true, 0.1)
  raised.raise(id, 'claude')
  await raised.close()
  const expected = [
    ['moderate', 0.1],
    ['light', 1],
  ]
  assert.deepEqual(ceilings(folder), expected)

  const restarted = open(true, 2)
  await restarted.idle()
  await restarted.close()
  assert.deepEqual(ceilings(folder), expected)
})
