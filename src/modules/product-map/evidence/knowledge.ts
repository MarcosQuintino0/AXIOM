import {
  hiddenBlockOf,
  refutationsOf,
  supportedReview,
} from '../../../context/knowledge/authority.js'
import type { KnowledgeRecord, KnowledgeView } from '../../../context/knowledge/index.js'
import type { Authority, Delivery } from '../../../contracts/product-map.js'

/** The digest pins the exact normative statement cited by the decision. */
export interface KnowledgeAuthorityReference {
  item: string
  decision: string
  digest: string
}

interface Decision {
  authority: Authority
  reviewer?: string
}

type Index = ReadonlyMap<string, KnowledgeRecord>

function matchesScope(view: KnowledgeView, delivery: Delivery) {
  return (
    view.organization === delivery.organization &&
    view.product === delivery.product &&
    view.version === delivery.version
  )
}

function blockedByConflict(view: KnowledgeView, affected: readonly string[]) {
  const ids = new Set(affected)
  return view.conflicts.some(({ ids: participants }) => participants.some((id) => ids.has(id)))
}

function reviewAuthority(
  view: KnowledgeView,
  records: Index,
  rule: KnowledgeRecord,
  decision: KnowledgeRecord | undefined,
): Decision {
  const review = supportedReview(records, decision, rule)
  const affected = [rule.id, ...(review?.references.map(({ id }) => id) ?? [])]
  if (blockedByConflict(view, affected)) return { authority: 'conflict' }
  if (decision?.stale || !decision) return { authority: 'stale' }
  if (!review) return { authority: 'candidate' }
  const hidden = hiddenBlockOf(view)
  const refutations = refutationsOf(view)
  // The rule comes first. A challenge to another ground of the review blocks only this decision.
  for (const record of [rule, decision]) {
    if (hidden(record)) return { authority: 'stale' }
    if (refutations(record).direct.length) return { authority: 'conflict' }
  }
  if (review.verdict === 'refuted') return { authority: 'conflict' }
  return { authority: 'approved', reviewer: review.reviewer }
}

/** Use an authorized decision only for the exact, current normative claim it reviewed. */
export function knowledgeAuthority(
  view: KnowledgeView,
  delivery: Delivery,
  ref: KnowledgeAuthorityReference,
  expected: string,
): Decision | null {
  if (!matchesScope(view, delivery)) return null
  const records = new Map(view.items.map((item) => [item.id, item]))
  const rule = records.get(ref.item)
  if (!rule) return null
  if (rule.digest !== ref.digest || rule.stale) return { authority: 'stale' }
  if (rule.kind !== 'rule' || rule.text.trim() !== expected.trim())
    return { authority: 'candidate' }
  return reviewAuthority(view, records, rule, records.get(ref.decision))
}
