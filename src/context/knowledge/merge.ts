import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { judgedParents, overturnedParents, upheldParents } from './review-target.js'
import type { KnowledgeBatch, KnowledgeItem, KnowledgeScope, Snapshot } from './types.js'
import { identifiers } from './validation.js'

/** Bind the observation to the exact citation, dates and dependency IDs, not text alone. */
export function fingerprint(item: KnowledgeItem) {
  return digest(JSON.stringify(item))
}

/** Validate references and retain one copy of each identical ID in stable dependency order. */
export function dependencyOrder(items: KnowledgeItem[]) {
  const unique = new Map<string, KnowledgeItem>()
  for (const item of items) {
    const prior = unique.get(item.id)
    check(!prior || fingerprint(item) === fingerprint(prior), 'Conflicting knowledge item IDs')
    unique.set(item.id, item)
  }
  check(unique.size <= 10000, 'Snapshot item limit exceeded')
  const ordered: KnowledgeItem[] = []
  const done = new Set<string>()
  const pending = new Set<string>()
  function visit(id: string) {
    if (done.has(id)) return
    check(!pending.has(id) && pending.size < 64, 'Invalid dependency cycle or depth')
    const item = unique.get(id)
    check(item, 'Unknown knowledge dependency')
    pending.add(id)
    for (const dependency of item.derivedFrom ?? []) visit(dependency)
    pending.delete(id)
    ordered.push(item)
    done.add(id)
  }
  for (const id of [...unique.keys()].sort()) visit(id)
  return ordered
}

/** Preserve independent citations while excluding every descendant of a discarded item. */
export function retain(items: KnowledgeItem[], allowed: (item: KnowledgeItem) => boolean) {
  const kept = new Set<string>()
  return items.filter((item) => {
    if (!allowed(item) || item.derivedFrom?.some((parent) => !kept.has(parent))) return false
    kept.add(item.id)
    return true
  })
}

/** Validity dates are inclusive, and an absent bound is open. */
export function valid(item: KnowledgeItem, date: string) {
  return (!item.validFrom || date >= item.validFrom) && (!item.validTo || date <= item.validTo)
}

type Index = ReadonlyMap<string, KnowledgeItem>
type Condition = (item: KnowledgeItem) => boolean

const lastDay = '9999-12-31'
const confirms: Condition = ({ review }) => review?.verdict === 'confirmed'
const refutes: Condition = ({ review }) => review?.verdict === 'refuted'

function byId(items: KnowledgeItem[]): Index {
  return new Map(items.map((item) => [item.id, item]))
}

type Parents = (item: KnowledgeItem) => readonly string[]
const allParents: Parents = ({ derivedFrom = [] }) => derivedFrom

/** Collect the given ancestors, continuing only through the parents that `parentsOf` selects. */
function lineage(index: Index, start: readonly string[], parentsOf: Parents) {
  const ids = new Set(start)
  // Iterating the growing set visits each ancestor once.
  for (const id of ids) {
    const parent = index.get(id)
    for (const ancestor of parent ? parentsOf(parent) : []) ids.add(ancestor)
  }
  return ids
}

/** Last day on which every dependency of a refutation, target or ground, was still valid. */
function supportedUntil(prior: Index, refutation: KnowledgeItem) {
  let last = lastDay
  for (const id of lineage(prior, allParents(refutation), allParents)) {
    const end = prior.get(id)?.validTo ?? lastDay
    if (end < last) last = end
  }
  return last
}

/**
 * Map each record opposed by a lost refutation to the last day of that opposition. Refuting a
 * confirmation reaches what it confirmed. Documents and other refutations never extend it, and
 * the grounds of a targeted refutation were never opposed.
 */
function opposition(prior: Index, lost: KnowledgeItem[]) {
  const opposed = new Map<string, string>()
  for (const refutation of lost) {
    const end = supportedUntil(prior, refutation)
    for (const id of lineage(prior, judgedParents(refutation), overturnedParents))
      if ((opposed.get(id) ?? '') < end) opposed.set(id, end)
  }
  return opposed
}

function withdraw(prior: Index, items: KnowledgeItem[], refutations: KnowledgeItem[]) {
  const index = byId(items)
  const lost = refutations.filter((item) => !index.has(item.id))
  if (!lost.length) return items
  const opposed = opposition(prior, lost)
  return retain(items, (item) => {
    const known = prior.get(item.id)
    const { review } = item
    if (!review || !confirms(item) || !known) return true
    // A confirmation reviewed again in this batch is new evidence, not a carried approval.
    if (fingerprint(known) !== fingerprint(item)) return true
    const parents = lineage(index, allParents(item), upheldParents)
    return [...parents].every((id) => (opposed.get(id) ?? '') < review.reviewedOn)
  })
}

/**
 * Losing a dependency of an active refutation must not restore an approval by accident. Retire
 * the carried confirmations that it opposed until a fresh review. `active` selects the
 * refutations that still count, so callers exclude those whose own source was replaced or
 * revoked. The result reflects every record in `previous`, so a view must apply its grant first.
 */
export function retireOpposed(
  previous: KnowledgeItem[],
  remaining: KnowledgeItem[],
  active: Condition,
) {
  const refutations = previous.filter((item) => refutes(item) && active(item))
  if (!refutations.length) return remaining
  const prior = byId(previous)
  let items = remaining
  let size: number
  // Retiring a confirmation can drop another refutation that was derived from it.
  do {
    size = items.length
    items = withdraw(prior, items, refutations)
  } while (items.length < size)
  return items
}

function mergeItems(
  previous: KnowledgeItem[],
  batch: Required<KnowledgeBatch>,
  scope: KnowledgeScope,
) {
  const fresh = new Map(batch.items.map((item) => [item.id, item]))
  const replaced = new Set([...batch.items.map((item) => item.source), ...batch.removed])
  const unchanged = retain(previous, (item) => {
    const update = fresh.get(item.id)
    check(!update || update.source === item.source, 'An item ID cannot change source')
    return (
      !replaced.has(item.source) ||
      (update !== undefined && fingerprint(update) === fingerprint(item))
    )
  })
  // Recompute dependent records only when their source explicitly supplies them again.
  const ordered = dependencyOrder([
    ...unchanged.filter((item) => !replaced.has(item.source)),
    ...batch.items,
  ])
  // A scheduled challenge must also survive later reads. Only its own replacement or expiry clears it.
  const merged = retireOpposed(
    previous,
    ordered,
    (item) => !replaced.has(item.source) && (item.validTo ?? scope.asOf) >= scope.asOf,
  )
  const authorized = new Set(scope.sources)
  const eligible = retain(merged, (item) => authorized.has(item.source))
  const visible = new Set(eligible.map((item) => item.id))
  check(
    batch.items.every((item) => visible.has(item.id)),
    'Source dependency outside the authorization list',
  )
  return merged
}

/** Apply a source refresh atomically. Omitted sources retain their previous state. */
export function refresh(
  scope: KnowledgeScope,
  previous: Snapshot | undefined,
  batch: Required<KnowledgeBatch>,
) {
  check(!previous || previous.asOf <= scope.asOf, 'Cannot backdate a knowledge update')
  const current = new Set(batch.items.map((item) => item.source))
  const removed = new Set(previous?.removed)
  const unavailable = new Set(previous?.unavailable)
  for (const source of current) {
    removed.delete(source)
    unavailable.delete(source)
  }
  for (const source of batch.removed) {
    removed.add(source)
    unavailable.delete(source)
  }
  for (const source of batch.unavailable) {
    check(!removed.has(source), 'An unavailable source cannot restore a removal')
    unavailable.add(source)
  }
  const items = mergeItems(previous?.items ?? [], batch, scope)
  const state = {
    items,
    removed: identifiers([...removed]),
    unavailable: identifiers([...unavailable]),
  }
  return {
    version: scope.version,
    revision: (previous?.revision ?? 0) + 1,
    asOf: scope.asOf,
    ...state,
  }
}

/** Separate file-derived line identities from arbitrary manually curated item IDs. */
export function lineId(source: string, line: number) {
  return 'kb:' + digest(JSON.stringify([source, line]))
}

/** A file refresh must never replace a manual batch, even one outside the current day. */
export function manualSources(items: KnowledgeItem[]) {
  return new Set(
    items.filter((item) => item.id !== lineId(item.source, item.line)).map((item) => item.source),
  )
}
