import type { KnowledgeRecord, KnowledgeReview, KnowledgeView } from './types.js'

type Index = ReadonlyMap<string, KnowledgeRecord>
type RuleVersion = Pick<KnowledgeRecord, 'id' | 'digest'>

/** IDs of the active refutations that block one exact rule version, or that only cite it. */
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

function inForce(view: KnowledgeView, item: KnowledgeRecord, stale: boolean) {
  return (
    item.stale === stale &&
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

/** Follow parents from the given IDs through the records that `expands` accepts. */
function reach(
  records: Index,
  start: readonly string[],
  expands: (item: KnowledgeRecord) => boolean,
) {
  const ids = new Set(start)
  let resolved = true
  // Iterating the growing set visits each record once, even in a damaged view.
  for (const id of ids) {
    const item = records.get(id)
    if (!item) resolved = false
    if (!item || !expands(item)) continue
    for (const parent of item.derivedFrom ?? []) ids.add(parent)
  }
  return { ids, resolved }
}

/** Challenging or relying on a refutation does not extend to the record that it rejected. */
function upholdsParents({ kind, review }: KnowledgeRecord) {
  return kind !== 'decision' || review?.verdict !== 'refuted'
}

/** Refuting a confirmation reaches what it confirmed. Refuting any other record stops there. */
function transfersRefutation(item: KnowledgeRecord) {
  return item.kind === 'decision' && upholdsParents(item)
}

function versionKey({ id, digest }: RuleVersion) {
  return id + '\n' + digest
}

/**
 * Index refutations by each exact version they cite. Targets are explicit in `derivedFrom`, while
 * `references` also lists ancestors. Absent or unresolved targets make every citation direct, so
 * an ambiguous refutation never restores an approval.
 */
function indexRefutations(view: KnowledgeView, records: Index, stale: boolean) {
  const index = new Map<string, Refutations>()
  for (const item of view.items) {
    if (!inForce(view, item, stale) || !refutes(view, item)) continue
    const { ids, resolved } = reach(records, item.derivedFrom ?? [], transfersRefutation)
    const ambiguous = !resolved || !ids.size
    for (const ref of item.review?.references ?? []) {
      const key = versionKey(ref)
      const entry = index.get(key) ?? { direct: [], indirect: [] }
      entry[ambiguous || ids.has(ref.id) ? 'direct' : 'indirect'].push(item.id)
      index.set(key, entry)
    }
  }
  return index
}

/** Collect the direct refutations of a rule and of everything that it is derived from. */
function challenges(records: Index, index: ReadonlyMap<string, Refutations>, rule: RuleVersion) {
  const { ids, resolved } = reach(records, [rule.id], upholdsParents)
  const direct = new Set(index.get(versionKey(rule))?.direct)
  ids.delete(rule.id)
  for (const id of ids) {
    const ancestor = records.get(id)
    if (!ancestor) continue
    for (const decision of index.get(versionKey(ancestor))?.direct ?? []) direct.add(decision)
  }
  return { direct, resolved }
}

/**
 * Prepare one authorized view and look up the active refutations of an exact rule version.
 * Only `direct` blocks approval. It includes direct refutations of any record the rule is derived
 * from. `indirect` cites the rule without targeting it, or targets another refutation.
 */
export function refutationsOf(view: KnowledgeView): (rule: RuleVersion) => Refutations {
  const records = new Map(view.items.map((item) => [item.id, item]))
  const index = indexRefutations(view, records, false)
  return (rule) => {
    const { direct } = challenges(records, index, rule)
    const cited = index.get(versionKey(rule))?.indirect ?? []
    return { direct: [...direct], indirect: cited.filter((id) => !direct.has(id)) }
  }
}

/**
 * Tell whether a rule must stay blocked for a reason that cannot be cited: a stale refutation
 * that would be direct if it were current, or a lineage missing from the view. Callers must
 * combine it with `refutationsOf`, which reports only current reviews.
 */
export function hiddenBlockOf(view: KnowledgeView): (rule: RuleVersion) => boolean {
  const records = new Map(view.items.map((item) => [item.id, item]))
  const index = indexRefutations(view, records, true)
  return (rule) => {
    const { direct, resolved } = challenges(records, index, rule)
    return direct.size > 0 || !resolved
  }
}
