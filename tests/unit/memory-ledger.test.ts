import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { KnowledgeRecord, KnowledgeView } from '../../src/context/knowledge/index.js'
import {
  applyRetention,
  canonicalId,
  checkFromKnowledge,
  confirmationGaps,
  consultMemory,
  createLedger,
  isIndependent,
  type MemoryCheck,
  type MemoryFact,
  type MemoryLedger,
  memoryView,
  parseFact,
  parseLedger,
  productKey,
  reconcileFact,
  recordFact,
  renameFact,
  retireFact,
  setComponent,
} from '../../src/context/knowledge/memory.js'
import { digest } from '../../src/core/shared/hash.js'

const product = { organization: 'org-a', scope: 'billing', product: 'orders' }
const evidence = digest('synthetic run 1')
const subject = {
  product,
  delivery: 'd-08',
  components: [
    { id: 'ui', version: '1.0' },
    { id: 'api', version: '2.0' },
  ],
  claim: { key: 'fee', value: '5%' },
}
const check: MemoryCheck = {
  source: { id: 'suite-a', kind: 'test', revision: 'r7' },
  checkedOn: '2026-12-10',
  evidence: digest('independent test'),
  subject,
}

/** A rule variant whose confirmation verified the same claim it states. */
function ruleWith(fact: MemoryFact, claim: { key: string; value: string }): MemoryFact {
  const confirmation = { ...check, subject: { ...subject, claim } }
  return { ...fact, claim, confirmation }
}
const observation: MemoryFact = {
  id: 'fee-rate',
  class: 'observation',
  product,
  component: { id: 'ui', version: '1.0' },
  dependsOn: [{ id: 'api', version: '2.0' }],
  delivery: 'd-08',
  source: { id: 'tk-1', kind: 'ticket', revision: 'r1' },
  revision: 1,
  statement: 'Ticket reports a 5% fee',
  claim: { key: 'fee', value: '5%' },
  recordedOn: '2026-12-01',
  validFrom: '2026-12-01',
  validTo: '2027-06-01',
  evidence: [],
}
const rule: MemoryFact = { ...observation, class: 'rule', revision: 2, confirmation: check }

function base(): MemoryLedger {
  const pinned = setComponent(createLedger(product), { id: 'api', version: '2.0' })
  return setComponent(pinned, { id: 'ui', version: '1.0' })
}

test('a ticket is history and never confirms a rule on its own', () => {
  const ledger = recordFact(base(), observation)
  assert.equal(memoryView(ledger, '2026-12-15').entries[0]?.trusted, false)
  assert.throws(() => recordFact(ledger, { ...rule, confirmation: undefined }), /independent/)
  const ticketCheck = { ...check, source: { id: 'tk-2', kind: 'ticket', revision: 'r1' } }
  assert.throws(() => recordFact(ledger, { ...rule, confirmation: ticketCheck }), /non-ticket/)
  const selfCheck = { ...check, source: { ...observation.source, kind: 'test' } }
  assert.throws(() => recordFact(ledger, { ...rule, confirmation: selfCheck }), /non-ticket/)
})

test('a confirmed rule is trusted and advises an open case only with memory', () => {
  const ledger = recordFact(recordFact(base(), observation), rule)
  const view = memoryView(ledger, '2026-12-15')
  assert.deepEqual(consultMemory(view, 'fee'), {
    status: 'trusted',
    value: '5%',
    factId: 'fee-rate',
  })
  assert.deepEqual(consultMemory(undefined, 'fee'), { status: 'unknown' })
  assert.deepEqual(consultMemory(view, 'discount'), { status: 'unknown' })
})

test('an obsolete rule stays visible but pending', () => {
  const ledger = recordFact(base(), rule)
  const late = consultMemory(memoryView(ledger, '2027-07-01'), 'fee')
  assert.deepEqual(late, {
    status: 'pending',
    factIds: ['fee-rate'],
    reasons: ['expired', 'unconfirmed'],
  })
  const early = memoryView(ledger, '2026-11-01')
  assert.equal(early.entries.length, 0)
})

test('changing only the API invalidates the dependent proofs', () => {
  const labelled = ruleWith(rule, { key: 'label', value: 'Fee' })
  const independent = { ...labelled, id: 'label', dependsOn: [] }
  let ledger = recordFact(recordFact(base(), rule), independent)
  ledger = setComponent(ledger, { id: 'api', version: '2.1' })
  const view = memoryView(ledger, '2026-12-15')
  const byId = new Map(view.entries.map((entry) => [entry.fact.id, entry]))
  assert.deepEqual(byId.get('fee-rate')?.pending, ['component-changed'])
  assert.equal(byId.get('label')?.trusted, true)
})

test('repeated revisions are idempotent, reorder-safe and flag divergent bodies', () => {
  const once = recordFact(recordFact(base(), rule), observation)
  assert.equal(recordFact(once, rule), once)
  const reordered = recordFact(recordFact(base(), observation), rule)
  assert.deepEqual(memoryView(once, '2026-12-15'), memoryView(reordered, '2026-12-15'))
  const clash = recordFact(once, ruleWith(rule, { key: 'fee', value: '6%' }))
  const entry = memoryView(clash, '2026-12-15').entries[0]
  assert.equal(entry?.trusted, false)
  assert.deepEqual(entry?.pending, ['conflicting-revision'])
})

test('divergent sources become a conflict instead of a rule', () => {
  const other = { ...ruleWith(rule, { key: 'fee', value: '7%' }), id: 'fee-doc' }
  const view = memoryView(recordFact(recordFact(base(), rule), other), '2026-12-15')
  assert.deepEqual(view.conflicts, [{ key: 'fee', ids: ['fee-doc', 'fee-rate'] }])
  assert.equal(consultMemory(view, 'fee').status, 'pending')
  const flagged = recordFact(base(), { ...observation, class: 'conflict' })
  assert.deepEqual(memoryView(flagged, '2026-12-15').entries[0]?.pending, [
    'unconfirmed',
    'divergent',
  ])
})

test('homonymous products stay apart by organization and scope', () => {
  const twin = { ...product, organization: 'org-b' }
  assert.notEqual(productKey(twin), productKey(product))
  assert.throws(() => recordFact(createLedger(twin), rule), /another product/)
  const raw = { ...createLedger(twin), facts: [rule] }
  assert.throws(() => parseLedger(raw), /another product/)
})

test('a rename keeps history and a retirement cannot be undone', () => {
  let ledger = renameFact(recordFact(base(), observation), 'fee-rate', 'order-fee')
  ledger = recordFact(ledger, { ...rule, id: 'order-fee' })
  const [entry] = memoryView(ledger, '2026-12-15').entries
  assert.equal(entry?.fact.id, 'order-fee')
  assert.equal(ledger.facts.filter((fact) => fact.id === 'fee-rate').length, 1)
  assert.throws(() => renameFact(ledger, 'order-fee', 'fee-rate'), /Cyclic/)
  assert.throws(() => renameFact(ledger, 'fee-rate', 'x'), /already renamed/)
  ledger = retireFact(ledger, 'fee-rate', '2026-12-16', 'Fee removed by delivery d-09')
  assert.equal(memoryView(ledger, '2026-12-17').entries.length, 0)
  assert.throws(() => recordFact(ledger, { ...rule, revision: 9 }), /Retired/)
  assert.throws(() => retireFact(ledger, 'order-fee', '2026-12-16', 'again'), /already retired/)
})

test('retention discards by class and keeps tombstones', () => {
  const hypothesis = { ...observation, id: 'guess', class: 'hypothesis', recordedOn: '2026-01-01' }
  const old = { ...observation, id: 'old', recordedOn: '2026-01-01', validFrom: '2026-01-01' }
  const ended = { ...observation, id: 'ended', class: 'retired' }
  let ledger = [hypothesis, old, ended, rule].reduce(recordFact, base())
  ledger = retireFact(ledger, 'fee-rate', '2026-12-16', 'Replaced')
  const report = applyRetention(ledger, '2026-12-19')
  assert.deepEqual(report.discarded.map((entry) => `${entry.id}:${entry.class}`).sort(), [
    'ended:retired',
    'fee-rate:rule',
    'guess:hypothesis',
    'old:observation',
  ])
  assert.equal(report.ledger.facts.length, 0)
  assert.deepEqual(report.tombstones, ['ended'])
  assert.deepEqual(report.ledger.retired.map((entry) => entry.id).sort(), ['ended', 'fee-rate'])
  const kept = applyRetention(recordFact(base(), observation), '2027-01-01')
  assert.equal(kept.discarded.length, 0)
})

test('a retired latest revision becomes a tombstone and never revives the old rule', () => {
  let ledger = renameFact(recordFact(base(), rule), 'fee-rate', 'order-fee')
  const end = { ...rule, id: 'order-fee', revision: 3, class: 'retired', confirmation: undefined }
  ledger = recordFact(ledger, end)
  const report = applyRetention(ledger, '2026-12-15')
  assert.deepEqual(report.tombstones, ['order-fee'])
  assert.equal(report.ledger.facts.length, 0)
  assert.deepEqual(consultMemory(memoryView(report.ledger, '2026-12-15'), 'fee'), {
    status: 'unknown',
  })
  assert.throws(() => recordFact(report.ledger, { ...rule, revision: 9 }), /Retired/)
  assert.deepEqual(applyRetention(report.ledger, '2026-12-16').tombstones, [])
})

test('retention never promotes an older revision over an expired newer one', () => {
  const demoted = { ...rule, revision: 3, class: 'hypothesis', confirmation: undefined }
  const later = { ...demoted, recordedOn: '2026-12-12' }
  const flagged = { ...later, class: 'conflict' }
  for (const [head, on] of [
    [later, '2027-04-01'],
    [flagged, '2028-01-01'],
  ] as const) {
    const report = applyRetention(recordFact(recordFact(base(), rule), head), on)
    assert.equal(report.ledger.facts.length, 0)
    assert.equal(consultMemory(memoryView(report.ledger, on), 'fee').status, 'unknown')
  }
})

test('retention keeps a divergent tie but a retired tie closes the fact as contested', () => {
  const old = { ...observation, recordedOn: '2026-01-01', validFrom: '2026-01-01' }
  const ledger = recordFact(recordFact(base(), old), rule)
  const report = applyRetention(ledger, '2026-12-19')
  assert.deepEqual(report.discarded, [{ id: 'fee-rate', revision: 1, class: 'observation' }])
  assert.equal(consultMemory(memoryView(report.ledger, '2026-12-19'), 'fee').status, 'trusted')
  const ending = { ...rule, class: 'retired', confirmation: undefined, statement: 'contested end' }
  const tie = recordFact(ledger, ending)
  const contested = applyRetention(tie, '2026-12-19')
  assert.deepEqual(contested.tombstones, ['fee-rate'])
  assert.deepEqual(contested.ledger.facts, [])
  assert.deepEqual(contested.ledger.retired, [
    { id: 'fee-rate', on: '2026-12-01', reason: 'contested end', contested: true },
  ])
  // The conflict marker survives a save and reload of the ledger.
  assert.deepEqual(parseLedger(JSON.parse(JSON.stringify(contested.ledger))), contested.ledger)
  assert.throws(() => recordFact(contested.ledger, { ...rule, revision: 3 }), /Retired/)
  const clash = recordFact(ledger, { ...rule, statement: 'contradictory revision' })
  const [entry] = memoryView(applyRetention(clash, '2026-12-19').ledger, '2026-12-19').entries
  assert.deepEqual(entry?.pending, ['conflicting-revision'])
})

test('memory rejects raw logs and keeps only the synthetic data recipe', () => {
  const run = { ...observation, source: { id: 'run-1', kind: 'execution', revision: 'r1' } }
  assert.throws(() => recordFact(base(), run), /recipe/)
  const recipe = {
    generator: 'faker-orders',
    seed: 42,
    fields: ['amount'],
    provenance: 'Synthetic seed 42',
  }
  const stored = recordFact(base(), { ...run, recipe, evidence: [evidence] })
  assert.deepEqual(stored.facts[0]?.recipe, recipe)
  assert.throws(() => parseFact({ ...observation, statement: 'ERROR: boom' }), /Raw logs/)
  assert.throws(() => parseFact({ ...observation, statement: 'line\nline' }), /Raw logs/)
  assert.throws(() => parseFact({ ...observation, evidence: ['raw text'] }), /digest/)
  assert.throws(() => parseFact({ ...observation, revision: 0 }), /revision/)
  assert.throws(() => parseFact({ ...observation, validTo: '2026-01-01' }), /Inverted/)
  assert.throws(() => parseFact({ ...observation, class: 'truth' }), /class/)
  assert.throws(() => parseFact({ ...run, recipe: { ...recipe, seed: 1.5 } }), /seed/)
})

test('aliases and older ledgers decode safely', () => {
  const legacy = { product, facts: [], components: [], aliases: [], retired: [] }
  assert.deepEqual(parseLedger(legacy).quarantine, [])
  const loop = {
    ...legacy,
    aliases: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'a' },
    ],
  }
  assert.throws(() => canonicalId(parseLedger(loop), 'a'), /Cyclic/)
  assert.throws(() => renameFact(base(), 'same', 'same'), /Invalid memory rename/)
})

test('a live fact is reconciled by appending a confirming revision', () => {
  const ledger = recordFact(base(), observation)
  const fresh = { ...check, evidence: digest('fresh run') }
  const next = reconcileFact(ledger, 'fee-rate', fresh)
  assert.deepEqual(next.facts.at(-1)?.confirmation, fresh)
  assert.equal(next.facts.at(-1)?.revision, 2)
})

const record: KnowledgeRecord = {
  id: 'fee-test',
  source: 'suite-b',
  kind: 'test',
  origin: 't.ts',
  line: 1,
  version: 'd-08',
  text: 'fee 5%',
  claim: { key: 'fee', value: '5%' },
  stale: false,
  digest: evidence,
}
const knowledge: KnowledgeView = {
  organization: 'org-a',
  product: 'orders',
  version: 'd-08',
  asOf: '2026-12-12',
  revision: 3,
  items: [record, { ...record, id: 'old', stale: true }],
  conflicts: [],
  gaps: [],
}
const binding = { scope: 'billing', components: subject.components }

test('a current Knowledge item becomes a check bound to its claim and delivery', () => {
  assert.deepEqual(checkFromKnowledge(knowledge, 'fee-test', binding), {
    source: { id: 'suite-b', kind: 'test', revision: 'd-08#3' },
    checkedOn: '2026-12-12',
    evidence,
    subject,
  })
  assert.throws(() => checkFromKnowledge(knowledge, 'old', binding), /stale/)
  assert.throws(() => checkFromKnowledge(knowledge, 'none', binding), /missing/)
  const { claim, ...plain } = record
  const silent = { ...knowledge, items: [plain] }
  assert.throws(() => checkFromKnowledge(silent, 'fee-test', binding), /no claim/)
  const disputed = { ...knowledge, conflicts: [{ key: 'fee', ids: ['fee-test', 'x'] }] }
  assert.throws(() => checkFromKnowledge(disputed, 'fee-test', binding), /conflict/)
  const gap = { ...knowledge, gaps: [{ source: 'suite-b', reason: 'removed' as const }] }
  assert.throws(() => checkFromKnowledge(gap, 'fee-test', binding), /gap/)
  const none = { ...binding, components: [] }
  assert.throws(() => checkFromKnowledge(knowledge, 'fee-test', none), /components/)
})

test('a Knowledge check confirms only the fact it verified', () => {
  const live = recordFact(base(), observation)
  const fromKnowledge = (view: KnowledgeView) =>
    reconcileFact(live, 'fee-rate', checkFromKnowledge(view, 'fee-test', binding))
  assert.equal(fromKnowledge(knowledge).facts.at(-1)?.confirmation?.source.id, 'suite-b')
  const elsewhere = { ...knowledge, organization: 'org-b' }
  assert.throws(() => fromKnowledge(elsewhere), /\(product\)$/)
  assert.throws(() => fromKnowledge({ ...knowledge, product: 'invoices' }), /\(product\)$/)
  assert.throws(() => fromKnowledge({ ...knowledge, version: 'd-09' }), /\(delivery\)$/)
  const otherRule = { ...record, claim: { key: 'fee', value: '6%' } }
  assert.throws(() => fromKnowledge({ ...knowledge, items: [otherRule] }), /\(claim\)$/)
  const otherScope = checkFromKnowledge(knowledge, 'fee-test', { ...binding, scope: 'retail' })
  assert.throws(() => reconcileFact(live, 'fee-rate', otherScope), /\(product\)$/)
  const ticket = { ...record, kind: 'ticket' as const }
  assert.throws(() => fromKnowledge({ ...knowledge, items: [ticket] }), /\(ticket-source\)$/)
})

test('each binding of a confirmation is required on its own', () => {
  const live = recordFact(base(), observation)
  const fresh = { ...check, evidence: digest('fresh run') }
  const reject = (confirmation: MemoryCheck, gap: RegExp) => {
    assert.throws(() => reconcileFact(live, 'fee-rate', confirmation), gap)
    assert.throws(() => recordFact(base(), { ...rule, confirmation }), gap)
    assert.equal(isIndependent(observation, confirmation), false)
  }
  const twin = { ...product, scope: 'retail' }
  reject({ ...fresh, subject: { ...subject, product: twin } }, /\(product\)$/)
  reject({ ...fresh, subject: { ...subject, delivery: 'd-09' } }, /\(delivery\)$/)
  const api21 = [
    { id: 'ui', version: '1.0' },
    { id: 'api', version: '2.1' },
  ]
  reject({ ...fresh, subject: { ...subject, components: api21 } }, /\(component\)$/)
  const uiOnly = [{ id: 'ui', version: '1.0' }]
  reject({ ...fresh, subject: { ...subject, components: uiOnly } }, /\(component\)$/)
  reject({ ...fresh, subject: { ...subject, claim: { key: 'tax', value: '5%' } } }, /\(claim\)$/)
  reject({ ...fresh, subject: { ...subject, claim: { key: 'fee', value: '6%' } } }, /\(claim\)$/)
  const { subject: verified, ...unbound } = fresh
  assert.deepEqual(verified, subject)
  reject(unbound, /\(unbound\)$/)
  reject({ ...fresh, checkedOn: '2026-11-30' }, /\(predates-fact\)$/)
  const ticket = { ...fresh, source: { id: 'tk-2', kind: 'ticket' as const, revision: 'r1' } }
  reject(ticket, /\(ticket-source\)$/)
  const { claim, ...unclaimed } = observation
  assert.deepEqual(confirmationGaps(unclaimed, fresh), ['claim'])
  const claimless = { ...unclaimed, class: 'rule', confirmation: fresh }
  assert.throws(() => recordFact(base(), claimless), /\(claim\)$/)
  assert.deepEqual(confirmationGaps(observation, fresh), [])
})

test('an old or repeated check never becomes fresh proof', () => {
  const live = reconcileFact(recordFact(base(), observation), 'fee-rate', check)
  const replay = { ...check, evidence: digest('replayed run') }
  assert.throws(() => reconcileFact(live, 'fee-rate', replay), /newer than/)
  const older = { ...replay, checkedOn: '2026-12-05' }
  assert.throws(() => reconcileFact(live, 'fee-rate', older), /newer than/)
  const late = recordFact(base(), { ...observation, recordedOn: '2026-12-11' })
  assert.throws(() => reconcileFact(late, 'fee-rate', check), /newer than/)
  // A ledger persisted before checks carried a subject decodes, but its rule is not trusted.
  const { subject: omitted, ...legacyCheck } = check
  assert.ok(omitted)
  const legacy = parseLedger({ ...base(), facts: [{ ...rule, confirmation: legacyCheck }] })
  const [entry] = memoryView(legacy, '2026-12-15').entries
  assert.equal(entry?.trusted, false)
  assert.deepEqual(entry?.pending, ['unconfirmed'])
})

test('aliases never reactivate a retired rule or settle a contested revision', () => {
  const initial = recordFact(base(), rule)
  const retired = retireFact(initial, 'fee-rate', '2026-12-16', 'withdrawn')
  const renamed = renameFact(retired, 'fee-rate', 'other')
  assert.equal(memoryView(renamed, '2026-12-17').entries.length, 0)
  assert.throws(() => recordFact(renamed, { ...rule, id: 'other', revision: 9 }), /Retired/)
  const clash = recordFact(initial, { ...rule, statement: 'contradictory revision' })
  assert.throws(() => reconcileFact(clash, 'fee-rate', check), /Contested/)
})

const withdrawal: MemoryFact = {
  ...rule,
  class: 'retired',
  statement: 'withdrawn',
}
delete withdrawal.confirmation

test('a retirement tied with a rule wins and refuses any newer revision', () => {
  // Rule first, then a retirement with the same revision number.
  const tie = recordFact(recordFact(base(), rule), withdrawal)
  assert.equal(tie.facts.length, 2)
  assert.throws(() => recordFact(tie, { ...rule, revision: 3 }), /Retired/)
  assert.throws(() => recordFact(tie, { ...withdrawal, revision: 3 }), /Retired/)
  const later = { ...check, checkedOn: '2026-12-12', evidence: digest('later run') }
  assert.throws(() => reconcileFact(tie, 'fee-rate', later), /Retired/)
  assert.deepEqual(memoryView(tie, '2026-12-15').entries, [])
  assert.deepEqual(consultMemory(memoryView(tie, '2026-12-15'), 'fee'), { status: 'unknown' })
  // Resubmitting a known head stays a no-op, and an older revision cannot reopen the fact.
  assert.equal(recordFact(tie, rule), tie)
  assert.equal(recordFact(tie, withdrawal), tie)
  const older = recordFact(tie, observation)
  assert.throws(() => recordFact(older, { ...rule, revision: 3 }), /Retired/)
  assert.deepEqual(consultMemory(memoryView(older, '2026-12-15'), 'fee'), { status: 'unknown' })
})

test('a rule cannot join a retired head to reopen the fact later', () => {
  const ruleR1 = { ...rule, revision: 1 }
  const ended = recordFact(recordFact(base(), ruleR1), withdrawal)
  assert.throws(() => recordFact(ended, rule), /Retired/)
  assert.throws(() => recordFact(ended, { ...rule, statement: 'divergent fee' }), /Retired/)
  assert.throws(() => recordFact(ended, { ...rule, revision: 3 }), /Retired/)
  // Another retirement may join the tie: the fact stays closed.
  const twice = recordFact(ended, { ...withdrawal, statement: 'withdrawn again' })
  assert.equal(twice.facts.length, 3)
  assert.throws(() => recordFact(twice, { ...rule, revision: 3 }), /Retired/)
  assert.deepEqual(applyRetention(twice, '2026-12-15').tombstones, ['fee-rate'])
  assert.equal(applyRetention(twice, '2026-12-15').ledger.retired[0]?.contested, undefined)
})

test('a retired tie closes the fact whatever the arrival order or alias', () => {
  const forward = recordFact(recordFact(base(), rule), withdrawal)
  assert.throws(() => recordFact(recordFact(base(), withdrawal), rule), /Retired/)
  const renamed = renameFact(forward, 'fee-rate', 'order-fee')
  assert.throws(() => recordFact(renamed, { ...rule, id: 'order-fee', revision: 3 }), /Retired/)
  assert.deepEqual(memoryView(renamed, '2026-12-15').entries, [])
  const { tombstones, ledger } = applyRetention(renamed, '2026-12-15')
  assert.deepEqual(tombstones, ['order-fee'])
  assert.equal(ledger.retired[0]?.contested, true)
  assert.throws(
    () => parseLedger({ ...ledger, retired: [{ ...ledger.retired[0], contested: false }] }),
    /Invalid memory retirement/,
  )
})

test('a rename cannot merge histories or reuse a closed fact identifier', () => {
  const ledger = recordFact(base(), rule)
  const occupied = recordFact(ledger, { ...observation, id: 'other' })
  assert.throws(() => renameFact(occupied, 'fee-rate', 'other'), /already occupied/)
  const closed = retireFact(ledger, 'other', '2026-12-15', 'retired identifier')
  assert.throws(() => renameFact(closed, 'fee-rate', 'other'), /already occupied/)
  const alias = renameFact(occupied, 'other', 'new-id')
  assert.throws(() => renameFact(alias, 'fee-rate', 'new-id'), /already occupied/)
})
