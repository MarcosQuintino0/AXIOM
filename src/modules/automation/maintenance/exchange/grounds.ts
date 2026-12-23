import type { KnowledgeRecord } from '../../../../context/knowledge/index.js'
import type { ExchangeContext, PreviousRecord } from './model.js'
import type { TaggedRequirement } from './outdated.js'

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

/**
 * Whether an active decision answers the requirement through this divergence record. Citing a
 * record only as an ancestor, or reviewing against another rule record, is not an examination.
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
    supportedBy(decision, { id: divergence.record, digest: divergence.digest }) &&
    supportedBy(decision, criterion.record)
  )
}
