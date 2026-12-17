import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, readFile, rename, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  baselineReference,
  fixturePlan,
  stabilizationMs,
} from '../../examples/api-data-sqlite/config.js'
import { controlId, readControl, withDatabase } from '../../examples/api-data-sqlite/database.js'
import { createSqliteExample, reopenSqliteExample } from '../../examples/api-data-sqlite/example.js'
import type {
  DataActions,
  DataAdapter,
  ResourceContext,
} from '../../src/modules/automation/api/data/index.js'
import {
  observeCleanup,
  prepareData,
  recoverData,
} from '../../src/modules/automation/api/data/index.js'

type Example = Awaited<ReturnType<typeof createSqliteExample>>

async function setup(t: TestContext) {
  const example = await createSqliteExample()
  t.after(example.close)
  return example
}

function fixtureIds(example: Example) {
  return withDatabase(example.databasePath, true, (db) =>
    db
      .prepare('SELECT id FROM fixtures ORDER BY id')
      .all()
      .map(({ id }) => id),
  )
}

function readNeighbor(example: Example) {
  return withDatabase(example.databasePath, true, readControl)
}

async function writeOrder({ write }: DataActions) {
  const order = await write('order')
  const item = await write('item')
  return { order, item }
}

function observe(example: Example, reservation: string) {
  return observeCleanup(example, reservation, example.observer)
}

function runObserver(example: Example, reservation: string) {
  const entry = fileURLToPath(
    new URL('../../examples/api-data-sqlite/observe-process.ts', import.meta.url),
  )
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', entry, example.directory, reservation],
    {
      encoding: 'utf8',
      timeout: 10_000,
    },
  )
  assert.ifError(result.error)
  return result
}

async function assertObservedByProcess(
  example: Example,
  reservation: string,
  state: 'clean' | 'recovered',
) {
  const result = runObserver(example, reservation)
  assert.equal(result.status, 0, result.stderr)
  assert.doesNotMatch(result.stderr, /^\{"receipt":/m)
  const receipt = example.journal.receipt(reservation)
  assert.equal(receipt?.state, state)
  assert.ok(receipt?.observation)
  const observation: unknown = JSON.parse(
    await readFile(join(example.directory, receipt.observation), 'utf8'),
  )
  const output: unknown = JSON.parse(result.stdout)
  assert.deepEqual(output, { receipt, observation })
}

function assertBaselineRejectedByProcess(example: Example, reservation: string) {
  const result = runObserver(example, reservation)
  assert.equal(result.status, 1, result.stderr)
  assert.equal(result.stdout, '')
  const receipt = example.journal.receipt(reservation)
  assert.equal(receipt?.state, 'failed')
  assert.equal(receipt?.reason, 'observer-failed')
  assert.equal(receipt?.observation, null)
  assert.deepEqual(example.journal.pending(), [receipt])
  return { receipt, stderr: result.stderr }
}

test('prepares owned order and item rows, removes both, and observes the untouched neighbor', async (t) => {
  const example = await setup(t)
  const neighbor = readNeighbor(example)
  const plan = fixturePlan()
  const session = prepareData(example.journal, example.policy, plan, example.adapter)
  const attempt = await session.run(async (actions) => {
    const { order, item } = await writeOrder(actions)
    const [orderRow, itemRow] = withDatabase(example.databasePath, true, (db) => {
      const select = db.prepare(
        'SELECT area, reservation, kind, parent_id, quantity FROM fixtures WHERE id = ?',
      )
      return [select.get(order), select.get(item)]
    })
    assert.deepEqual(
      { ...orderRow },
      {
        area: plan.area,
        reservation: session.id,
        kind: 'order',
        parent_id: null,
        quantity: 2,
      },
    )
    assert.deepEqual(
      { ...itemRow },
      {
        area: plan.area,
        reservation: session.id,
        kind: 'item',
        parent_id: order,
        quantity: 2,
      },
    )
  })

  assert.equal(attempt.outcome, 'completed')
  assert.equal(attempt.cleanup.reason, 'observation-pending')
  assert.deepEqual(fixtureIds(example), [controlId])
  assert.deepEqual(readNeighbor(example), neighbor)
  assert.throws(
    () => prepareData(example.journal, example.policy, fixturePlan(), example.adapter),
    /already reserved/,
  )
  const receipt = await observe(example, session.id)
  assert.equal(receipt.state, 'clean')
  assert.deepEqual(
    receipt.resources.map(({ stage }) => stage),
    ['undone', 'undone'],
  )
  assert.deepEqual(example.journal.pending(), [])
  assert.ok(receipt.observation)
  const evidence: unknown = JSON.parse(
    await readFile(join(example.directory, receipt.observation), 'utf8'),
  )
  assert.ok(evidence && typeof evidence === 'object')
  assert.ok('routines' in evidence)
  assert.deepEqual(evidence.routines, [
    { id: 'prepare-order', revision: '1' },
    { id: 'prepare-item', revision: '1' },
  ])
  assert.ok('stableForMs' in evidence && typeof evidence.stableForMs === 'number')
  assert.ok(evidence.stableForMs >= stabilizationMs)
  assert.ok('controlsUnchanged' in evidence && evidence.controlsUnchanged === true)
})

test('preserves the scenario failure separately from successful cleanup', async (t) => {
  const example = await setup(t)
  const session = prepareData(example.journal, example.policy, fixturePlan(), example.adapter)
  const error = new Error('Order quantity differs from the approved expectation')
  const attempt = await session.run(async (actions) => {
    await writeOrder(actions)
    throw error
  })
  assert.equal(attempt.outcome, 'interrupted')
  assert.equal(attempt.outcome === 'interrupted' && attempt.error, error)
  assert.equal((await observe(example, session.id)).state, 'clean')
})

test('rejects a different physical area and a routine revision even when supplied to the core policy', async (t) => {
  const example = await setup(t)
  const changedPolicy = {
    ...example.policy,
    routines: example.policy.routines.map((routine) => ({ ...routine, revision: 'unreviewed' })),
  }
  const rejected = [
    { policy: example.policy, plan: { ...fixturePlan(), area: 'neighbor-lane' } },
    { policy: changedPolicy, plan: fixturePlan() },
  ]
  for (const { policy, plan } of rejected) {
    const session = prepareData(example.journal, policy, plan, example.adapter)
    const attempt = await session.run(({ write }) => write('order'))
    assert.equal(attempt.outcome, 'interrupted')
    assert.match(String(attempt.outcome === 'interrupted' && attempt.error), /authorization/)
    assert.equal(attempt.cleanup.state, 'no-write')
  }
  assert.deepEqual(fixtureIds(example), [controlId])
})

test('recovers rows from an uncertain write and rejects the previous settlement owner', async (t) => {
  const example = await setup(t)
  const original = example.adapter
  const error = new Error('Fixture response was lost after commit')
  let priorItem: ResourceContext | undefined
  const adapter: DataAdapter = {
    ...original,
    async write(context, existing) {
      const result = await original.write(context, existing)
      if (context.resource.key !== 'item') return result
      priorItem = context
      throw error
    },
    async settle() {
      return { status: 'pending' }
    },
  }
  const session = prepareData(example.journal, example.policy, fixturePlan(), adapter)
  const attempt = await session.run(writeOrder)
  assert.equal(attempt.outcome === 'interrupted' && attempt.error, error)
  assert.equal(attempt.cleanup.reason, 'settlement-pending')
  assert.equal(attempt.cleanup.resources[1]?.id, null)
  assert.equal(fixtureIds(example).length, 3)

  const recovery = await recoverData(example, session.id)
  assert.equal(recovery.reason, 'observation-pending')
  assert.equal(recovery.recovered, true)
  assert.ok(recovery.resources[1]?.id)
  assert.ok(priorItem)
  await assert.rejects(original.settle(priorItem), /unexpected number/)
  await assert.rejects(original.write(priorItem, null), /after settlement/)
  assert.equal((await observe(example, session.id)).state, 'recovered')
  assert.deepEqual(fixtureIds(example), [controlId])
})

for (const kind of ['order', 'item'] as const) {
  test(
    'preserves the entire reservation when the ' + kind + ' reference is ambiguous',
    async (t) => {
      const example = await setup(t)
      const session = prepareData(example.journal, example.policy, fixturePlan(), example.adapter)
      const attempt = await session.run(async (actions) => {
        const { order, item } = await writeOrder(actions)
        withDatabase(example.databasePath, false, (db) =>
          db
            .prepare(
              `INSERT INTO fixtures (id, reference, area, kind, reservation, parent_id, quantity)
         SELECT ?, reference, area, kind, reservation, parent_id, quantity FROM fixtures WHERE id = ?`,
            )
            .run('ambiguous-' + kind, kind === 'item' ? item : order),
        )
        return item
      })
      assert.equal(attempt.outcome, 'completed')
      assert.equal(attempt.cleanup.reason, 'ambiguous-ownership')
      assert.equal(attempt.cleanup.state, 'pending')
      assert.equal(fixtureIds(example).length, 4)
      assert.equal(example.journal.pending().length, 1)
    },
  )
}

test('leaves the order and the unexpected dependent in place until they are reconciled', async (t) => {
  const example = await setup(t)
  const session = prepareData(example.journal, example.policy, fixturePlan(), example.adapter)
  const attempt = await session.run(async (actions) => {
    const { order } = await writeOrder(actions)
    withDatabase(example.databasePath, false, (db) =>
      db
        .prepare(
          `INSERT INTO fixtures (id, reference, area, kind, reservation, parent_id, quantity)
         VALUES ('external-item', 'external-ref', 'neighbor-lane', 'item', 'control', ?, 1)`,
        )
        .run(order),
    )
    return order
  })
  assert.equal(attempt.outcome, 'completed')
  assert.equal(attempt.cleanup.reason, 'adapter-failed')
  assert.equal(attempt.cleanup.state, 'failed')
  assert.equal(attempt.cleanup.resources[1]?.stage, 'undone')
  assert.deepEqual(fixtureIds(example), ['external-item', attempt.value, controlId])
  assert.deepEqual(example.journal.pending(), [attempt.cleanup])
  const reopened = await reopenSqliteExample(example.directory)
  assert.deepEqual(await reopened.diagnostics(session.id), [
    { phase: 'inverse', resource: 'order', epoch: 1, code: 'dependent-rows' },
  ])
})

test('rolls back an inverse whose trigger also changes a neighbor', async (t) => {
  const example = await setup(t)
  const neighbor = readNeighbor(example)
  withDatabase(example.databasePath, false, (db) =>
    db.exec(`
    CREATE TRIGGER accidental_neighbor_update AFTER DELETE ON fixtures
    WHEN old.kind = 'item'
    BEGIN
      UPDATE fixtures SET quantity = 99 WHERE id = 'neighbor-order';
    END;
  `),
  )
  const session = prepareData(example.journal, example.policy, fixturePlan(), example.adapter)
  const attempt = await session.run(writeOrder)
  assert.equal(attempt.outcome, 'completed')
  assert.equal(attempt.cleanup.reason, 'adapter-failed')
  assert.equal(attempt.cleanup.state, 'failed')
  assert.equal(fixtureIds(example).length, 3)
  assert.deepEqual(readNeighbor(example), neighbor)
  assert.deepEqual(example.journal.pending(), [attempt.cleanup])
  assert.deepEqual(await example.diagnostics(session.id), [
    { phase: 'inverse', resource: 'item', epoch: 1, code: 'additional-effects' },
  ])

  withDatabase(example.databasePath, false, (db) =>
    db.exec('DROP TRIGGER accidental_neighbor_update'),
  )
  assert.equal((await recoverData(example, session.id)).reason, 'observation-pending')
  assert.equal((await observe(example, session.id)).state, 'recovered')
  assert.deepEqual(fixtureIds(example), [controlId])
  assert.deepEqual(readNeighbor(example), neighbor)
})

test('keeps the original scenario failure when settlement rolls back an extra change', async (t) => {
  const example = await setup(t)
  const neighbor = readNeighbor(example)
  withDatabase(example.databasePath, false, (db) =>
    db.exec(`
      CREATE TRIGGER accidental_settlement_update AFTER INSERT ON settlements
      BEGIN
        UPDATE fixtures SET quantity = 99 WHERE id = 'neighbor-order';
      END;
    `),
  )
  const session = prepareData(example.journal, example.policy, fixturePlan(), example.adapter)
  const failure = new Error('Order quantity differs from the approved expectation')
  const attempt = await session.run(async (actions) => {
    await writeOrder(actions)
    throw failure
  })

  assert.equal(attempt.outcome === 'interrupted' && attempt.error, failure)
  assert.equal(attempt.cleanup.state, 'failed')
  assert.equal(attempt.cleanup.reason, 'adapter-failed')
  assert.equal(attempt.cleanup.settlement, null)
  assert.deepEqual(
    attempt.cleanup.resources.map(({ stage }) => stage),
    ['ready', 'ready'],
  )
  assert.deepEqual(example.journal.pending(), [attempt.cleanup])
  assert.equal(fixtureIds(example).length, 3)
  assert.deepEqual(readNeighbor(example), neighbor)
  assert.deepEqual(await example.diagnostics(session.id), [
    { phase: 'settlement', epoch: 1, code: 'additional-effects' },
  ])

  withDatabase(example.databasePath, false, (db) =>
    db.exec('DROP TRIGGER accidental_settlement_update'),
  )
  assert.equal((await recoverData(example, session.id)).reason, 'observation-pending')
  await assertObservedByProcess(example, session.id, 'recovered')
  assert.deepEqual(example.journal.pending(), [])
  assert.deepEqual(fixtureIds(example), [controlId])
})

test('reports an absent baseline through the independent observer and releases the area after retry', async (t) => {
  const example = await setup(t)
  const session = prepareData(example.journal, example.policy, fixturePlan(), example.adapter)
  const attempt = await session.run(writeOrder)
  assert.equal(attempt.cleanup.reason, 'observation-pending')
  assert.deepEqual(await example.diagnostics(session.id), [])

  const baseline = join(example.directory, baselineReference)
  const backup = baseline + '.backup'
  await rename(baseline, backup)
  const { receipt, stderr } = assertBaselineRejectedByProcess(example, session.id)
  const expected = { phase: 'observation', epoch: 1, code: 'baseline-read-failed' }
  const diagnostics = [expected]
  assert.ok(stderr.split(/\r?\n/).includes(JSON.stringify({ receipt, diagnostics })), stderr)
  assert.deepEqual(await example.diagnostics(session.id), diagnostics)
  const persisted = await readFile(
    join(example.directory, 'diagnostics-' + session.id + '.jsonl'),
    'utf8',
  )
  assert.equal(
    persisted,
    JSON.stringify({ phase: 'observation', epoch: 1, code: expected.code }) + '\n',
  )

  await mkdir(baseline)
  assertBaselineRejectedByProcess(example, session.id)
  await rmdir(baseline)
  await rename(backup, baseline)
  await assertObservedByProcess(example, session.id, 'clean')
  assert.deepEqual(example.journal.pending(), [])
  assert.deepEqual(await example.diagnostics(session.id), [expected, expected])
})

test('isolates the area when the read-only observer detects changed control data', async (t) => {
  const example = await setup(t)
  const session = prepareData(example.journal, example.policy, fixturePlan(), example.adapter)
  const attempt = await session.run(writeOrder)
  assert.equal(attempt.cleanup.reason, 'observation-pending')
  withDatabase(example.databasePath, false, (db) =>
    db.prepare('UPDATE fixtures SET quantity = ? WHERE id = ?').run(9, controlId),
  )
  const observed = await observe(example, session.id)
  assert.equal(observed.state, 'failed')
  assert.equal(observed.reason, 'control-damage')
  assert.equal(example.journal.pending().length, 1)
})
