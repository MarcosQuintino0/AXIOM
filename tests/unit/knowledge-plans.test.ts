import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeItem,
  type KnowledgeScope,
  type KnowledgeView,
} from '../../src/context/knowledge/index.js'
import { storeLocation } from '../../src/context/knowledge/paths.js'
import {
  type PlanEvent,
  type PlanTarget,
  previewPlan,
  readPlans,
  recordPlan,
} from '../../src/context/knowledge/plans.js'
import { digest } from '../../src/core/shared/hash.js'
import { present } from '../support/fixtures.js'

const scope: KnowledgeScope = {
  organization: 'north',
  product: 'orders',
  version: '2.1',
  blind: false,
  asOf: '2026-01-05',
  sources: ['rules', 'decisions', 'notes', 'audits', 'limits', 'limit-decisions'],
}
const today = new Date('2026-01-05T10:00:00.000Z')

function rule(id: string, source: string): KnowledgeItem {
  const base = { kind: 'rule' as const, origin: 'rules.md', line: 2, version: scope.version }
  return { ...base, id, source, text: 'Fee is 5% for ' + id }
}

function decision(
  id: string,
  source: string,
  target: KnowledgeView['items'][number],
  revision: number,
  verdict: 'confirmed' | 'refuted' = 'confirmed',
): KnowledgeDecision {
  const { organization, product, asOf } = scope
  return {
    id,
    source,
    kind: 'decision',
    origin: 'decisions.md',
    line: 3,
    version: scope.version,
    text: 'Reviewed ' + target.id,
    derivedFrom: [target.id],
    validFrom: asOf,
    validTo: '2026-01-31',
    review: {
      ...{ organization, product, revision, reviewedOn: asOf, author: 'operator' },
      ...{ reviewer: 'auditor', verdict, reason: 'Checked against the contract' },
      references: [{ id: target.id, digest: target.digest }],
    },
  }
}

function approve(root: string, ruleId: string, sources: [string, string]) {
  const ruled = ingestKnowledge(root, scope, { items: [rule(ruleId, sources[0])] })
  const record = present(ruled.items.find((item) => item.id === ruleId))
  const reviewed = decision(ruleId + '-decision', sources[1], record, ruled.revision)
  const view = ingestKnowledge(root, scope, { items: [reviewed] })
  const approved = present(view.items.find((item) => item.id === reviewed.id))
  const target: PlanTarget = {
    deliveryHash: digest('delivery'),
    session: 'sessions/producer',
    missionHash: digest('mission'),
    criterion: 'CR-' + ruleId,
    revision: 'r1',
    item: record.id,
    decision: approved.id,
    ruleDigest: record.digest,
    decisionDigest: approved.digest,
    knowledgeRevision: view.revision,
  }
  return { target, record, view }
}

function sample(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'plans '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const { target, record, view } = approve(root, 'fee', ['rules', 'decisions'])
  const event: PlanEvent = { ...target, actor: 'operator', risk: 'R1', riskDigest: digest('risk') }
  return { root, target, record, view, event }
}

function planTable(root: string) {
  const db = new DatabaseSync(storeLocation(root, scope, false).file, { readOnly: true })
  try {
    return db.prepare("SELECT 1 FROM sqlite_schema WHERE name='plans'").get() !== undefined
  } finally {
    db.close()
  }
}

function revisionAfter(root: string, items: KnowledgeItem[], target: PlanTarget) {
  const view = ingestKnowledge(root, scope, { items })
  return { ...target, knowledgeRevision: view.revision }
}

test('preview is read-only and a recorded handoff lists only digests and the risk ID', (t) => {
  const { root, target, event } = sample(t)
  assert.deepEqual(readPlans(root, scope, target), [])
  const token = previewPlan(root, scope, event, today)
  assert.match(token, /^[a-f0-9]{64}$/)
  assert.equal(previewPlan(root, scope, event, today), token)
  assert.equal(planTable(root), false, 'legacy stores migrate only when recording')
  const receipt = recordPlan(root, scope, event, { token: token, now: today })
  assert.deepEqual(Object.keys(receipt).sort(), ['key', 'receipt', 'recordedAt'])
  assert.equal(receipt.recordedAt, today.toISOString())
  const listed = readPlans(root, scope, target)
  assert.deepEqual(listed, [{ ...receipt, risk: 'R1', riskDigest: event.riskDigest }])
  assert.doesNotMatch(JSON.stringify(listed), /operator|sessions|producer|CR-fee|Fee is/)
  const other = { ...target, session: 'sessions/consumer' }
  assert.deepEqual(readPlans(root, scope, other), [], 'reads are scoped to the exact target')
})

test('an identical handoff keeps its original receipt after an unrelated head change', (t) => {
  const { root, target, event } = sample(t)
  const first = recordPlan(root, scope, event, {
    token: previewPlan(root, scope, event, today),
    now: today,
  })
  const stale = previewPlan(root, scope, event, today)
  const note = { ...rule('note', 'notes'), kind: 'document' as const }
  const moved = { ...event, ...revisionAfter(root, [note], target) }
  assert.throws(
    () => recordPlan(root, scope, event, { token: stale, now: today }),
    /revision changed/,
  )
  assert.throws(() => recordPlan(root, scope, moved, { token: stale, now: today }), /Preview again/)
  const later = new Date('2026-01-05T18:00:00.000Z')
  const renewed = previewPlan(root, scope, moved, later)
  assert.deepEqual(recordPlan(root, scope, moved, { token: renewed, now: later }), first)
  const tomorrow = new Date('2026-01-06T01:00:00.000Z')
  assert.throws(
    () => recordPlan(root, scope, moved, { token: renewed, now: tomorrow }),
    /Preview again/,
  )
  assert.throws(
    () => recordPlan(root, scope, moved, { token: 'f'.repeat(64), now: later }),
    /Preview again/,
  )
  assert.throws(
    () => recordPlan(root, scope, moved, { token: 'token', now: later }),
    /Invalid plan token/,
  )
  const narrower = { ...scope, sources: ['rules', 'decisions'] }
  assert.throws(
    () => recordPlan(root, narrower, moved, { token: renewed, now: later }),
    /Preview again/,
  )
})

test('a changed actor or risk digest under the same key is a conflict', (t) => {
  const { root, target, event } = sample(t)
  const first = recordPlan(root, scope, event, {
    token: previewPlan(root, scope, event, today),
    now: today,
  })
  for (const changed of [
    { ...event, actor: 'reviewer' },
    { ...event, riskDigest: digest('changed risk') },
  ]) {
    assert.throws(() => previewPlan(root, scope, changed, today), /conflicts/)
    const token = previewPlan(root, scope, event, today)
    assert.throws(
      () => recordPlan(root, scope, changed, { token: token, now: today }),
      /Preview again|conflicts/,
    )
  }
  const second = { ...event, risk: 'R2', riskDigest: digest('second risk') }
  const added = recordPlan(root, scope, second, {
    token: previewPlan(root, scope, second, today),
    now: today,
  })
  assert.notEqual(added.key, first.key)
  assert.deepEqual(
    readPlans(root, scope, target).map(({ risk }) => risk),
    ['R1', 'R2'],
  )
})

test('only the exact, current and undisputed approved decision accepts a handoff', (t) => {
  const { root, target, record, event } = sample(t)
  const invalid: PlanEvent[] = [
    { ...event, ruleDigest: digest('other rule') },
    { ...event, decisionDigest: digest('other decision') },
    { ...event, knowledgeRevision: target.knowledgeRevision + 1 },
    { ...event, item: 'missing' },
    { ...event, decision: target.item, decisionDigest: target.ruleDigest },
    { ...event, risk: 'risk with spaces' },
    { ...event, deliveryHash: 'not a digest' },
    Object.assign({ extra: true }, event),
  ]
  for (const candidate of invalid) assert.throws(() => previewPlan(root, scope, candidate, today))
  assert.throws(() => previewPlan(root, { ...scope, blind: true }, event, today), /Blind/)
  const hidden = { ...scope, sources: ['rules'] }
  assert.throws(() => previewPlan(root, hidden, event, today), /current approved/)
  const expired = { ...scope, asOf: '2026-02-01' }
  assert.throws(() => previewPlan(root, expired, event, today), /current approved/)
  const refuted = decision('fee-dispute', 'audits', record, target.knowledgeRevision, 'refuted')
  const moved = revisionAfter(root, [refuted], target)
  assert.throws(() => previewPlan(root, scope, { ...event, ...moved }, today), /disputed/)
  assert.throws(() => readPlans(root, scope, moved), /disputed/)
})

test('an uninitialized store is never created by a preview, a record or a listing', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'plans-cold '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const target: PlanTarget = {
    ...{ deliveryHash: digest('d'), session: 's', missionHash: digest('m'), criterion: 'c' },
    ...{ revision: 'r1', item: 'rule', decision: 'decision', ruleDigest: digest('r') },
    ...{ decisionDigest: digest('x'), knowledgeRevision: 1 },
  }
  const event = { ...target, actor: 'operator', risk: 'R1', riskDigest: digest('risk') }
  assert.throws(() => previewPlan(root, scope, event, today), /not initialized/)
  assert.throws(
    () => recordPlan(root, scope, event, { token: digest('t'), now: today }),
    /not initialized/,
  )
  assert.throws(() => readPlans(root, scope, target), /not initialized/)
  assert.equal(existsSync(storeLocation(root, scope, false).file), false)
})

test('revocation purges handoffs of removed content and keeps unrelated valid ones', (t) => {
  const { root, event } = sample(t)
  const limit = approve(root, 'limit', ['limits', 'limit-decisions'])
  const kept = { ...limit.target, actor: 'operator', risk: 'R9', riskDigest: digest('limit') }
  const current = { ...event, knowledgeRevision: limit.view.revision }
  const purged = recordPlan(root, scope, current, {
    token: previewPlan(root, scope, current, today),
    now: today,
  })
  const saved = recordPlan(root, scope, kept, {
    token: previewPlan(root, scope, kept, today),
    now: today,
  })
  const revoked = ingestKnowledge(root, scope, { items: [], revoked: ['rules'] })
  const db = new DatabaseSync(storeLocation(root, scope, false).file, { readOnly: true })
  const keys = db
    .prepare('SELECT key FROM plans')
    .all()
    .map((row) => row.key)
  db.close()
  assert.deepEqual(keys, [saved.key])
  assert.notEqual(saved.key, purged.key)
  const listed = readPlans(root, scope, { ...limit.target, knowledgeRevision: revoked.revision })
  assert.deepEqual(listed, [{ ...saved, risk: 'R9', riskDigest: kept.riskDigest }])
})

test('damaged or resealed rows with another schema fail closed', (t) => {
  const { root, target, event } = sample(t)
  recordPlan(root, scope, event, { token: previewPlan(root, scope, event, today), now: today })
  const db = new DatabaseSync(storeLocation(root, scope, false).file)
  try {
    const row = present(db.prepare('SELECT key,data FROM plans').get())
    const data = String(row.data)
    db.prepare('UPDATE plans SET data=? WHERE key=?').run(
      data.replace('R1', 'R2'),
      present(row.key),
    )
    assert.throws(() => readPlans(root, scope, target), /Damaged plan record/)
    const resealed = data.replace('"schema":1', '"schema":2')
    const reseal = db.prepare('UPDATE plans SET data=?, seal=? WHERE key=?')
    reseal.run(resealed, digest(resealed), present(row.key))
    assert.throws(() => readPlans(root, scope, target), /Mismatched plan record/)
    assert.throws(() => previewPlan(root, scope, event, today), /Mismatched plan record/)
  } finally {
    db.close()
  }
})

test('a historical view cannot approve a new handoff after a later revision', (t) => {
  const { root, event, target } = sample(t)
  const token = previewPlan(root, scope, event, today)
  const note = { ...rule('new-note', 'notes'), kind: 'document' as const }
  ingestKnowledge(root, { ...scope, asOf: '2026-01-06' }, { items: [note] })
  assert.throws(() => recordPlan(root, scope, event, { token, now: today }), /Historical/)
  assert.throws(() => previewPlan(root, scope, event, today), /Historical/)
  assert.throws(() => readPlans(root, scope, target), /Historical/)
  assert.equal(planTable(root), false)
})

test('a failed revocation rolls back the deletion of plans and preserves the approved head', (t) => {
  const { root, event, target } = sample(t)
  const token = previewPlan(root, scope, event, today)
  const saved = recordPlan(root, scope, event, { token, now: today })
  const db = new DatabaseSync(storeLocation(root, scope, false).file)
  try {
    db.exec(
      "CREATE TRIGGER interrupted AFTER DELETE ON plans BEGIN SELECT RAISE(ABORT,'interrupted'); END",
    )
    assert.throws(
      () => ingestKnowledge(root, scope, { items: [], revoked: ['rules'] }),
      /interrupted/,
    )
    assert.deepEqual(readPlans(root, scope, target), [
      { ...saved, risk: event.risk, riskDigest: event.riskDigest },
    ])
    db.exec('DROP TRIGGER interrupted')
    ingestKnowledge(root, scope, { items: [], revoked: ['rules'] })
    assert.equal(db.prepare('SELECT 1 FROM plans').get(), undefined)
  } finally {
    db.close()
  }
})

test('a source change detected before commit rolls back the handoff and lazy migration', (t) => {
  const { root, event, target } = sample(t)
  const token = previewPlan(root, scope, event, today)
  const verifySource = () => {
    throw new Error('source changed')
  }
  assert.throws(
    () => recordPlan(root, scope, event, { token, now: today, verifySource }),
    /source changed/,
  )
  assert.equal(planTable(root), false)
  assert.deepEqual(readPlans(root, scope, target), [])
})

test('revoking only the decision source removes its handoff even though the rule survives', (t) => {
  const { root, event, target } = sample(t)
  recordPlan(root, scope, event, { token: previewPlan(root, scope, event, today), now: today })
  const current = ingestKnowledge(root, scope, { items: [], revoked: ['decisions'] })
  assert.ok(current.items.some((row) => row.digest === target.ruleDigest))
  const db = new DatabaseSync(storeLocation(root, scope, false).file, { readOnly: true })
  try {
    assert.equal(db.prepare('SELECT 1 FROM plans').get(), undefined)
  } finally {
    db.close()
  }
})

test('a full target refuses a new record rather than making all its handoffs unreadable', (t) => {
  const { root, event } = sample(t)
  recordPlan(root, scope, event, { token: previewPlan(root, scope, event, today), now: today })
  const db = new DatabaseSync(storeLocation(root, scope, false).file)
  try {
    // Only the index count is read by the admission check. Synthetic filler rows never supply evidence.
    db.exec(
      "WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<9999) INSERT INTO plans SELECT 'filler-'||i,target,rule,decision,'','' FROM (SELECT target,rule,decision FROM plans LIMIT 1),n",
    )
    const next = { ...event, risk: 'R2' }
    const token = previewPlan(root, scope, next, today)
    assert.throws(() => recordPlan(root, scope, next, { token, now: today }), /record limit/)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM plans').get()?.n, 10000)
  } finally {
    db.close()
  }
})
