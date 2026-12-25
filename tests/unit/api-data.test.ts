import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'

import type {
  DataAdapter,
  DataObserver,
  DataPlan,
  DataPolicy,
  RecoveryAuthority,
  ResourceContext,
} from '../../src/modules/automation/api/data/index.js'
import {
  dataAttemptKey,
  observeCleanup,
  openDataJournal,
  prepareData,
  recoverData,
} from '../../src/modules/automation/api/data/index.js'

const target = {
  id: 'warehouse',
  origin: 'http://127.0.0.1:4100',
  authorization: 'warehouse-local',
}
const policy: DataPolicy = {
  target,
  adapter: 'warehouse-fixtures',
  observer: 'warehouse-supervisor',
  routines: [
    { id: 'prepare-order', revision: '1', kind: 'order', mode: 'create' },
    { id: 'prepare-item', revision: '2', kind: 'item', mode: 'create' },
    { id: 'prepare-stock', revision: '1', kind: 'stock', mode: 'restore' },
  ],
}
const plan: DataPlan = {
  target: 'warehouse',
  identity: { mission: 'mission', suite: 'api', worker: 'worker-1', case: 'stock', attempt: '1' },
  area: 'lane-1',
  baseline: 'initial-inventory',
  leaseMs: 60_000,
  stabilizationMs: 100,
  resources: [
    {
      key: 'stock',
      mode: 'restore',
      routine: 'prepare-stock',
      dependencies: [],
      reference: 'leased-stock',
      baseline: 'ten',
    },
    { key: 'order', mode: 'create', routine: 'prepare-order', dependencies: ['stock'] },
    { key: 'item', mode: 'create', routine: 'prepare-item', dependencies: ['order'] },
  ],
}
const observer: DataObserver = {
  id: policy.observer,
  async verify() {
    return {
      status: 'observed',
      evidence: 'audit-1',
      quiescent: true,
      stableForMs: 100,
      baselineRestored: true,
      controlsUnchanged: true,
    }
  },
}
const authority: RecoveryAuthority = {
  id: policy.observer,
  async confirmAbandoned() {
    return 'supervisor/process-exited'
  },
}

interface Fixture {
  id: string
  reference: string
  area: string
  kind: string
  baseline?: string
}

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'qa-api-data-'))
  t.after(async () => rm(directory, { force: true, recursive: true }))
  const journal = openDataJournal(join(directory, 'journal'))
  const data = new Map<string, Fixture>()
  const undone: string[] = []
  const neighbor = { id: 'neighbor', reference: 'neighbor', area: 'lane-2', kind: 'order' }
  const stock = {
    id: 'stock-123',
    reference: 'leased-stock',
    area: plan.area,
    kind: 'stock',
    baseline: 'ten',
  }
  data.set('neighbor', neighbor)
  data.set('leased-stock', stock)
  const adapter: DataAdapter = {
    id: policy.adapter,
    target,
    async write(context, existing) {
      const previous = data.get(context.reference)
      const entry =
        existing && previous
          ? { ...previous, baseline: 'seven' }
          : {
              id: 'id-' + context.reference,
              reference: context.reference,
              area: context.plan.area,
              kind: context.routine.kind,
            }
      data.set(entry.reference, entry)
      return entry.id
    },
    async lookup(context) {
      const entry = data.get(context.reference)
      return entry ? { state: 'found', ...entry } : { state: 'absent' }
    },
    async settle() {
      return { status: 'settled', evidence: 'workers/drained' }
    },
    async undo(context, found) {
      const current = data.get(context.reference)
      assert.ok(current)
      assert.equal(current.id, found.id)
      if (context.resource.mode === 'restore')
        data.set(context.reference, { ...current, baseline: context.resource.baseline })
      else data.delete(context.reference)
      undone.push(context.resource.key)
    },
  }
  return { directory, journal, adapter, data, undone, stock, neighbor }
}

function orderOnly(options: Partial<DataPlan> = {}): DataPlan {
  return {
    ...plan,
    resources: [{ key: 'order', mode: 'create', routine: 'prepare-order', dependencies: [] }],
    ...options,
  }
}

test('preserves the original assertion error and requires an independent cleanup observation', async (t) => {
  const { journal, adapter, data, undone, stock, neighbor } = await fixture(t)
  const error = new Error('business assertion differed')
  const session = prepareData(journal, policy, plan, adapter)
  const attempt = await session.run(async ({ write, effect }) => {
    await write('stock')
    const order = await write('order')
    const item = await write('item')
    await effect(['order', 'item'], async (ids, owner) => {
      assert.deepEqual(ids, { order, item })
      assert.equal(owner.epoch, 1)
      throw error
    })
  })
  assert.equal(attempt.outcome === 'interrupted' && attempt.error, error)
  assert.equal(attempt.cleanup.reason, 'observation-pending')
  assert.deepEqual(undone, ['item', 'order', 'stock'])
  assert.deepEqual(data.get('neighbor'), neighbor)
  assert.deepEqual(data.get('leased-stock'), stock)
  const next = orderOnly({ identity: { ...plan.identity, attempt: '2' } })
  assert.throws(() => prepareData(journal, policy, next, adapter), /already reserved/)
  await assert.rejects(
    observeCleanup({ journal, policy, adapter }, session.id, { ...observer, id: adapter.id }),
    /reviewed policy/,
  )
  const receipt = await observeCleanup({ journal, policy, adapter }, session.id, observer)
  assert.equal(receipt.state, 'clean')
  assert.equal(receipt.settlement, 'workers/drained')
  assert.equal(receipt.observation, 'audit-1')
  assert.deepEqual(await recoverData({ journal, policy, adapter }, session.id), receipt)
  assert.deepEqual(undone, ['item', 'order', 'stock'])
  assert.deepEqual(journal.pending(), [])
  assert.throws(() => prepareData(journal, policy, plan, adapter), /attempt was reused/)
  assert.ok(prepareData(journal, policy, next, adapter))
  const events = journal.history(session.id).map(({ event }) => event)
  assert.deepEqual(events.slice(0, 5), [
    'reserved',
    'run-started',
    'write-intent',
    'write-response',
    'resource-ready',
  ])
  assert.equal(events.filter((event) => event === 'effect-intent').length, 1)
})

test('rejects an external target, unreviewed routines, and capability drift before writing', async (t) => {
  const { journal, adapter, data } = await fixture(t)
  const remote = { ...target, origin: 'http://192.0.2.1' }
  assert.throws(
    () =>
      prepareData(journal, { ...policy, target: remote }, orderOnly(), {
        ...adapter,
        target: remote,
      }),
    /authorized local/,
  )
  assert.throws(
    () => prepareData(journal, { ...policy, routines: [] }, orderOnly(), adapter),
    /outside the plan authorization/,
  )
  assert.throws(
    () =>
      prepareData(journal, policy, { ...plan, resources: [...plan.resources].reverse() }, adapter),
    /valid plan/,
  )
  const mutable = { ...policy, routines: policy.routines.map((routine) => ({ ...routine })) }
  const session = prepareData(journal, mutable, orderOnly(), adapter)
  const order = mutable.routines.find((routine) => routine.id === 'prepare-order')
  assert.ok(order)
  order.revision = '3'
  await assert.rejects(
    session.run(async ({ write }) => write('order')),
    /routine revision changed/,
  )
  assert.equal(data.size, 2)
  assert.equal(journal.receipt(session.id)?.state, 'pending')
})

test('resumes late cleanup without deleting any resource while ownership is ambiguous', async (t) => {
  const { journal, adapter, data, undone } = await fixture(t)
  const settle = adapter.settle
  const lookup = adapter.lookup
  const write = adapter.write
  const connectionError = new Error('response lost after creating data')
  adapter.settle = async () => ({ status: 'pending' })
  adapter.write = async (context, existing) => {
    await write(context, existing)
    throw connectionError
  }
  const session = prepareData(journal, policy, orderOnly(), adapter)
  const attempt = await session.run(async (actions) => actions.write('order'))
  assert.equal(attempt.outcome === 'interrupted' && attempt.error, connectionError)
  assert.equal(attempt.cleanup.reason, 'settlement-pending')
  adapter.settle = settle
  adapter.lookup = async () => ({ state: 'ambiguous' })
  const ambiguous = await recoverData({ journal, policy, adapter }, session.id)
  assert.equal(ambiguous.reason, 'ambiguous-ownership')
  assert.equal(ambiguous.resources[0]?.id, null)
  assert.equal(data.size, 3)
  assert.deepEqual(undone, [])
  adapter.lookup = lookup
  const recovered = await recoverData({ journal, policy, adapter }, session.id)
  assert.equal(recovered.reason, 'observation-pending')
  const short: DataObserver = {
    ...observer,
    async verify() {
      return {
        status: 'observed',
        evidence: 'short-window',
        quiescent: true,
        stableForMs: 99,
        baselineRestored: true,
        controlsUnchanged: true,
      }
    },
  }
  assert.equal(
    (await observeCleanup({ journal, policy, adapter }, session.id, short)).state,
    'pending',
  )
  assert.equal(journal.pending().length, 1)
  assert.equal(
    (await observeCleanup({ journal, policy, adapter }, session.id, observer)).state,
    'recovered',
  )
  assert.deepEqual(undone, ['order'])
})

test('refuses removal when the response and observed resource IDs disagree', async (t) => {
  const { journal, adapter, data, undone } = await fixture(t)
  const write = adapter.write
  adapter.write = async (context, existing) => {
    await write(context, existing)
    return 'different-id'
  }
  const session = prepareData(journal, policy, orderOnly(), adapter)
  const attempt = await session.run(async (actions) => actions.write('order'))
  assert.equal(attempt.outcome, 'interrupted')
  assert.equal(attempt.cleanup.reason, 'ambiguous-ownership')
  assert.equal(data.size, 3)
  assert.deepEqual(undone, [])
})

test('binds a canonical data attempt to one reservation across workers and areas', async (t) => {
  const { journal, adapter } = await fixture(t)
  const source = { delivery: 'qa', testRevision: 'v1', caseId: 'stock', run: '["run",0,0]' }
  const identity = { ...plan.identity, attempt: dataAttemptKey(source) }
  const first = prepareData(journal, policy, orderOnly({ identity }), adapter)
  const other = openDataJournal(journal.directory)
  const competing = orderOnly({ area: 'lane-2', identity: { ...identity, worker: 'worker-2' } })
  const reserve = () => prepareData(other, policy, competing, adapter)
  assert.throws(reserve, /attempt was reused/)
  assert.equal(journal.pending().length, 1)
  await first.run(async () => 'no write')
  assert.throws(reserve, /attempt was reused/)
  const retry = dataAttemptKey({ ...source, run: '["run",0,1]' })
  const next = prepareData(
    other,
    policy,
    orderOnly({ identity: { ...identity, attempt: retry } }),
    adapter,
  )
  assert.equal((await next.run(async () => 'no write')).cleanup.state, 'no-write')
})

test('keeps parallel fixture areas independent and records no-write separately', async (t) => {
  const { journal, adapter } = await fixture(t)
  const first = prepareData(journal, policy, orderOnly(), adapter)
  const second = prepareData(
    journal,
    policy,
    orderOnly({ area: 'lane-2', identity: { ...plan.identity, worker: 'worker-2' } }),
    adapter,
  )
  const [written, readOnly] = await Promise.all([
    first.run(async ({ write }) => write('order')),
    second.run(async () => 'read only'),
  ])
  assert.equal(written.cleanup.reason, 'observation-pending')
  assert.equal(readOnly.cleanup.state, 'no-write')
  assert.deepEqual(
    journal.pending().map(({ reservation }) => reservation),
    [first.id],
  )
  await assert.rejects(
    second.run(async () => 'repeat'),
    /already used/,
  )
})

test('keeps the area reserved after independent observation detects damage', async (t) => {
  const { journal, adapter } = await fixture(t)
  const session = prepareData(journal, policy, orderOnly(), adapter)
  await session.run(async ({ write }) => write('order'))
  const damaged: DataObserver = {
    ...observer,
    async verify() {
      return {
        status: 'observed',
        evidence: 'control-changed',
        quiescent: true,
        stableForMs: 100,
        baselineRestored: true,
        controlsUnchanged: false,
      }
    },
  }
  const receipt = await observeCleanup({ journal, policy, adapter }, session.id, damaged)
  assert.equal(receipt.state, 'failed')
  assert.equal(receipt.reason, 'control-damage')
  assert.deepEqual(
    await observeCleanup({ journal, policy, adapter }, session.id, observer),
    receipt,
  )
  assert.deepEqual(await recoverData({ journal, policy, adapter }, session.id), receipt)
  assert.equal(journal.pending().length, 1)
})

test(
  'allows two active writes in different areas while preserving each ownership reference',
  { timeout: 5_000 },
  async (t) => {
    const { journal, adapter, data } = await fixture(t)
    const delegate = adapter.write
    const rendezvous = Promise.withResolvers<void>()
    const activeAreas = new Set<string>()
    adapter.write = async (context, existing) => {
      activeAreas.add(context.plan.area)
      if (activeAreas.size === 2) rendezvous.resolve()
      await rendezvous.promise
      return delegate(context, existing)
    }
    const first = prepareData(journal, policy, orderOnly(), adapter)
    const second = prepareData(
      journal,
      policy,
      orderOnly({
        area: 'lane-2',
        identity: { ...plan.identity, worker: 'worker-2' },
      }),
      adapter,
    )
    const [left, right] = await Promise.all([
      first.run(async (actions) => actions.write('order')),
      second.run(async (actions) => actions.write('order')),
    ])
    assert.deepEqual(activeAreas, new Set(['lane-1', 'lane-2']))
    assert.equal(left.outcome, 'completed')
    assert.equal(right.outcome, 'completed')
    assert.notEqual(left.cleanup.resources[0]?.reference, right.cleanup.resources[0]?.reference)
    assert.equal(left.cleanup.reason, 'observation-pending')
    assert.equal(right.cleanup.reason, 'observation-pending')
    assert.equal(data.size, 2)
  },
)

test('rejects a stale runner after recovery replaces its original reservation owner', async (t) => {
  const { journal, adapter, data } = await fixture(t)
  const session = prepareData(journal, policy, orderOnly({ leaseMs: 20 }), adapter)
  await setTimeout(30)
  const discarded = await recoverData({ journal, policy, adapter }, session.id, authority)
  assert.equal(discarded.state, 'no-write')
  assert.equal(discarded.recovered, true)
  await assert.rejects(
    session.run(async (actions) => actions.write('order')),
    /fenced/,
  )
  assert.equal(data.size, 2)
})

test('drains an unawaited action before finalizing and preserves the setup interruption', async (t) => {
  const { journal, adapter, undone } = await fixture(t)
  const write = adapter.write
  const started = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  adapter.write = async (context, existing) => {
    started.resolve()
    await resume.promise
    return write(context, existing)
  }
  const session = prepareData(journal, policy, orderOnly(), adapter)
  const execution = session.run(async (actions) => {
    void actions.write('order')
    await started.promise
  })
  await started.promise
  assert.equal(journal.receipt(session.id)?.resources[0]?.stage, 'intent')
  assert.deepEqual(undone, [])
  resume.resolve()
  const result = await execution
  assert.equal(result.outcome, 'interrupted')
  if (result.outcome === 'interrupted') assert.match(String(result.error), /still in progress/)
  assert.deepEqual(undone, ['order'])
  assert.equal(result.cleanup.reason, 'observation-pending')
})
function crashWorker(point: string) {
  return `
  import { unlink, writeFile, readFile } from 'node:fs/promises'
  import { join } from 'node:path'
  import { openDataJournal, prepareData } from ${JSON.stringify(new URL('../../src/modules/automation/api/data/index.ts', import.meta.url).href)}
  const directory = process.argv[2]
  const path = join(directory, 'resource.json')
  async function stopAtCrashPoint() {
    process.send({ reservation: session.id, leaseUntil: started + 500 })
    // The timer holds the promise. Unreachable, it was collected with the session and its lock.
    await new Promise((resume) => { setInterval(() => process.connected || resume(), 1000) })
  }
  const adapter = {
    id: ${JSON.stringify(policy.adapter)}, target: ${JSON.stringify(target)},
    async write(context) {
      await writeFile(path, JSON.stringify({
        id: 'created-before-crash', reference: context.reference, area: context.plan.area, kind: context.routine.kind,
      }))
      if (${JSON.stringify(point)} === 'write') await stopAtCrashPoint()
      return 'created-before-crash'
    },
    async lookup() {
      try { return { state: 'found', ...JSON.parse(await readFile(path, 'utf8')) } }
      catch (error) { if (error.code === 'ENOENT') return { state: 'absent' }; throw error }
    },
    async settle() { return { status: 'settled', evidence: 'in-flight-drained' } },
    async undo() { await unlink(path); await stopAtCrashPoint() },
  }
  const journal = openDataJournal(join(directory, 'journal'))
  const session = prepareData(journal, ${JSON.stringify(policy)}, ${JSON.stringify(orderOnly({ leaseMs: 500 }))}, adapter)
  const started = Date.now()
  await session.run(async ({ write }) => write('order'))
  `
}

function durableAdapter(path: string, adapter: DataAdapter, removed: string[]) {
  return {
    ...adapter,
    async lookup() {
      try {
        const data: unknown = JSON.parse(await readFile(path, 'utf8'))
        assert.ok(data && typeof data === 'object' && 'id' in data && typeof data.id === 'string')
        assert.ok('reference' in data && typeof data.reference === 'string')
        assert.ok('area' in data && typeof data.area === 'string')
        assert.ok('kind' in data && typeof data.kind === 'string')
        return {
          state: 'found',
          id: data.id,
          reference: data.reference,
          area: data.area,
          kind: data.kind,
        } as const
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
          return { state: 'absent' } as const
        throw error
      }
    },
    async undo(_context: ResourceContext, owned: { id: string }) {
      await rm(path)
      removed.push(owned.id)
    },
  } satisfies DataAdapter
}

for (const point of ['write', 'undo']) {
  test(
    'recovers a killed worker during ' + point + ' only after confirming abandonment',
    { timeout: 15_000 },
    async (t) => {
      const { directory, journal, adapter } = await fixture(t)
      const script = join(directory, 'crash.mjs')
      const path = join(directory, 'resource.json')
      await writeFile(script, crashWorker(point))
      const child = fork(script, [directory], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
      t.after(() => {
        if (child.exitCode === null) child.kill()
      })
      const [message]: unknown[] = await once(child, 'message')
      assert.ok(
        message &&
          typeof message === 'object' &&
          'reservation' in message &&
          typeof message.reservation === 'string',
      )
      assert.ok('leaseUntil' in message && typeof message.leaseUntil === 'number')
      const id = message.reservation
      assert.equal(
        journal.receipt(id)?.resources[0]?.stage,
        point === 'write' ? 'intent' : 'undoing',
      )
      const removed: string[] = []
      const reconnected = durableAdapter(path, adapter, removed)
      await setTimeout(Math.max(0, message.leaseUntil - Date.now() + 10))
      await assert.rejects(
        recoverData({ journal, policy, adapter: reconnected }, id, authority),
        /locked or unavailable/,
      )
      const closed = once(child, 'exit')
      assert.equal(child.kill(), true)
      await closed
      await assert.rejects(
        recoverData({ journal, policy, adapter: reconnected }, id),
        /abandonment confirmation/,
      )
      await assert.rejects(
        recoverData({ journal, policy, adapter: reconnected }, id, {
          ...authority,
          async confirmAbandoned() {
            return null
          },
        }),
        /could not be confirmed/,
      )
      const recovery = await recoverData({ journal, policy, adapter: reconnected }, id, authority)
      assert.equal(recovery.reason, 'observation-pending')
      assert.equal(recovery.abandonment, 'supervisor/process-exited')
      assert.equal(recovery.resources[0]?.id, 'created-before-crash')
      assert.deepEqual(removed, point === 'write' ? ['created-before-crash'] : [])
      await assert.rejects(readFile(path), { code: 'ENOENT' })
      assert.equal(
        (await observeCleanup({ journal, policy, adapter: reconnected }, id, observer)).state,
        'recovered',
      )
    },
  )
}

test('rechecks ownership after a late effect and never deletes a replacement with a different ID', async (t) => {
  for (const replaced of [false, true]) {
    const { journal, adapter, data, undone, neighbor } = await fixture(t)
    const access = { journal, policy, adapter }
    const session = prepareData(journal, policy, orderOnly(), adapter)
    const run = await session.run(async ({ write }) => write('order'))
    const first = run.cleanup.resources[0]
    assert.ok(first?.id)
    const id = replaced ? 'unrelated' : first.id
    data.set(first.reference, { id, reference: first.reference, kind: 'order', area: plan.area })
    const observed = await observeCleanup(access, session.id, {
      id: policy.observer,
      async verify() {
        return {
          status: 'observed',
          quiescent: true,
          stableForMs: 200,
          baselineRestored: false,
          controlsUnchanged: true,
          evidence: 'audit-late',
        }
      },
    })
    assert.equal(observed.reason, 'observation-mismatch')
    const retry = await recoverData(access, session.id)
    assert.equal(retry.observation, null)
    assert.equal(retry.reason, replaced ? 'ambiguous-ownership' : 'observation-pending')
    assert.equal(data.has(first.reference), replaced)
    assert.equal(undone.length, replaced ? 1 : 2)
    assert.deepEqual(data.get('neighbor'), neighbor)
    const final = await observeCleanup(access, session.id, observer)
    assert.equal(final.state, replaced ? 'pending' : 'recovered')
  }
})
