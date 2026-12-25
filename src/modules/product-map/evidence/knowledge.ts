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

type Block = 'stale' | 'conflict' | 'none'

/** Create the value on first use, so a single lookup never pays for an index it does not need. */
function lazy<T extends object>(create: () => T): () => T {
  let value: T | undefined
  return () => (value ??= create())
}

/** Many rules can share one review, so the lineage of each record is walked only once. */
function blocksOf(view: KnowledgeView): (record: KnowledgeRecord) => Block {
  const hidden = hiddenBlockOf(view)
  const refutations = refutationsOf(view)
  const known = new Map<KnowledgeRecord, Block>()
  const find = (record: KnowledgeRecord): Block => {
    if (hidden(record)) return 'stale'
    return refutations(record).direct.length ? 'conflict' : 'none'
  }
  return (record) => {
    const block = known.get(record) ?? find(record)
    known.set(record, block)
    return block
  }
}

/** Indexes of one view, shared only by the lookups of the same preparation. */
function indexView(view: KnowledgeView) {
  return {
    records: lazy((): Index => new Map(view.items.map((item) => [item.id, item]))),
    conflicted: lazy(() => new Set(view.conflicts.flatMap(({ ids }) => ids))),
    blockOf: lazy(() => blocksOf(view)),
  }
}

function reviewAuthority(
  indexes: ReturnType<typeof indexView>,
  rule: KnowledgeRecord,
  decision: KnowledgeRecord | undefined,
): Decision {
  const review = supportedReview(indexes.records(), decision, rule)
  const conflicted = indexes.conflicted()
  if (conflicted.has(rule.id) || review?.references.some(({ id }) => conflicted.has(id)))
    return { authority: 'conflict' }
  if (decision?.stale || !decision) return { authority: 'stale' }
  if (!review) return { authority: 'candidate' }
  const blockOf = indexes.blockOf()
  // The rule comes first. A challenge to another ground of the review blocks only this decision.
  for (const record of [rule, decision]) {
    const block = blockOf(record)
    if (block !== 'none') return { authority: block }
  }
  if (review.verdict === 'refuted') return { authority: 'conflict' }
  return { authority: 'approved', reviewer: review.reviewer }
}

/**
 * Prepare one view for several lookups of the same delivery. Indexes are built on first use and
 * live only as long as the returned function, so discard it when the view is read again.
 */
export function prepareKnowledgeAuthority(
  view: KnowledgeView,
  delivery: Delivery,
): (ref: KnowledgeAuthorityReference, expected: string) => Decision | null {
  if (!matchesScope(view, delivery)) return () => null
  const indexes = indexView(view)
  return (ref, expected) => {
    const records = indexes.records()
    const rule = records.get(ref.item)
    if (!rule) return null
    if (rule.digest !== ref.digest || rule.stale) return { authority: 'stale' }
    if (rule.kind !== 'rule' || rule.text.trim() !== expected.trim())
      return { authority: 'candidate' }
    return reviewAuthority(indexes, rule, records.get(ref.decision))
  }
}

/** Use an authorized decision only for the exact, current normative claim it reviewed. */
export function knowledgeAuthority(
  view: KnowledgeView,
  delivery: Delivery,
  ref: KnowledgeAuthorityReference,
  expected: string,
): Decision | null {
  return prepareKnowledgeAuthority(view, delivery)(ref, expected)
}
