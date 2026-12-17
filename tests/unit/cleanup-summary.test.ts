import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { test } from 'node:test'

import type { CleanupSummary } from '../../src/modules/automation/api/cleanup-summary.js'
import { summarizeCleanup } from '../../src/modules/automation/api/cleanup-summary.js'
import type {
  CleanupReceipt,
  DataAdapter,
  DataJournal,
  DataObserver,
  DataPlan,
  DataPolicy,
} from '../../src/modules/automation/api/data/index.js'
import {
  observeCleanup,
  openDataJournal,
  prepareData,
} from '../../src/modules/automation/api/data/index.js'

type SummaryJournal = Pick<DataJournal, 'history' | 'receipt'>
type JournalEvent = ReturnType<DataJournal['history']>[number]

const reservation = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e'
const at = 1_800_000_000_000
const maxAgeMs = 60_000
const unavailable: CleanupSummary = { schema: 1, status: 'unavailable' }

function proof(overrides: Partial<CleanupReceipt> = {}): CleanupReceipt {
  return {
    schema: 1,
    reservation,
    target: 'synthetic-target',
    area: 'area-1',
    identity: { mission: 'm', suite: 's', worker: 'w', case: 'c', attempt: '1' },
    state: 'clean',
    reason: null,
    recovered: false,
    resources: [
      { key: 'first', id: 'id-1', reference: reservation + ':0', stage: 'undone' },
      { key: 'second', id: 'id-2', reference: reservation + ':1', stage: 'undone' },
    ],
    settlement: 'workers/drained',
    observation: 'observer/audit-1',
    abandonment: null,
    ...overrides,
  }
}

function journalOf(current: CleanupReceipt | undefined, events: JournalEvent[]): SummaryJournal {
  return { receipt: () => current, history: () => events }
}

function finished(receipt: CleanupReceipt, eventAt = at): SummaryJournal {
  return journalOf(receipt, [
    { event: 'reserved', at: eventAt - 10, receipt: proof({ state: 'pending' }) },
    { event: receipt.state, at: eventAt, receipt },
  ])
}

function withClock(t: TestContext, now: number) {
  t.mock.timers.enable({ apis: ['Date'], now })
}

test('discloses only state and resource count for a fresh clean proof', (t) => {
  withClock(t, at + maxAgeMs - 1)
  assert.deepEqual(summarizeCleanup(finished(proof()), reservation, maxAgeMs), {
    schema: 1,
    status: 'available',
    state: 'clean',
    resources: 2,
  })
})

test('counts restored resources and ignores untouched plans', (t) => {
  withClock(t, at)
  const planned = {
    key: 'unused',
    id: null,
    reference: reservation + ':2',
    stage: 'planned',
  } as const
  const partial = proof({ resources: [...proof().resources, planned] })
  assert.deepEqual(summarizeCleanup(finished(partial), reservation, maxAgeMs), {
    schema: 1,
    status: 'available',
    state: 'clean',
    resources: 2,
  })
  const empty = finished(proof({ resources: [planned] }))
  assert.deepEqual(summarizeCleanup(empty, reservation, maxAgeMs), unavailable)
})

test('discloses a recovered proof with a consistent recovery flag', (t) => {
  withClock(t, at)
  const receipt = proof({ state: 'recovered', recovered: true, abandonment: 'supervisor/exit' })
  assert.deepEqual(summarizeCleanup(finished(receipt), reservation, maxAgeMs), {
    schema: 1,
    status: 'available',
    state: 'recovered',
    resources: 2,
  })
})

test('treats age equal to the window and future timestamps as unavailable', (t) => {
  withClock(t, at + maxAgeMs)
  assert.deepEqual(summarizeCleanup(finished(proof()), reservation, maxAgeMs), unavailable)
  t.mock.timers.setTime(at - 1)
  assert.deepEqual(summarizeCleanup(finished(proof()), reservation, maxAgeMs), unavailable)
})

test('rejects invalid windows and reservations before reading the journal', (t) => {
  withClock(t, at)
  let reads = 0
  const counted: SummaryJournal = {
    receipt: () => {
      reads += 1
      return proof()
    },
    history: () => {
      reads += 1
      return []
    },
  }
  for (const window of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])
    assert.deepEqual(summarizeCleanup(counted, reservation, window), unavailable)
  for (const id of ['', '../journal', reservation.toUpperCase()])
    assert.deepEqual(summarizeCleanup(counted, id, maxAgeMs), unavailable)
  assert.equal(reads, 0)
})

test('fails closed for unfinished, inconsistent or incomplete proofs', (t) => {
  withClock(t, at)
  const variants: Partial<CleanupReceipt>[] = [
    { state: 'pending', reason: 'observation-pending' },
    { state: 'failed', reason: 'observer-failed' },
    { state: 'no-write', resources: [] },
    { observation: null },
    { settlement: null },
    { recovered: true },
    { state: 'recovered', recovered: false },
    { reason: 'not-finalized' },
    { reservation: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4f' },
    { resources: [{ key: 'first', id: 'id-1', reference: reservation + ':0', stage: 'ready' }] },
  ]
  for (const variant of variants) {
    const journal = finished(proof(variant))
    assert.deepEqual(summarizeCleanup(journal, reservation, maxAgeMs), unavailable)
  }
})

test('uses only the latest event and requires it to match the current receipt', (t) => {
  withClock(t, at)
  const reread = proof({ state: 'pending', reason: 'observation-pending', recovered: true })
  const newerEvent = { event: 'recovery-started', at, receipt: reread }
  const stale = journalOf(reread, [{ event: 'clean', at: at - 5, receipt: proof() }, newerEvent])
  const drifted = journalOf(proof({ observation: 'observer/audit-2' }), [
    { event: 'clean', at, receipt: proof() },
  ])
  const renamed = journalOf(proof(), [{ event: 'quiescent-before-cleanup', at, receipt: proof() }])
  const empty = [journalOf(undefined, []), journalOf(proof(), [])]
  for (const journal of [stale, drifted, renamed, ...empty])
    assert.deepEqual(summarizeCleanup(journal, reservation, maxAgeMs), unavailable)
})

test('hides journal failures without exposing error details', (t) => {
  withClock(t, at)
  const broken: SummaryJournal = {
    receipt: () => {
      throw new Error('secret path C:/private/journal.sqlite')
    },
    history: () => [],
  }
  assert.deepEqual(summarizeCleanup(broken, reservation, maxAgeMs), unavailable)
})

const target = { id: 'synthetic', origin: 'http://127.0.0.1:4999', authorization: 'local-lab' }
const policy: DataPolicy = {
  target,
  adapter: 'synthetic-fixtures',
  observer: 'synthetic-supervisor',
  routines: [{ id: 'prepare-record', revision: '1', kind: 'record', mode: 'create' }],
}
const plan: DataPlan = {
  target: target.id,
  identity: { mission: 'mission', suite: 'api', worker: 'worker-1', case: 'record', attempt: '1' },
  area: 'lane-1',
  baseline: 'empty',
  leaseMs: 60_000,
  stabilizationMs: 0,
  resources: [{ key: 'record', mode: 'create', routine: 'prepare-record', dependencies: [] }],
}

function syntheticAdapter(): DataAdapter {
  const records = new Map<string, string>()
  return {
    id: policy.adapter,
    target,
    async write(context) {
      records.set(context.reference, 'id-' + context.reference)
      return 'id-' + context.reference
    },
    async lookup(context) {
      const id = records.get(context.reference)
      return id
        ? { state: 'found', id, reference: context.reference, area: plan.area, kind: 'record' }
        : { state: 'absent' }
    },
    async settle() {
      return { status: 'settled', evidence: 'workers/drained' }
    },
    async undo(context) {
      records.delete(context.reference)
    },
  }
}

const observer: DataObserver = {
  id: policy.observer,
  async verify() {
    const checks = { quiescent: true, baselineRestored: true, controlsUnchanged: true }
    return { status: 'observed', evidence: 'audit-1', stableForMs: 0, ...checks }
  },
}

test('summarizes a real synthetic journal and expires it under a mocked clock', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'qa-cleanup-summary-'))
  t.after(async () => rm(directory, { force: true, recursive: true }))
  const journal = openDataJournal(join(directory, 'journal'))
  const adapter = syntheticAdapter()
  const session = prepareData(journal, policy, plan, adapter)
  await session.run(async ({ write }) => write('record'))
  assert.deepEqual(summarizeCleanup(journal, session.id, maxAgeMs), unavailable)
  const receipt = await observeCleanup({ journal, policy, adapter }, session.id, observer)
  assert.equal(receipt.state, 'clean')
  assert.deepEqual(summarizeCleanup(journal, session.id, maxAgeMs), {
    schema: 1,
    status: 'available',
    state: 'clean',
    resources: 1,
  })
  const latest = journal.history(session.id).at(-1)
  assert.ok(latest)
  withClock(t, latest.at + maxAgeMs)
  assert.deepEqual(summarizeCleanup(journal, session.id, maxAgeMs), unavailable)
})
