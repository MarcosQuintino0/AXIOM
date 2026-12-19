import { requireThat as check } from '../../core/shared/assertions.js'
import { confirmationGaps } from './memory-binding.js'
import {
  parseCheck,
  parseComponent,
  parseFact,
  parseLedger,
  productKey,
  statement,
} from './memory-parse.js'
import type {
  ComponentVersion,
  MemoryCheck,
  MemoryClass,
  MemoryFact,
  MemoryLedger,
  ProductRef,
} from './memory-types.js'
import { day, identifier } from './validation.js'

/** Days a fact revision is kept after it is recorded, or after `validTo` for rules. */
const retentionDays: Readonly<Record<MemoryClass, number>> = {
  observation: 180,
  hypothesis: 90,
  proposal: 90,
  rule: 365,
  conflict: 365,
  retired: 0,
}

/** Create an empty ledger for one product. */
export function createLedger(product: ProductRef): MemoryLedger {
  return parseLedger({
    product,
    facts: [],
    components: [],
    aliases: [],
    retired: [],
    quarantine: [],
  })
}

/** Follow renames to the current fact ID. Aliases are acyclic by construction. */
export function canonicalId(ledger: MemoryLedger, id: string): string {
  let current = id
  for (let hops = 0; hops <= ledger.aliases.length; hops++) {
    const next = ledger.aliases.find((alias) => alias.from === current)
    if (!next) return current
    current = next.to
  }
  throw new Error('Cyclic memory alias')
}

function requireBinding(fact: MemoryFact, confirmation: MemoryCheck, message: string) {
  const gaps = confirmationGaps(fact, confirmation)
  check(gaps.length === 0, `${message} (${gaps.join(', ')})`)
}

/** Canonical body of a revision: the same revision reached through an alias compares equal. */
export function revisionBody(ledger: MemoryLedger, fact: MemoryFact): string {
  return JSON.stringify({ ...fact, id: canonicalId(ledger, fact.id) })
}

function sameRevision(ledger: MemoryLedger, left: MemoryFact, right: MemoryFact) {
  return revisionBody(ledger, left) === revisionBody(ledger, right)
}

function groupByCanonical(ledger: MemoryLedger) {
  const groups = new Map<string, MemoryFact[]>()
  for (const fact of ledger.facts) {
    const id = canonicalId(ledger, fact.id)
    groups.set(id, [...(groups.get(id) ?? []), fact])
  }
  return groups
}

function latestOf(revisions: MemoryFact[]) {
  const top = Math.max(...revisions.map((fact) => fact.revision))
  return { top, heads: revisions.filter((fact) => fact.revision === top) }
}

/**
 * A fact is closed when any of its latest revisions is `retired`. The retirement prevails over a
 * divergent revision with the same number, so a tie never reopens the fact.
 */
export function closedBy(heads: MemoryFact[]): MemoryFact | undefined {
  return heads.filter((fact) => fact.class === 'retired').sort(byBody)[0]
}

/** Smallest body first, so the chosen tombstone never depends on arrival order. */
function byBody(left: MemoryFact, right: MemoryFact) {
  const leftBody = JSON.stringify(left)
  const rightBody = JSON.stringify(right)
  return leftBody < rightBody ? -1 : leftBody > rightBody ? 1 : 0
}

/**
 * Tombstones implied by the facts themselves: every canonical fact closed by a `retired` latest
 * revision (see {@link closedBy}) that has no tombstone yet. Retention and restore both use it, so
 * a retirement recorded as a revision is final even before any retention pass. When the
 * retirement won a tie with a non-retired revision, the tombstone is marked `contested`.
 */
export function impliedTombstones(ledger: MemoryLedger): MemoryLedger['retired'] {
  const retired = new Set(ledger.retired.map((entry) => canonicalId(ledger, entry.id)))
  const tombstones: MemoryLedger['retired'] = []
  for (const [id, revisions] of groupByCanonical(ledger)) {
    const { heads } = latestOf(revisions)
    const head = closedBy(heads)
    if (retired.has(id) || !head) continue
    const contested = heads.some((fact) => fact.class !== 'retired')
    tombstones.push({
      id,
      on: head.recordedOn,
      reason: head.statement,
      ...(contested ? { contested: true as const } : {}),
    })
  }
  return tombstones
}

function checkAdmission(ledger: MemoryLedger, fact: MemoryFact) {
  check(
    productKey(fact.product) === productKey(ledger.product),
    'Memory fact belongs to another product',
  )
  const target = canonicalId(ledger, fact.id)
  check(
    !ledger.retired.some((entry) => canonicalId(ledger, entry.id) === target),
    'Retired memory cannot be recorded again',
  )
  const revisions = ledger.facts.filter((known) => canonicalId(ledger, known.id) === target)
  if (revisions.length) {
    // Once a retired revision is among the latest, no newer revision is accepted and only a
    // retirement or an identical duplicate may join the tie: anything else would revive the fact.
    const { top, heads } = latestOf(revisions)
    const closed = !!closedBy(heads)
    const joinsTie =
      fact.revision === top &&
      (fact.class === 'retired' || heads.some((known) => sameRevision(ledger, known, fact)))
    check(!closed || fact.revision < top || joinsTie, 'Retired memory cannot be recorded again')
  }
  if (fact.class === 'rule') {
    check(fact.confirmation, 'A rule requires an independent confirmation')
    requireBinding(
      fact,
      fact.confirmation,
      'A rule requires an independent, non-ticket check bound to the fact',
    )
  }
  if (fact.source.kind === 'execution') check(fact.recipe, 'Execution facts require a data recipe')
}

/**
 * Append one fact revision. Revisions may arrive in any order. Resubmitting an identical
 * revision is a no-op; a different body under the same revision is kept and flagged as a conflict.
 *
 * @example
 * recordFact(ledger, { id: 'fee-rate', class: 'observation', product: { organization: 'org-a',
 *   scope: 'billing', product: 'orders' }, component: { id: 'api', version: '2.0' },
 *   delivery: 'd-08', source: { id: 'tk-1', kind: 'ticket', revision: 'r1' }, revision: 1,
 *   statement: 'Ticket reports a 5% fee', recordedOn: '2026-12-01', validFrom: '2026-12-01',
 *   validTo: '2027-06-01', evidence: [] })
 */
export function recordFact(ledger: MemoryLedger, input: unknown): MemoryLedger {
  const fact = parseFact(input)
  checkAdmission(ledger, fact)
  const duplicate = ledger.facts.some(
    (known) => known.revision === fact.revision && sameRevision(ledger, known, fact),
  )
  return duplicate ? ledger : { ...ledger, facts: [...ledger.facts, fact] }
}

/** Rename a fact ID. Old revisions keep their ID and are read through the alias. */
export function renameFact(ledger: MemoryLedger, from: string, to: string): MemoryLedger {
  check(identifier(from) && identifier(to) && from !== to, 'Invalid memory rename')
  check(!ledger.aliases.some((alias) => alias.from === from), 'Memory ID already renamed')
  check(canonicalId(ledger, to) !== from, 'Cyclic memory alias')
  const occupied =
    ledger.aliases.some((alias) => alias.from === to || alias.to === to) ||
    ledger.facts.some((fact) => fact.id === to) ||
    ledger.retired.some((entry) => entry.id === to) ||
    ledger.quarantine.some((entry) => entry.id === to)
  check(!occupied, 'Memory rename target already occupied')
  return { ...ledger, aliases: [...ledger.aliases, { from, to }] }
}

/** Retire a fact. The tombstone survives retention and any later restore. */
export function retireFact(ledger: MemoryLedger, id: string, on: string, reason: string) {
  const target = canonicalId(ledger, id)
  check(
    !ledger.retired.some((entry) => canonicalId(ledger, entry.id) === target),
    'Memory already retired',
  )
  const retired = [...ledger.retired, { id: target, on: day(on), reason: statement(reason) }]
  const quarantine = ledger.quarantine.filter((entry) => canonicalId(ledger, entry.id) !== target)
  return { ...ledger, retired, quarantine }
}

/** Set the current version of a component. Proofs pinned to another version become pending. */
export function setComponent(ledger: MemoryLedger, input: unknown): MemoryLedger {
  const component: ComponentVersion = parseComponent(input)
  const others = ledger.components.filter((known) => known.id !== component.id)
  return { ...ledger, components: [...others, component] }
}

/**
 * Append a confirming revision of a fact from an independent, current check. This is the only
 * way to lift a restored fact out of quarantine. The check must be bound to the latest revision
 * (see {@link confirmationGaps}), be no older than that revision and newer than its confirmation,
 * postdate the backup and cite evidence that is not already inside the ledger. An old or
 * unrelated check therefore never becomes fresh proof.
 *
 * @example
 * reconcileFact(ledger, 'fee-rate', { source: { id: 'suite-c', kind: 'test', revision: 'r9' },
 *   checkedOn: '2026-12-14', evidence: '<sha256 of a new run>', subject: { product: { organization:
 *   'org-a', scope: 'billing', product: 'orders' }, delivery: 'd-08', components: [{ id: 'api',
 *   version: '2.0' }], claim: { key: 'fee', value: '5%' } } })
 */
export function reconcileFact(
  ledger: MemoryLedger,
  id: string,
  confirmation: MemoryCheck,
): MemoryLedger {
  const target = canonicalId(ledger, id)
  const revisions = ledger.facts.filter((fact) => canonicalId(ledger, fact.id) === target)
  check(revisions.length > 0, 'Unknown memory fact')
  const { heads } = latestOf(revisions)
  check(!closedBy(heads), 'Retired memory cannot be recorded again')
  const [latest] = heads
  check(latest, 'Unknown memory fact')
  check(
    revisions.every(
      (fact) => fact.revision !== latest.revision || sameRevision(ledger, fact, latest),
    ),
    'Contested memory revision',
  )
  const parsed = parseCheck(confirmation)
  requireBinding(latest, parsed, 'Reconciliation requires an independent source bound to the fact')
  const known = new Set(ledger.facts.flatMap(citedEvidence))
  check(!known.has(parsed.evidence), 'Reconciliation cannot reuse remembered evidence')
  check(
    parsed.checkedOn >= latest.recordedOn &&
      parsed.checkedOn > (latest.confirmation?.checkedOn ?? ''),
    'Reconciliation requires a check newer than the remembered revision',
  )
  const hold = ledger.quarantine.find((entry) => canonicalId(ledger, entry.id) === target)
  check(!hold || parsed.checkedOn > hold.takenOn, 'Reconciliation must postdate the backup')
  const next = recordFact(ledger, {
    ...latest,
    id: target,
    revision: latest.revision + 1,
    recordedOn: parsed.checkedOn,
    confirmation: parsed,
  })
  return {
    ...next,
    quarantine: next.quarantine.filter((entry) => canonicalId(ledger, entry.id) !== target),
  }
}

function citedEvidence(fact: MemoryFact) {
  return fact.confirmation ? [...fact.evidence, fact.confirmation.evidence] : fact.evidence
}

function daysBetween(from: string, to: string) {
  return Math.floor((Date.parse(to) - Date.parse(from)) / 86_400_000)
}

function expired(fact: MemoryFact, today: string) {
  const anchor = fact.class === 'rule' ? fact.validTo : fact.recordedOn
  return daysBetween(anchor, today) > retentionDays[fact.class]
}

/** Outcome of a retention pass: discarded revisions, new tombstones and the remaining ledger. */
export interface RetentionReport {
  ledger: MemoryLedger
  discarded: { id: string; revision: number; class: MemoryClass }[]
  /** Canonical IDs whose latest revision was `retired` and now have a tombstone. */
  tombstones: string[]
}

/**
 * Apply retention per canonical fact, never per revision, so a pass can never promote an older
 * revision over a newer one:
 * - a tombstoned fact loses every revision;
 * - when any latest revision is `retired`, a tombstone is written first (marked `contested` if it
 *   won a tie) and the fact is dropped;
 * - when the latest revisions all expired, the whole fact is dropped;
 * - otherwise the latest revisions stay, together (a tie keeps its conflict), and only older
 *   revisions that expired or are `retired` are discarded.
 * A quarantine entry whose fact no longer has any revision is removed with it.
 */
export function applyRetention(ledger: MemoryLedger, today: string): RetentionReport {
  const date = day(today)
  const tombstones = impliedTombstones(ledger)
  const retired = new Set(
    [...ledger.retired, ...tombstones].map((entry) => canonicalId(ledger, entry.id)),
  )
  const drop = new Set<MemoryFact>()
  for (const [id, revisions] of groupByCanonical(ledger)) {
    const { top, heads } = latestOf(revisions)
    const gone = retired.has(id) || heads.every((fact) => expired(fact, date))
    for (const fact of revisions) {
      const older = fact.revision < top
      if (gone || (older && (fact.class === 'retired' || expired(fact, date)))) drop.add(fact)
    }
  }
  const discarded = ledger.facts
    .filter((fact) => drop.has(fact))
    .map((fact) => ({ id: fact.id, revision: fact.revision, class: fact.class }))
  const facts = ledger.facts.filter((fact) => !drop.has(fact))
  const alive = new Set(facts.map((fact) => canonicalId(ledger, fact.id)))
  const next: MemoryLedger = {
    ...ledger,
    facts,
    retired: [...ledger.retired, ...tombstones],
    quarantine: ledger.quarantine.filter((entry) => alive.has(canonicalId(ledger, entry.id))),
  }
  return { ledger: next, discarded, tombstones: tombstones.map((entry) => entry.id) }
}
