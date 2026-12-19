import { requireThat as check } from '../../core/shared/assertions.js'
import { isIndependent } from './memory-binding.js'
import { canonicalId, closedBy, revisionBody } from './memory-ledger.js'
import { parseCheck } from './memory-parse.js'
import type {
  ComponentVersion,
  MemoryCheck,
  MemoryEntry,
  MemoryFact,
  MemoryLedger,
  MemorySourceKind,
  MemoryView,
  PendingReason,
} from './memory-types.js'
import type { KnowledgeKind, KnowledgeView } from './types.js'
import { day } from './validation.js'

/** A confirmation older than this many days no longer supports a rule. */
const confirmationMaxAgeDays = 180

/** Latest revisions known on `date`: later revisions are ignored, not allowed to hide older ones. */
function latestRevisions(ledger: MemoryLedger, date: string) {
  const groups = new Map<string, MemoryFact[]>()
  for (const fact of ledger.facts) {
    if (fact.recordedOn > date) continue
    const id = canonicalId(ledger, fact.id)
    groups.set(id, [...(groups.get(id) ?? []), fact])
  }
  return [...groups].map(([id, revisions]) => {
    // Ties pick the smallest canonical body so the result never depends on arrival order.
    const body = (fact: MemoryFact) => revisionBody(ledger, fact)
    const fact = revisions.reduce((best, next) =>
      next.revision > best.revision || (next.revision === best.revision && body(next) < body(best))
        ? next
        : best,
    )
    const heads = revisions.filter((next) => next.revision === fact.revision)
    return { id, fact, closed: !!closedBy(heads), repeated: new Set(heads.map(body)).size }
  })
}

function pinned(ledger: MemoryLedger, component: ComponentVersion) {
  const current = ledger.components.find((known) => known.id === component.id)
  return !current || current.version === component.version
}

function ageInDays(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000
}

function confirmed(fact: MemoryFact, asOf: string) {
  const { confirmation } = fact
  return (
    !!confirmation &&
    isIndependent(fact, confirmation) &&
    confirmation.checkedOn <= asOf &&
    ageInDays(confirmation.checkedOn, asOf) <= confirmationMaxAgeDays
  )
}

function pendingReasons(ledger: MemoryLedger, fact: MemoryFact, asOf: string) {
  const reasons: PendingReason[] = []
  if (fact.class !== 'observation' && !confirmed(fact, asOf)) reasons.push('unconfirmed')
  if (asOf < fact.validFrom || asOf > fact.validTo) reasons.push('expired')
  const pins = [fact.component, ...(fact.dependsOn ?? [])]
  if (!pins.every((pin) => pinned(ledger, pin))) reasons.push('component-changed')
  if (
    ledger.quarantine.some(
      (entry) => canonicalId(ledger, entry.id) === canonicalId(ledger, fact.id),
    )
  )
    reasons.push('restored')
  return reasons
}

function divergentClaims(entries: MemoryEntry[]) {
  const byKey = new Map<string, MemoryEntry[]>()
  for (const entry of entries) {
    const key = entry.fact.claim?.key
    if (key && entry.fact.class !== 'hypothesis') byKey.set(key, [...(byKey.get(key) ?? []), entry])
  }
  return [...byKey]
    .filter(([, group]) => new Set(group.map((entry) => entry.fact.claim?.value)).size > 1)
    .map(([key, group]) => ({ key, ids: group.map((entry) => entry.fact.id).sort() }))
}

/**
 * Project the ledger on one day. Only an unretired `rule` with a current independent
 * confirmation, valid on `asOf`, pinned to current components, outside quarantine and free of
 * conflicts is trusted. Everything else stays visible as history or pending memory.
 */
export function memoryView(ledger: MemoryLedger, asOf: string): MemoryView {
  const date = day(asOf)
  const retired = new Set(ledger.retired.map((entry) => canonicalId(ledger, entry.id)))
  const entries: MemoryEntry[] = latestRevisions(ledger, date)
    // A retired latest revision closes the fact even when it ties with a divergent one.
    .filter(({ id, closed }) => !retired.has(id) && !closed)
    .map(({ id, fact, repeated }) => {
      const pending = pendingReasons(ledger, fact, date)
      if (repeated > 1) pending.push('conflicting-revision')
      return { fact: { ...fact, id }, trusted: false, pending }
    })
  const conflicts = divergentClaims(entries)
  const divergent = new Set(conflicts.flatMap((conflict) => conflict.ids))
  for (const entry of entries) {
    if (divergent.has(entry.fact.id) || entry.fact.class === 'conflict')
      entry.pending.push('divergent')
    entry.trusted = entry.fact.class === 'rule' && entry.pending.length === 0
  }
  return { product: ledger.product, asOf: date, entries, conflicts }
}

/** Advice for an open case: a trusted expected value, pending memory, or nothing known. */
export type MemoryAdvice =
  | { status: 'trusted'; value: string; factId: string }
  | { status: 'pending'; factIds: string[]; reasons: PendingReason[] }
  | { status: 'unknown' }

/** Ask the memory about a claim key. Without a view, the case is investigated from scratch. */
export function consultMemory(view: MemoryView | undefined, key: string): MemoryAdvice {
  const related = view?.entries.filter((entry) => entry.fact.claim?.key === key) ?? []
  const trusted = related.find((entry) => entry.trusted)
  if (trusted?.fact.claim)
    return { status: 'trusted', value: trusted.fact.claim.value, factId: trusted.fact.id }
  if (!related.length) return { status: 'unknown' }
  return {
    status: 'pending',
    factIds: related.map((entry) => entry.fact.id).sort(),
    reasons: [...new Set(related.flatMap((entry) => entry.pending))].sort(),
  }
}

const kindMap: Record<KnowledgeKind, MemorySourceKind> = {
  document: 'document',
  release: 'document',
  rule: 'document',
  evidence: 'execution',
  code: 'code',
  commit: 'code',
  test: 'test',
  ticket: 'ticket',
  decision: 'review',
}

/** What the caller binds that the public Knowledge view does not carry. */
export interface KnowledgeBinding {
  scope: string
  components: ComponentVersion[]
}

function boundRecord(view: KnowledgeView, itemId: string) {
  const record = view.items.find((item) => item.id === itemId)
  check(record && !record.stale, 'Knowledge item is missing or stale')
  const { claim } = record
  check(claim, 'Knowledge item states no claim to verify')
  check(
    !view.conflicts.some((conflict) => conflict.key === claim.key),
    'Knowledge view holds a conflict for this claim',
  )
  check(
    !view.gaps.some((gap) => gap.source === record.source),
    'Knowledge source has a gap in this view',
  )
  return { record, claim }
}

/**
 * Derive a bound check from a current, non-stale item of the public Knowledge view. The view's
 * day becomes the check date and the item digest becomes the evidence. Organization, product and
 * delivery (the view version) and the claim come from the view; the scope and the component
 * versions are declared by the caller and must match the fact exactly. Items without a claim, with
 * a conflicting claim or from a source with a gap are rejected.
 *
 * @example
 * checkFromKnowledge(view, 'fee-test', { scope: 'billing', components: [{ id: 'api',
 *   version: '2.0' }] })
 */
export function checkFromKnowledge(
  view: KnowledgeView,
  itemId: string,
  binding: KnowledgeBinding,
): MemoryCheck {
  const { record, claim } = boundRecord(view, itemId)
  const derived: MemoryCheck = {
    source: {
      id: record.source,
      kind: kindMap[record.kind],
      revision: `${view.version}#${view.revision}`,
    },
    checkedOn: view.asOf,
    evidence: record.digest,
    subject: {
      product: { organization: view.organization, scope: binding.scope, product: view.product },
      delivery: view.version,
      components: binding.components,
      claim: { key: claim.key, value: claim.value },
    },
  }
  return parseCheck(derived)
}
