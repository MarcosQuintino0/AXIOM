import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import {
  consultMemory,
  createLedger,
  loadLedger,
  type MemoryCheck,
  type MemoryFact,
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

test('renaming a restored rule does not release it from quarantine', (t) => {
  const restored = restoreToSandbox(workspace(t))
  const renamed = renameFact(restored, 'fee-rate', 'order-fee')
  const answer = consultMemory(memoryView(renamed, '2026-12-15'), 'fee')
  assert.equal(answer.status, 'pending')
})
