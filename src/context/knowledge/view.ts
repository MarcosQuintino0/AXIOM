import { fingerprint, retain, retireOpposed, valid } from './merge.js'
import type {
  KnowledgeConflict,
  KnowledgeGap,
  KnowledgeItem,
  KnowledgeRecord,
  KnowledgeScope,
  KnowledgeView,
  Snapshot,
} from './types.js'

function conflicts(items: KnowledgeRecord[]): KnowledgeConflict[] {
  const groups = new Map<string, { ids: string[]; values: Set<string> }>()
  for (const item of items) {
    if (!item.claim) continue
    const { key, value } = item.claim
    const group = groups.get(key) ?? { ids: [], values: new Set<string>() }
    group.ids.push(item.id)
    group.values.add(value)
    groups.set(key, group)
  }
  return [...groups].flatMap(([key, { ids, values }]) => (values.size > 1 ? [{ key, ids }] : []))
}

/**
 * Apply the grant before validity. An expired dependency then retires approvals only when the
 * refutation and its whole lineage are authorized, so a hidden review is never inferred.
 */
function project(
  scope: KnowledgeScope,
  items: KnowledgeItem[],
  revoked: Set<string>,
  unavailable: Set<string>,
) {
  const allowed = new Set(scope.sources)
  const active = (item: KnowledgeItem) => valid(item, scope.asOf)
  const granted = retain(items, (item) => allowed.has(item.source) && !revoked.has(item.source))
  const visible = retireOpposed(granted, retain(granted, active), active)
  const staleIds = new Set<string>()
  return visible.map((item) => {
    const stale =
      unavailable.has(item.source) ||
      Boolean(item.derivedFrom?.some((parent) => staleIds.has(parent)))
    if (stale) staleIds.add(item.id)
    return { ...item, stale, digest: fingerprint(item) }
  })
}

function markUnavailableItems(
  date: string,
  all: KnowledgeItem[],
  items: KnowledgeRecord[],
  reasons: Map<string, KnowledgeGap['reason']>,
) {
  const available = new Set(items.map((item) => item.id))
  for (const item of all) {
    if (available.has(item.id)) continue
    // A missing dependency of a current item takes precedence over unrelated expired items.
    if (valid(item, date)) reasons.set(item.source, 'dependency')
    else if (!reasons.has(item.source)) reasons.set(item.source, 'outside-validity')
  }
}

function sourceGaps(
  scope: KnowledgeScope,
  snapshot: Snapshot | undefined,
  items: KnowledgeRecord[],
  revoked: Set<string>,
) {
  const gaps: KnowledgeGap[] = []
  const reasons = new Map<string, KnowledgeGap['reason']>()
  const {
    items: all,
    unavailable,
    removed,
  } = snapshot ?? { items: [], unavailable: [], removed: [] }
  markUnavailableItems(scope.asOf, all, items, reasons)
  for (const source of unavailable) reasons.set(source, 'unavailable')
  for (const source of removed) reasons.set(source, 'removed')
  for (const source of revoked) reasons.set(source, 'revoked')
  const known = new Set(items.map((item) => item.source))
  for (const source of scope.sources) {
    const reason = reasons.get(source)
    if (reason || !known.has(source)) gaps.push({ source, reason: reason ?? 'missing' })
  }
  return gaps
}

/** Compute gaps and conflicting claims only after filtering the dependency closure. */
export function authorizedView(
  scope: KnowledgeScope,
  snapshot: Snapshot | undefined,
  revoked: Set<string>,
): KnowledgeView {
  const { organization, product, version, asOf } = scope
  const items = project(scope, snapshot?.items ?? [], revoked, new Set(snapshot?.unavailable))
  return {
    organization,
    product,
    version,
    asOf,
    revision: snapshot?.revision ?? 0,
    items,
    conflicts: conflicts(items),
    gaps: sourceGaps(scope, snapshot, items, revoked),
  }
}
