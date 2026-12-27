import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

import { agentBench, type Asked, investigate } from '../support/agents.js'
import { begin, bench, until, view } from '../support/missions.js'

const DAY_MS = 24 * 60 * 60_000
const never = () => new Promise(() => {})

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
const budgets = (folder: string) =>
  database(folder, (db) =>
    db
      .prepare('SELECT budgetUsd FROM turns ORDER BY seq')
      .all()
      .map((row) => row.budgetUsd),
  )

/** Leave the records as a version with limits did, with both limits already exceeded. */
const age = (folder: string) =>
  database(folder, (db) => {
    db.exec(`CREATE TABLE ceilings(attempt TEXT, effort TEXT, usd REAL, accepted TEXT,
      PRIMARY KEY(attempt, effort))`)
    db.exec("INSERT INTO ceilings SELECT id,'light',0.1,created FROM attempts")
    db.exec('UPDATE turns SET budgetUsd=0.1')
    db.prepare("UPDATE attempts SET team=json_set(team,'$.limitMinutes',20),usedMs=?").run(DAY_MS)
  })
const withoutBudget = (calls: Asked[]) => {
  for (const call of calls) assert.ok(!('budgetUsd' in call))
}

test('a restart ignores the limits accepted at the start and keeps their record', async (t) => {
  let lost = true
  const { missions, open, folder, calls, tasks } = await agentBench(
    t,
    {
      plan: () => {
        if (lost) return never()
        return { cases: [], summary: '' }
      },
    },
    { costUsd: 5 },
  )
  const id = investigate(missions, 'light')
  await until(() => tasks().includes('plan'))
  await missions.close()
  age(folder)
  lost = false

  const restarted = open()
  await restarted.idle()
  // The plan is asked again. Only the functional limit of refused answers ends the attempt.
  assert.deepEqual(tasks(), ['analyze', 'plan', 'plan', 'plan'])
  withoutBudget(calls)
  assert.equal(view(restarted, id).reason, 'agent-failed')
  await restarted.close()
  assert.deepEqual(ceilings(folder), [['light', 0.1]])
  assert.deepEqual(budgets(folder), [0.1, 0.1, null, null])
})

test('a paused attempt continues over its old limits, even without a call before', async (t) => {
  const { missions, open, folder, calls } = await agentBench(t, {}, { costUsd: 5 })
  const id = investigate(missions, 'light')
  missions.pause(id)
  await missions.idle()
  await missions.close()
  assert.equal(calls.length, 0)
  age(folder)

  const restarted = open()
  assert.equal(view(restarted, id).status, 'paused')
  restarted.resume(id)
  await restarted.idle()
  withoutBudget(calls)
  const attempt = view(restarted, id)
  assert.equal(calls.length, 3)
  assert.equal(attempt.reason, '')
  assert.equal(attempt.outcome, 'failed')
  assert.equal(attempt.spentUsd, 15)
  assert.ok(attempt.usedMs >= DAY_MS, 'the time already used is kept')
})

test('a simulated attempt continues over its old time limit', async (t) => {
  const { missions, open, folder } = await bench(t)
  const id = begin(missions)
  missions.pause(id)
  await missions.idle()
  await missions.close()
  age(folder)

  const restarted = open()
  restarted.resume(id)
  await restarted.idle()
  assert.equal(view(restarted, id).reason, '')
  assert.equal(view(restarted, id).outcome, 'failed')
})

test('raising the effort of an older attempt accepts no limit', async (t) => {
  const { missions, open, folder, calls, tasks } = await agentBench(t, {}, { costUsd: 5 })
  const id = investigate(missions, 'light')
  await missions.idle()
  await missions.close()
  age(folder)

  const raised = open()
  raised.raise(id, 'claude')
  await raised.idle()
  assert.deepEqual(tasks().slice(-2), ['challenge', 'judge'])
  withoutBudget(calls)
  const attempt = view(raised, id)
  assert.equal(attempt.reason, '')
  assert.equal(attempt.review, 'confirmed')
  assert.ok(!('limitMinutes' in attempt.team))
  await raised.close()
  assert.deepEqual(ceilings(folder), [['light', 0.1]])
})

test('the retest of an older attempt has no limit', async (t) => {
  const { missions, open, folder, calls } = await agentBench(t, {}, { costUsd: 5 })
  const id = investigate(missions, 'moderate')
  await missions.idle()
  await missions.close()
  age(folder)

  const restarted = open()
  const report = restarted.publication(id, 'report')
  assert.ok(report)
  restarted.approve(report.id, report.digest, false)
  restarted.install(id)
  calls.length = 0
  const again = restarted.retest(id, 2)
  await restarted.idle()
  assert.equal(calls.length, 3)
  withoutBudget(calls)
  const attempt = view(restarted, again)
  assert.equal(attempt.outcome, 'passed')
  assert.ok(!('limitMinutes' in attempt.team))
  await restarted.close()
  assert.deepEqual(ceilings(folder), [['light', 0.1]])
})

for (const reason of ['time-limit', 'budget']) {
  test(`an attempt that an older version ended stays readable: ${reason}`, async (t) => {
    const { missions, open, folder, calls } = await agentBench(t)
    const id = investigate(missions, 'light')
    await missions.idle()
    await missions.close()
    age(folder)
    database(folder, (db) =>
      db.prepare("UPDATE attempts SET reason=?,outcome='unknown'").run(reason),
    )
    calls.length = 0

    const restarted = open()
    await restarted.idle()
    const attempt = view(restarted, id)
    assert.equal(attempt.status, 'ended')
    assert.equal(attempt.reason, reason)
    assert.equal(attempt.outcome, 'unknown')
    assert.equal(attempt.usedMs, DAY_MS)
    assert.equal(attempt.turns?.length, 3)
    assert.equal(attempt.spentUsd?.toFixed(2), '0.03')
    assert.equal(calls.length, 0, 'nothing starts again without a person')
  })
}
