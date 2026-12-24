import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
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

/**
 * Losing one dependency of a multi-target challenge must not rehabilitate a surviving
 * target by accident. Retire carried confirmations of that target with the challenge.
 * Explicitly replacing the review source is a separate editorial decision.
 */
function retireOpposed(
  previous: KnowledgeItem[],
  merged: KnowledgeItem[],
  replaced: Set<string>,
  asOf: string,
) {
  const kept = new Set(merged.map((item) => item.id))
  const contested = new Set<string>()
  for (const item of previous) {
    if (item.review?.verdict !== 'refuted' || replaced.has(item.source) || kept.has(item.id))
      continue
    if ((item.validFrom ?? asOf) > asOf || (item.validTo ?? asOf) < asOf) continue
    for (const id of item.derivedFrom ?? []) if (kept.has(id)) contested.add(id)
  }
  if (!contested.size) return merged
  return retain(
    merged,
    (item) =>
      item.review?.verdict !== 'confirmed' ||
      !item.review.references.some((reference) => contested.has(reference.id)),
  )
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
  const merged = retireOpposed(previous, ordered, replaced, scope.asOf)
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
