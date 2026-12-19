import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import {
  applyRetention,
  consultMemory,
  createLedger,
  loadLedger,
  type MemoryCheck,
  type MemoryFact,
  type MemoryLedger,
  memoryView,
  reconcileFact,
  recordFact,
  renameFact,
  restoreToSandbox,
  retireFact,
  saveLedger,
  setComponent,
  writeBackup,
} from '../../src/context/knowledge/memory.js'
import { digest } from '../../src/core/shared/hash.js'

const product = { organization: 'org-a', scope: 'billing', product: 'orders' }
const subject = {
  product,
  delivery: 'd-08',
  components: [{ id: 'api', version: '2.0' }],
  claim: { key: 'fee', value: '5%' },
}
const confirmation: MemoryCheck = {
  source: { id: 'suite-a', kind: 'test', revision: 'r7' },
  checkedOn: '2026-12-05',
  evidence: digest('suite-a run'),
  subject,
}
const fee: MemoryFact = {
  id: 'fee-rate',
  class: 'rule',
  product,
  component: { id: 'api', version: '2.0' },
  delivery: 'd-08',
  source: { id: 'tk-1', kind: 'ticket', revision: 'r1' },
  revision: 1,
  statement: 'Orders charge a 5% fee',
  claim: { key: 'fee', value: '5%' },
  recordedOn: '2026-12-01',
  validFrom: '2026-12-01',
  validTo: '2027-06-01',
  evidence: [digest('synthetic order run')],
  confirmation,
}
const labelClaim = { key: 'label', value: 'Fee' }
const label: MemoryFact = {
  ...fee,
  id: 'label',
  claim: labelClaim,
  confirmation: { ...confirmation, subject: { ...subject, claim: labelClaim } },
}

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-memory-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const live = join(root, 'live')
  const ledger = [fee, label].reduce(recordFact, setComponent(createLedger(product), fee.component))
  saveLedger(live, ledger)
  const backup = join(root, 'backup.json')
  writeBackup(backup, ledger, '2026-12-10')
  // The revocation happens after the backup was taken.
  saveLedger(live, retireFact(ledger, 'label', '2026-12-12', 'Label rule withdrawn'))
  return { root, live, backup, sandbox: join(root, 'sandbox') }
}

test('a restored backup is quarantined and keeps later revocations', (t) => {
  const paths = workspace(t)
  const before = readFileSync(join(paths.live, 'memory.json'), 'utf8')
  const restored = restoreToSandbox(paths)
  assert.equal(readFileSync(join(paths.live, 'memory.json'), 'utf8'), before)
  assert.deepEqual(loadLedger(paths.sandbox), restored)
  assert.deepEqual(restored.quarantine, [{ id: 'fee-rate', takenOn: '2026-12-10' }])
  assert.deepEqual(
    restored.retired.map((entry) => entry.id),
    ['label'],
  )
  const view = memoryView(restored, '2026-12-15')
  assert.deepEqual(consultMemory(view, 'fee'), {
    status: 'pending',
    factIds: ['fee-rate'],
    reasons: ['restored'],
  })
  assert.deepEqual(consultMemory(view, 'label'), { status: 'unknown' })
})

test('only an independent, current check outside the backup lifts the quarantine', (t) => {
  const restored = restoreToSandbox(workspace(t))
  const fresh: MemoryCheck = {
    source: { id: 'suite-c', kind: 'test', revision: 'r9' },
    checkedOn: '2026-12-14',
    evidence: digest('new independent run'),
    subject,
  }
  assert.throws(() => reconcileFact(restored, 'fee-rate', confirmation), /reuse remembered/)
  const stale = { ...fresh, checkedOn: '2026-12-09' }
  assert.throws(() => reconcileFact(restored, 'fee-rate', stale), /postdate/)
  const ticket: MemoryCheck = { ...fresh, source: { id: 'tk-9', kind: 'ticket', revision: 'r1' } }
  assert.throws(() => reconcileFact(restored, 'fee-rate', ticket), /independent/)
  assert.throws(() => reconcileFact(restored, 'unknown', fresh), /Unknown/)
  assert.throws(() => reconcileFact(restored, 'label', fresh), /Unknown/)
  const reconciled = reconcileFact(restored, 'fee-rate', fresh)
  assert.deepEqual(reconciled.quarantine, [])
  const advice = consultMemory(memoryView(reconciled, '2026-12-15'), 'fee')
  assert.deepEqual(advice, { status: 'trusted', value: '5%', factId: 'fee-rate' })
  assert.equal(reconciled.facts.filter((fact) => fact.id === 'fee-rate').length, 2)
})

test('an unrelated or replayed check keeps a restored fact in quarantine', (t) => {
  const restored = restoreToSandbox(workspace(t))
  const fresh: MemoryCheck = {
    source: { id: 'suite-c', kind: 'test', revision: 'r9' },
    checkedOn: '2026-12-14',
    evidence: digest('unrelated run'),
    subject,
  }
  const unrelated = [
    { ...subject, product: { ...product, organization: 'org-b' } },
    { ...subject, delivery: 'd-09' },
    { ...subject, components: [{ id: 'api', version: '2.1' }] },
    { ...subject, claim: labelClaim },
  ]
  for (const other of unrelated)
    assert.throws(() => reconcileFact(restored, 'fee-rate', { ...fresh, subject: other }), /bound/)
  // A new revision that only carries the remembered confirmation does not lift the quarantine.
  const replayed = recordFact(restored, { ...fee, revision: 2, recordedOn: '2026-12-14' })
  assert.deepEqual(
    replayed.quarantine.map((entry) => entry.id),
    ['fee-rate'],
  )
  const view = memoryView(replayed, '2026-12-15')
  assert.deepEqual(consultMemory(view, 'fee'), {
    status: 'pending',
    factIds: ['fee-rate'],
    reasons: ['restored'],
  })
  // The revoked fact stays out of the sandbox and cannot be recorded back.
  assert.throws(() => recordFact(restored, { ...label, revision: 2 }), /Retired/)
})

test('restore fails closed on unsafe targets and damaged or foreign backups', (t) => {
  const paths = workspace(t)
  assert.throws(() => restoreToSandbox({ ...paths, sandbox: paths.live }), /separate sandbox/)
  restoreToSandbox(paths)
  assert.throws(() => restoreToSandbox(paths), /already holds/)
  const sealed = readFileSync(paths.backup, 'utf8')
  const damaged = join(paths.root, 'damaged.json')
  writeFileSync(damaged, sealed.replace(/"seal":"[a-f0-9]{64}"/, `"seal":"${digest('other')}"`))
  const fresh = { ...paths, sandbox: join(paths.root, 'second') }
  assert.throws(() => restoreToSandbox({ ...fresh, backup: damaged }), /Damaged/)
  writeFileSync(damaged, JSON.stringify({ format: 'other' }))
  assert.throws(() => restoreToSandbox({ ...fresh, backup: damaged }), /format/)
  const foreign = join(paths.root, 'foreign.json')
  writeBackup(foreign, createLedger({ ...product, organization: 'org-b' }), '2026-12-10')
  assert.throws(() => restoreToSandbox({ ...fresh, backup: foreign }), /another product/)
})

test('a backup without live memory restores into a sandbox and stays pending', (t) => {
  const paths = workspace(t)
  const restored = restoreToSandbox({ ...paths, live: join(paths.root, 'absent') })
  assert.equal(loadLedger(join(paths.root, 'absent')), undefined)
  assert.deepEqual(
    restored.quarantine.map((entry) => entry.id),
    ['fee-rate', 'label'],
  )
  const view = memoryView(restored, '2026-12-15')
  assert.ok(view.entries.every((entry) => !entry.trusted && entry.pending.includes('restored')))
})

const fresh: MemoryCheck = {
  source: { id: 'suite-c', kind: 'test', revision: 'r9' },
  checkedOn: '2026-12-14',
  evidence: digest('regression run'),
  subject,
}

function scenario(t: TestContext, backedUp: MemoryLedger, live?: MemoryLedger) {
  const root = mkdtempSync(join(tmpdir(), 'qa-memory-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const backup = join(root, 'backup.json')
  writeBackup(backup, backedUp, '2026-12-10')
  const paths = { root, backup, live: join(root, 'live'), sandbox: join(root, 'sandbox') }
  if (live) saveLedger(paths.live, live)
  return paths
}

function feeLedger() {
  return recordFact(setComponent(createLedger(product), fee.component), fee)
}

test('the backup seal covers its date as well as its body', (t) => {
  const paths = workspace(t)
  const sealed = readFileSync(paths.backup, 'utf8')
  const moved = join(paths.root, 'moved.json')
  writeFileSync(moved, sealed.replace('"takenOn":"2026-12-10"', '"takenOn":"2000-01-01"'))
  assert.notEqual(readFileSync(moved, 'utf8'), sealed)
  assert.throws(() => restoreToSandbox({ ...paths, backup: moved }), /Damaged/)
  const legacy = join(paths.root, 'legacy.json')
  writeFileSync(legacy, sealed.replace('qa-memory-backup/2', 'qa-memory-backup/1'))
  assert.throws(() => restoreToSandbox({ ...paths, backup: legacy }), /format/)
})

test('a retired revision recorded after the backup is a tombstone without retention', (t) => {
  const ledger = feeLedger()
  const end = {
    ...fee,
    revision: 2,
    class: 'retired',
    confirmation: undefined,
    statement: 'Fee withdrawn',
    recordedOn: '2026-12-12',
  }
  const live = recordFact(ledger, end)
  // The live ledger already refuses to revive it, by a new revision or by reconciliation.
  assert.throws(() => recordFact(live, { ...fee, revision: 3 }), /Retired/)
  assert.throws(() => reconcileFact(live, 'fee-rate', fresh), /Retired/)
  const paths = scenario(t, ledger, live)
  const restored = restoreToSandbox(paths)
  assert.deepEqual(restored.facts, [])
  assert.deepEqual(restored.quarantine, [])
  assert.deepEqual(restored.retired, [
    { id: 'fee-rate', on: '2026-12-12', reason: 'Fee withdrawn' },
  ])
  assert.throws(() => reconcileFact(restored, 'fee-rate', fresh), /Unknown/)
  assert.throws(() => recordFact(restored, fee), /Retired/)
  assert.deepEqual(consultMemory(memoryView(restored, '2026-12-15'), 'fee'), { status: 'unknown' })
})

test('a retired latest revision inside the backup is not restored either', (t) => {
  const ended = recordFact(feeLedger(), {
    ...fee,
    revision: 2,
    class: 'retired',
    confirmation: undefined,
    statement: 'Fee withdrawn',
  })
  const restored = restoreToSandbox(scenario(t, ended))
  assert.deepEqual(restored.facts, [])
  assert.deepEqual(
    restored.retired.map((entry) => entry.id),
    ['fee-rate'],
  )
})

const withdrawn: MemoryFact = {
  ...fee,
  revision: 2,
  class: 'retired',
  statement: 'Fee withdrawn',
  recordedOn: '2026-12-12',
}
delete withdrawn.confirmation

test('a retirement tied with a rule is restored as a contested tombstone', (t) => {
  const tie = recordFact(recordFact(feeLedger(), { ...fee, revision: 2 }), withdrawn)
  const expected = [{ id: 'fee-rate', on: '2026-12-12', reason: 'Fee withdrawn', contested: true }]
  // The tie is inside the backup.
  const fromBackup = restoreToSandbox(scenario(t, tie))
  assert.deepEqual(fromBackup.facts, [])
  assert.deepEqual(fromBackup.quarantine, [])
  assert.deepEqual(fromBackup.retired, expected)
  // The tie is only in the live ledger; the backup still holds the rule.
  const fromLive = restoreToSandbox(scenario(t, feeLedger(), tie))
  assert.deepEqual(fromLive.facts, [])
  assert.deepEqual(fromLive.retired, expected)
  for (const restored of [fromBackup, fromLive]) {
    assert.throws(() => recordFact(restored, { ...fee, revision: 3 }), /Retired/)
    assert.throws(() => reconcileFact(restored, 'fee-rate', fresh), /Unknown/)
    assert.deepEqual(consultMemory(memoryView(restored, '2026-12-15'), 'fee'), {
      status: 'unknown',
    })
  }
})

test('a newer backup revision never outlives a retirement recorded in the live ledger', (t) => {
  const second = recordFact(feeLedger(), { ...fee, revision: 2 })
  const backedUp = recordFact(second, { ...fee, revision: 3 })
  const live = recordFact(feeLedger(), withdrawn)
  const restored = restoreToSandbox(scenario(t, backedUp, live))
  assert.deepEqual(restored.facts, [])
  assert.deepEqual(
    restored.retired.map((entry) => entry.id),
    ['fee-rate'],
  )
  assert.deepEqual(consultMemory(memoryView(restored, '2026-12-15'), 'fee'), { status: 'unknown' })
})

test('a delivery label with spaces binds a fact and its reconciliation', (t) => {
  const delivery = '2026.12 RC'
  const spaced = { ...subject, delivery }
  const rule = { ...fee, delivery, confirmation: { ...confirmation, subject: spaced } }
  const ledger = recordFact(setComponent(createLedger(product), fee.component), rule)
  assert.equal(consultMemory(memoryView(ledger, '2026-12-06'), 'fee').status, 'trusted')
  const restored = restoreToSandbox(scenario(t, ledger))
  assert.throws(() => reconcileFact(restored, 'fee-rate', fresh), /\(delivery\)$/)
  const reconciled = reconcileFact(restored, 'fee-rate', { ...fresh, subject: spaced })
  assert.equal(consultMemory(memoryView(reconciled, '2026-12-15'), 'fee').status, 'trusted')
})

test('a past view shows the revision known on that day', () => {
  const later = {
    ...fee,
    revision: 2,
    class: 'hypothesis',
    confirmation: undefined,
    statement: 'Fee may change',
    recordedOn: '2026-12-20',
  }
  const ledger = recordFact(feeLedger(), later)
  const [past] = memoryView(ledger, '2026-12-15').entries
  assert.equal(past?.fact.revision, 1)
  assert.deepEqual(consultMemory(memoryView(ledger, '2026-12-15'), 'fee'), {
    status: 'trusted',
    value: '5%',
    factId: 'fee-rate',
  })
  assert.equal(memoryView(ledger, '2026-12-21').entries[0]?.fact.revision, 2)
})

test('the same revision under an old and a new name is not a conflict', () => {
  const renamed = renameFact(feeLedger(), 'fee-rate', 'order-fee')
  const again = recordFact(renamed, { ...fee, id: 'order-fee' })
  assert.equal(again.facts.length, 1)
  const [entry] = memoryView(again, '2026-12-15').entries
  assert.deepEqual(entry?.pending, [])
  assert.equal(entry?.fact.id, 'order-fee')
  const reconciled = reconcileFact(again, 'fee-rate', fresh)
  assert.equal(reconciled.facts.at(-1)?.id, 'order-fee')
})

test('a later live alias wins over the backup alias for the same ID', (t) => {
  const base = feeLedger()
  const backedUp = renameFact(base, 'fee-rate', 'old-fee')
  const live = renameFact(base, 'fee-rate', 'new-fee')
  const restored = restoreToSandbox(scenario(t, backedUp, live))
  assert.deepEqual(restored.aliases, [{ from: 'fee-rate', to: 'new-fee' }])
  assert.deepEqual(restored.quarantine, [{ id: 'new-fee', takenOn: '2026-12-10' }])
})

test('the sandbox must be new or empty and apart from the live folder', (t) => {
  const paths = workspace(t)
  const nested = { ...paths, sandbox: join(paths.live, 'restore') }
  assert.throws(() => restoreToSandbox(nested), /separate sandbox/)
  assert.throws(() => restoreToSandbox({ ...paths, sandbox: paths.root }), /separate sandbox/)
  if (process.platform === 'win32') {
    const upper = { ...paths, sandbox: paths.live.toUpperCase() }
    assert.throws(() => restoreToSandbox(upper), /separate sandbox/)
  }
  const used = join(paths.root, 'used')
  mkdirSync(used)
  writeFileSync(join(used, 'notes.txt'), 'synthetic')
  assert.throws(() => restoreToSandbox({ ...paths, sandbox: used }), /new or empty/)
  const empty = join(paths.root, 'empty')
  mkdirSync(empty)
  assert.equal(restoreToSandbox({ ...paths, sandbox: empty }).quarantine.length, 1)
})

test('retention removes the quarantine entry of a discarded fact', (t) => {
  const restored = restoreToSandbox(workspace(t))
  const report = applyRetention(restored, '2028-12-01')
  assert.deepEqual(report.ledger.facts, [])
  assert.deepEqual(report.ledger.quarantine, [])
})

test('clock times and ISO date-times are refused as raw logs', () => {
  const ledger = feeLedger()
  for (const text of ['Fee failed at 14:03:22', 'Fee failed 2026-12-10T14:03'])
    assert.throws(() => recordFact(ledger, { ...fee, revision: 2, statement: text }), /Raw logs/)
  const ratio = recordFact(ledger, { ...fee, revision: 2, statement: 'Fee split 1:30' })
  assert.equal(ratio.facts.length, 2)
})

test('renaming a restored rule does not release it from quarantine', (t) => {
  const restored = restoreToSandbox(workspace(t))
  const renamed = renameFact(restored, 'fee-rate', 'order-fee')
  const answer = consultMemory(memoryView(renamed, '2026-12-15'), 'fee')
  assert.equal(answer.status, 'pending')
})
