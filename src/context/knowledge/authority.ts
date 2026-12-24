import type { KnowledgeRecord, KnowledgeReview, KnowledgeView } from './types.js'

type Index = ReadonlyMap<string, KnowledgeRecord>
type RuleVersion = Pick<KnowledgeRecord, 'id' | 'digest'>

/** IDs of the active refutations that cite one exact rule version, split by what they target. */
interface Refutations {
  direct: string[]
  indirect: string[]
}

function cites(item: KnowledgeRecord, rule: RuleVersion) {
  return (
    item.review?.references.some((ref) => ref.id === rule.id && ref.digest === rule.digest) ?? false
  )
}

/** Return the review only when it targets this exact rule and its whole citation graph is current. */
export function supportedReview(
  records: Index,
  item: KnowledgeRecord | undefined,
  rule: RuleVersion,
): KnowledgeReview | undefined {
  if (item?.kind !== 'decision' || item.stale) return undefined
  if (!item.derivedFrom?.includes(rule.id) || !cites(item, rule)) return undefined
  const supported = item.review?.references.every(({ id, digest }) => {
    const cited = records.get(id)
    return cited?.digest === digest && !cited.stale
  })
  return supported ? item.review : undefined
}

function inForce(view: KnowledgeView, item: KnowledgeRecord) {
  return (
    item.version === view.version &&
    (item.validFrom ?? view.asOf) <= view.asOf &&
    (item.validTo ?? view.asOf) >= view.asOf
  )
}

function refutes(view: KnowledgeView, { kind, review }: KnowledgeRecord) {
  return (
    kind === 'decision' &&
    review?.verdict === 'refuted' &&
    review.organization === view.organization &&
    review.product === view.product
  )
}

/**
 * Targets are explicit in `derivedFrom`; `references` also lists their ancestors. Refuting a
 * decision reaches what that decision reviewed. Absent or unresolved targets count as direct,
 * so an ambiguous refutation never restores an approval.
 */
function targetsRule(records: Index, decision: KnowledgeRecord, rule: RuleVersion) {
  const targets = new Set(decision.derivedFrom)
  if (!targets.size) return true
  // Iterating the growing set visits each reviewed decision once, even in a damaged view.
  for (const id of targets) {
    const target = records.get(id)
    if (id === rule.id || !target) return true
    if (target.kind !== 'decision') continue
    for (const parent of target.derivedFrom ?? []) targets.add(parent)
  }
  return false
}

/**
 * Prepare one authorized view and look up the active refutations of an exact rule version.
 * Only `direct` blocks approval. `indirect` cites the rule solely as an ancestor of its target.
 */
export function refutationsOf(view: KnowledgeView): (rule: RuleVersion) => Refutations {
  const records = new Map(view.items.map((item) => [item.id, item]))
  const active = view.items.filter((item) => inForce(view, item) && refutes(view, item))
  return (rule) => {
    const found: Refutations = { direct: [], indirect: [] }
    for (const item of active) {
      if (!cites(item, rule)) continue
      found[targetsRule(records, item, rule) ? 'direct' : 'indirect'].push(item.id)
    }
    return found
  }
}
