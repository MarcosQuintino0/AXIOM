import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  amendKnowledge,
  ingestKnowledge,
  type KnowledgeDecision,
  knowledgeHistory,
  type KnowledgeItem,
  type KnowledgeScope,
  type KnowledgeView,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import {
  importTickets,
  markTicketsUnavailable,
  ruleStatus,
  syncTickets,
  ticketId,
  type TicketRevision,
} from '../../src/context/knowledge/tickets.js'

const identity = { organization: 'east', product: 'billing', version: '3' }
const grant: KnowledgeScope = {
  ...identity,
  asOf: '2026-12-10',
  blind: false,
  sources: ['decisions', 'rules', 'zoho'],
}
const key = 'refund.window'
const ids = (view: KnowledgeView) => view.items.map((item) => item.id).sort()

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa tickets '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  mkdirSync(join(root, 'inputs'))
  const write = (value: unknown, path = 'inputs/zoho.json') =>
    writeFileSync(join(root, path), typeof value === 'string' ? value : JSON.stringify(value))
  const remove = (path = 'inputs/zoho.json') => rmSync(join(root, path))
  return { root, write, remove }
}

function revision(ticket: string, number: number, value?: string): TicketRevision {
  return {
    ticket,
    revision: number,
    modifiedOn: `2026-12-${String(number).padStart(2, '0')}`,
    subject: `Refund request ${ticket}`,
    description: `Customer asks to review the refund window, revision ${number}`,
    ...(value && { requirement: { key, value } }),
  }
}

function exported(...tickets: TicketRevision[]) {
  return { system: 'zoho-desk-export', ...identity, exportedOn: '2026-12-09', tickets }
}

function rule(id: string, value: string): KnowledgeItem {
  return {
    id,
    source: 'rules',
    kind: 'rule',
    origin: 'manual/rules.md',
    line: 1,
    version: '3',
    text: `Refunds are accepted within ${value}`,
    claim: { key, value },
  }
}

function decision(
  id: string,
  view: KnowledgeView,
  parent: string,
  verdict: 'confirmed' | 'refuted' = 'confirmed',
): KnowledgeDecision {
  const cited = view.items.find((item) => item.id === parent)
  assert.ok(cited)
  return {
    id,
    source: 'decisions',
    kind: 'decision',
    origin: 'manual/decisions.md',
    line: 1,
    version: '3',
    text: `Independent review of ${parent}`,
    derivedFrom: [parent],
    validFrom: grant.asOf,
    validTo: '2026-12-31',
    review: {
      organization: identity.organization,
      product: identity.product,
      revision: view.revision,
      reviewedOn: grant.asOf,
      author: 'analyst',
      reviewer: 'reviewer',
      verdict,
      reason: `Reviewed as ${verdict} against the signed policy`,
      references: [{ id: parent, digest: cited.digest }],
    },
  }
}

test('importing the same ticket twice keeps one entry per revision and logs duplicates', (t) => {
  const { root, write } = workspace(t)
  write(exported(revision('1042', 1), revision('1043', 1)))
  const first = syncTickets(root, grant, 'zoho', 'inputs/zoho.json')
  assert.equal(first.log.status, 'imported')
  assert.deepEqual(first.log.added, [ticketId('1042', 1), ticketId('1043', 1)])
  const second = syncTickets(root, grant, 'zoho', 'inputs/zoho.json')
  assert.deepEqual(second.log, {
    ...first.log,
    status: 'unchanged',
    revisionBefore: first.view.revision,
    added: [],
    duplicates: 2,
  })
  assert.deepEqual(second.view, first.view)
  assert.equal(knowledgeHistory(root, grant).length, 1)
})

test('a contradicting revision keeps history, shows the conflict and never replaces the rule', (t) => {
  const { root, write } = workspace(t)
  ingestKnowledge(root, grant, { items: [rule('refund-30', '30 days')] })
  write(exported(revision('1042', 1, '30 days')))
  syncTickets(root, grant, 'zoho', 'inputs/zoho.json')
  write(exported(revision('1042', 2, '60 days')))
  const { view, log } = syncTickets(root, grant, 'zoho', 'inputs/zoho.json')
  assert.deepEqual(log.added, [ticketId('1042', 2)])
  assert.deepEqual(ids(view), ['refund-30', ticketId('1042', 1), ticketId('1042', 2)].sort())
  assert.deepEqual(view.conflicts, [
    { key, ids: ['refund-30', ticketId('1042', 1), ticketId('1042', 2)] },
  ])
  assert.deepEqual(log.conflicts, view.conflicts)
  const status = ruleStatus(view, key)
  assert.equal(status.state, 'observed')
  assert.deepEqual(status.rules, ['refund-30'])
  assert.equal(view.items.find((item) => item.id === 'refund-30')?.claim?.value, '30 days')
  const history = knowledgeHistory(root, grant).map(ids)
  assert.deepEqual(history.at(-2), ['refund-30', ticketId('1042', 1)].sort())
  assert.deepEqual(history.at(-1), ids(view))
})

test('an unavailable export marks the source stale and a later sync restores it', (t) => {
  const { root, write, remove } = workspace(t)
  write(exported(revision('1042', 1), revision('1042', 2)))
  const before = syncTickets(root, grant, 'zoho', 'inputs/zoho.json').view
  remove()
  const failed = syncTickets(root, grant, 'zoho', 'inputs/zoho.json')
  assert.equal(failed.log.status, 'unavailable')
  assert.deepEqual(ids(failed.view), ids(before))
  assert.ok(failed.view.items.every((item) => item.stale))
  assert.deepEqual(failed.view.gaps, [
    { source: 'decisions', reason: 'missing' },
    { source: 'rules', reason: 'missing' },
    { source: 'zoho', reason: 'unavailable' },
  ])
  const again = markTicketsUnavailable(root, grant, 'zoho')
  assert.equal(again.view.revision, failed.view.revision)
  write(exported(revision('1042', 2)))
  const restored = syncTickets(root, grant, 'zoho', 'inputs/zoho.json')
  assert.deepEqual(restored.log.added, [])
  assert.deepEqual(ids(restored.view), ids(before))
  assert.ok(restored.view.items.every((item) => !item.stale))
  assert.deepEqual(
    knowledgeHistory(root, grant).map((view) => view.items.length),
    [2, 2, 2],
  )
})

test('rules move from proposal to review, substitution and revocation without reappearing', (t) => {
  const { root } = workspace(t)
  const proposed = importTickets(root, grant, 'zoho', exported(revision('1042', 1, '60 days')))
  assert.equal(ruleStatus(proposed.view, key).state, 'proposed')
  const observed = ingestKnowledge(root, grant, { items: [rule('refund-30', '30 days')] })
  assert.equal(ruleStatus(observed, key).state, 'observed')
  const confirmed = ingestKnowledge(root, grant, {
    items: [decision('review-30', observed, 'refund-30')],
  })
  assert.deepEqual(ruleStatus(confirmed, key).current, { id: 'refund-30', source: 'rules' })
  const replaced = ingestKnowledge(root, grant, { items: [rule('refund-45', '45 days')] })
  assert.equal(ruleStatus(replaced, key).state, 'observed')
  assert.equal(ruleStatus(replaced, key).current, undefined)
  const reconfirmed = ingestKnowledge(root, grant, {
    items: [decision('review-45', replaced, 'refund-45')],
  })
  assert.deepEqual(ruleStatus(reconfirmed, key).current, { id: 'refund-45', source: 'rules' })
  const revoked = ingestKnowledge(root, grant, { items: [], revoked: ['rules'] })
  const status = ruleStatus(revoked, key)
  assert.equal(status.state, 'proposed')
  assert.equal(status.current, undefined)
  assert.ok(status.gaps.some((gap) => gap.source === 'rules' && gap.reason === 'revoked'))
  // Former revisions are re-evaluated under today's revocations.
  const states = knowledgeHistory(root, grant).map((view) => ruleStatus(view, key).state)
  assert.ok(states.every((state) => state === 'proposed'))
  assert.throws(
    () => ingestKnowledge(root, grant, { items: [rule('refund-30', '30 days')] }),
    /Revoked source cannot be restored/,
  )
})

test('restoring an old snapshot with absent evidence reports the gap and no current rule', (t) => {
  const { root } = workspace(t)
  importTickets(root, grant, 'zoho', exported(revision('1042', 1, '60 days')))
  const observed = ingestKnowledge(root, grant, { items: [rule('refund-30', '30 days')] })
  ingestKnowledge(root, grant, { items: [decision('review-30', observed, 'refund-30')] })
  const withoutProof = { ...grant, sources: ['decisions', 'zoho'] }
  const old = knowledgeHistory(root, withoutProof)
  assert.equal(old.length, 3)
  for (const view of old) {
    const status = ruleStatus(view, key)
    assert.equal(status.state, 'proposed')
    assert.equal(status.current, undefined)
  }
  const head = readKnowledge(root, withoutProof)
  assert.deepEqual(ids(head), [ticketId('1042', 1)])
  assert.ok(head.gaps.some((gap) => gap.source === 'decisions' && gap.reason === 'dependency'))
  const unreviewed = readKnowledge(root, { ...grant, sources: ['rules', 'zoho'] })
  assert.equal(ruleStatus(unreviewed, key).state, 'observed')
  const empty = workspace(t)
  importTickets(empty.root, grant, 'zoho', exported(revision('1042', 1, '60 days')))
  const missing = ruleStatus(readKnowledge(empty.root, grant), key)
  assert.equal(missing.current, undefined)
  assert.deepEqual(missing.gaps, [
    { source: 'decisions', reason: 'missing' },
    { source: 'rules', reason: 'missing' },
  ])
})

test('a writer interleaved between the read and the write is blocked and loses nothing', (t) => {
  const { root } = workspace(t)
  importTickets(root, grant, 'zoho', exported(revision('1042', 1)))
  const competing: unknown[] = []
  const attempt = (entry: TicketRevision) => {
    try {
      importTickets(root, grant, 'zoho', exported(entry))
    } catch (error) {
      competing.push(error)
    }
  }
  // Process A holds the write transaction it read from. Process B tries to land in between.
  const held = amendKnowledge(root, grant, (stored) => {
    attempt(revision('1042', 2))
    attempt({ ...revision('1042', 1), description: 'Rewritten by another writer' })
    assert.deepEqual(ids(stored), [ticketId('1042', 1)])
    return { items: [] }
  })
  assert.equal(competing.length, 2)
  for (const error of competing) assert.match(String(error), /locked|busy/i)
  assert.equal(held.view.revision, held.before.revision)
  // B retries after A; A then imports a partial export that omits B's revision.
  importTickets(root, grant, 'zoho', exported(revision('1042', 2)))
  const { view, log } = importTickets(root, grant, 'zoho', exported(revision('1042', 3)))
  assert.deepEqual(log.added, [ticketId('1042', 3)])
  assert.deepEqual(ids(view), [1, 2, 3].map((number) => ticketId('1042', number)).sort())
  assert.throws(
    () =>
      importTickets(root, grant, 'zoho', exported({ ...revision('1042', 1), description: 'Edit' })),
    /without a new revision number/,
  )
  assert.equal(readKnowledge(root, grant).revision, view.revision)
})

test('rule status exposes refutations, rival values and stale rules instead of confirming', (t) => {
  const { root } = workspace(t)
  importTickets(root, grant, 'zoho', exported(revision('1042', 1, '60 days')))
  const observed = ingestKnowledge(root, grant, { items: [rule('refund-30', '30 days')] })
  const contested = ingestKnowledge(root, grant, {
    items: [
      decision('review-30', observed, 'refund-30'),
      decision('refute-30', observed, 'refund-30', 'refuted'),
    ],
  })
  const refuted = ruleStatus(contested, key)
  assert.equal(refuted.state, 'disputed')
  assert.equal(refuted.current, undefined)
  assert.deepEqual(refuted.refuted, ['refund-30'])
  const confirmed = ingestKnowledge(root, grant, {
    items: [decision('review-30', contested, 'refund-30')],
  })
  assert.equal(ruleStatus(confirmed, key).state, 'confirmed')
  const rival = ingestKnowledge(root, grant, {
    items: [rule('refund-30', '30 days'), { ...rule('refund-60', '60 days'), line: 2 }],
  })
  const ambiguous = ruleStatus(rival, key)
  assert.equal(ambiguous.state, 'disputed')
  assert.equal(ambiguous.current, undefined)
  assert.deepEqual(
    ambiguous.conflicts,
    rival.conflicts.filter((conflict) => conflict.key === key),
  )
  assert.ok(ambiguous.conflicts.some((conflict) => conflict.ids.includes('refund-60')))
  const down = ingestKnowledge(root, grant, { items: [], unavailable: ['rules'] })
  const stale = ruleStatus(down, key)
  assert.equal(stale.state, 'proposed')
  assert.deepEqual([...stale.stale].sort(), ['refund-30', 'refund-60'])
  assert.ok(stale.gaps.some((gap) => gap.source === 'rules' && gap.reason === 'unavailable'))
})

test('the export contract rejects foreign, unauthorized, curated and rewritten data', (t) => {
  const { root, write } = workspace(t)
  const valid = exported(revision('1042', 1))
  const reject = (value: unknown, pattern: RegExp, source = 'zoho', scope = grant) =>
    assert.throws(() => importTickets(root, scope, source, value), pattern)
  reject({ ...valid, product: 'other' }, /another product/)
  reject({ ...valid, version: '4' }, /another product/)
  reject({ ...valid, system: 'csv' }, /Unsupported/)
  reject({ ...valid, exportedOn: '2026-12-11' }, /newer than the mission/)
  reject(exported({ ...revision('1042', 1), modifiedOn: '2026-12-10' }), /newer than its export/)
  reject(exported({ ...revision('1042', 1), ticket: 'a:b' }), /ticket number/)
  reject(exported({ ...revision('1042', 1), ticket: '9'.repeat(61) }), /ticket number/)
  reject(exported({ ...revision('1042', 1), revision: 0 }), /ticket revision/)
  reject(exported({ ...revision('1042', 1), extra: true } as TicketRevision), /fields/)
  reject(valid, /not authorized/, 'other')
  reject(valid, /Blind/, 'zoho', { ...grant, blind: true })
  importTickets(root, grant, 'zoho', valid)
  const rewritten = { ...revision('1042', 1), description: 'Silently edited text' }
  reject(exported(rewritten), /without a new revision number/)
  const curatedRoot = workspace(t)
  ingestKnowledge(curatedRoot.root, grant, {
    items: [{ ...rule('manual', '30 days'), source: 'zoho' }],
  })
  assert.throws(() => importTickets(curatedRoot.root, grant, 'zoho', valid), /curated knowledge/)
  assert.throws(() => markTicketsUnavailable(curatedRoot.root, grant, 'zoho'), /curated knowledge/)
  write('{not json')
  assert.throws(
    () => syncTickets(root, grant, 'zoho', 'inputs/zoho.json'),
    /Invalid knowledge export JSON/,
  )
  assert.equal(readKnowledge(root, grant).items.length, 1)
})

test('the documented example runs as written', (t) => {
  const { root, write } = workspace(t)
  const guide = readFileSync(new URL('../../docs/chamados-locais.md', import.meta.url), 'utf8')
  const blocks = [...guide.matchAll(/```json\r?\n([\s\S]*?)```/g)].map((match) => match[1] ?? '')
  assert.ok(blocks.length >= 2)
  const scope = JSON.parse(blocks[0] ?? '') as KnowledgeScope
  write(blocks[1] ?? '', 'inputs/zoho-export.json')
  const { view, log } = syncTickets(root, scope, 'zoho-desk', 'inputs/zoho-export.json')
  assert.equal(log.status, 'imported')
  assert.deepEqual(log.added, [ticketId('1042', 1), ticketId('1042', 2)])
  assert.equal(log.duplicates, 1)
  assert.equal(ruleStatus(view, 'refund.window').state, 'proposed')
})

test('changing content under a stable rule ID invalidates its previous review', (t) => {
  const { root } = workspace(t)
  const original = ingestKnowledge(root, grant, { items: [rule('window', '30 days')] })
  ingestKnowledge(root, grant, { items: [decision('review-30', original, 'window')] })
  const changed = ingestKnowledge(root, grant, { items: [rule('window', '45 days')] })
  assert.equal(ruleStatus(changed, key).current, undefined)
})
test('an invisible curated item is never replaced by a ticket refresh', (t) => {
  const { root } = workspace(t)
  ingestKnowledge(root, grant, {
    items: [{ ...rule('scheduled', '45 days'), source: 'zoho', validFrom: '2026-12-20' }],
  })
  assert.throws(
    () => importTickets(root, grant, 'zoho', exported(revision('1042', 1))),
    /hidden records/,
  )
  assert.deepEqual(ids(readKnowledge(root, { ...grant, asOf: '2026-12-21' })), ['scheduled'])
})

test('a changed ancestor invalidates the review even when the rule text is identical', (t) => {
  const { root } = workspace(t)
  const parent = { ...rule('parent', '30 days'), source: 'zoho' }
  const child = { ...rule('derived', '30 days'), derivedFrom: ['parent'] }
  const initial = ingestKnowledge(root, grant, { items: [parent, child] })
  const review = decision('audit', initial, 'derived')
  const cited = initial.items.find((item) => item.id === 'parent')
  assert.ok(cited && review.review)
  review.review.references.push({ id: 'parent', digest: cited.digest })
  const approved = ingestKnowledge(root, grant, { items: [review] })
  assert.equal(ruleStatus(approved, key).current?.id, 'derived')
  const changed = ingestKnowledge(root, grant, { items: [{ ...parent, text: 'changed source' }] })
  assert.equal(ruleStatus(changed, key).current, undefined)
})

test('a mixed view cannot ignore a visible refutation of the exact rule', (t) => {
  const { root } = workspace(t)
  const item = rule('window', '30 days')
  const other = { ...rule('source', '30 days'), source: 'zoho' }
  const initial = ingestKnowledge(root, grant, { items: [item, other] })
  const positive = decision('yes', initial, 'window')
  const negative = decision('no', initial, 'window', 'refuted')
  const cited = initial.items.find((record) => record.id === 'source')
  assert.ok(cited && negative.review && negative.derivedFrom)
  negative.derivedFrom.push('source')
  negative.review.references.push({ id: 'source', digest: cited.digest })
  const disputed = ingestKnowledge(root, grant, { items: [positive, negative] })
  const modified = ingestKnowledge(root, grant, { items: [{ ...other, text: 'changed' }] })
  // Refresh drops the dependent review. A previously assembled view may still contain it.
  assert.ok(!modified.items.some((item) => item.id === 'no'))
  // Refresh is not an adjudication. The unchanged rule now needs a fresh confirmation.
  assert.equal(ruleStatus(modified, key).current, undefined)
  assert.equal(ruleStatus(readKnowledge(root, grant), key).current, undefined)
  assert.ok(!modified.items.some((item) => item.id === 'yes'))
  const prior = disputed.items.find((item) => item.id === 'no')
  assert.ok(prior)
  const mixed = { ...modified, items: [...modified.items, prior] }
  assert.equal(ruleStatus(mixed, key).current, undefined)
  assert.equal(ruleStatus(mixed, key).state, 'disputed')
})
