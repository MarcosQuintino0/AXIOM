import type { KnowledgeRecord, KnowledgeView } from '../../../../context/knowledge/index.js'
import { judgedParents, overturnedParents } from '../../../../context/knowledge/review-target.js'
import { challengeOf, examinedDivergences } from './criteria.js'
import type { ExchangeContext, PreviousRecord } from './model.js'
import type { TaggedRequirement } from './outdated.js'

type Index = ReadonlyMap<string, KnowledgeRecord>
type Soundness = (decision: KnowledgeRecord) => boolean

const prepared = new WeakMap<KnowledgeView, Soundness>()

/** Decisions of the authorized view that are not stale. */
export function activeDecisions({ view }: ExchangeContext) {
  return view.items.filter((item) => item.kind === 'decision' && !item.stale)
}

/** Whether the record is a direct parent of the decision, reviewed exactly as it is now. */
function supportedBy(decision: KnowledgeRecord, record: { id: string; digest: string }) {
  return Boolean(
    decision.derivedFrom?.includes(record.id) &&
    decision.review?.references.some(
      ({ id, digest }) => id === record.id && digest === record.digest,
    ),
  )
}

/** Everything that a refutation rejects, even a stale one, including what it confirmed. */
function rejected(view: KnowledgeView, records: Index) {
  const refutations = view.items.filter(({ review }) => review?.verdict === 'refuted')
  const ids = new Set(refutations.flatMap((item) => judgedParents(item)))
  // Iterating the growing set visits each record once.
  for (const id of ids) {
    const item = records.get(id)
    for (const parent of item ? overturnedParents(item) : []) ids.add(parent)
  }
  return ids
}

/**
 * Records that the verdict rests on. The examined divergence is left out, because an opposite
 * verdict about it is a competing decision. A confirmation still rests on its sources.
 */
function basesOf(decision: KnowledgeRecord, records: Index) {
  const examined = new Set(examinedDivergences(decision, records))
  const grounds = (decision.derivedFrom ?? []).filter((id) => !examined.has(id))
  if (decision.review?.verdict === 'refuted') return grounds
  return [...grounds, ...[...examined].flatMap((id) => records.get(id)?.derivedFrom ?? [])]
}

/** Tell whether neither a decision nor anything it rests on is refuted. Each view is read once. */
function soundnessOf(view: KnowledgeView): Soundness {
  const known = prepared.get(view)
  if (known) return known
  const records = new Map(view.items.map((item) => [item.id, item]))
  const refuted = rejected(view, records)
  const challenge = challengeOf(view)
  const lookup: Soundness = (decision) =>
    !refuted.has(decision.id) &&
    basesOf(decision, records).every((id) => {
      const record = records.get(id)
      return record !== undefined && challenge(record) === null
    })
  prepared.set(view, lookup)
  return lookup
}

/**
 * Whether an active decision answers the requirement through this divergence record. Citing a
 * record only as an ancestor, reviewing against another rule record, or judging the rule itself
 * while citing the divergence, is not an examination. A refuted decision, or one that rests on a
 * refuted record, answers nothing.
 */
export function grounds(
  context: ExchangeContext,
  decision: KnowledgeRecord,
  { requirement, tag }: TaggedRequirement,
  divergence: PreviousRecord,
): boolean {
  const criterion = context.criteria.get(requirement.rule)
  if (criterion?.state !== 'linked' || !criterion.record) return false
  const { nature, effect, revision } = divergence.tag
  return (
    nature === 'divergence' &&
    effect === tag.effect &&
    revision === tag.revision &&
    judgedParents(decision).includes(divergence.record) &&
    supportedBy(decision, { id: divergence.record, digest: divergence.digest }) &&
    supportedBy(decision, criterion.record) &&
    soundnessOf(context.view)(decision)
  )
}
