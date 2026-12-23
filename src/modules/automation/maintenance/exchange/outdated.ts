import type { Requirement } from '../model.js'
import { compareText } from '../view.js'
import type { ExchangeContext, OutdatedRecord, PreviousRecord, Proposal, Tag } from './model.js'
import { tagOf } from './tag.js'

const NEXT_STEP =
  'O responsável decide, pelo fluxo de conhecimento, se retira a fonte. Nada é removido ' +
  'automaticamente e uma divergência confirmada permanece como histórico.'

type Reason = OutdatedRecord['reason']

export interface TaggedRequirement {
  requirement: Requirement
  /** Kind and nature do not take part in the effect and revision of a tag. */
  tag: Tag
}

/** Every current requirement with the tag that identifies its effect and revision. */
export function taggedRequirements({ view, maintenance }: ExchangeContext): TaggedRequirement[] {
  return maintenance.requirements.requirements.map((requirement) => ({
    requirement,
    tag: tagOf(view, requirement, 'evidence', 'divergence'),
  }))
}

function criterionRevised(
  { criteria }: ExchangeContext,
  tag: Tag,
  current: TaggedRequirement[],
): boolean {
  const sameEffect = current.filter((item) => item.tag.effect === tag.effect)
  if (!sameEffect.length) return false
  if (!sameEffect.some((item) => item.tag.revision === tag.revision)) return true
  return sameEffect.some(({ requirement }) => criteria.get(requirement.rule)?.state === 'changed')
}

/** The main result of an effect. The detection record (`evidence` control) has none. */
function mainResult({ kind, nature }: Tag) {
  if (kind === 'test' && nature === 'control') return 'proven'
  if (kind === 'evidence' && nature === 'divergence') return 'diverged'
  return null
}

function resultChanged(tag: Tag, proposals: Proposal[]) {
  const previous = mainResult(tag)
  if (!previous) return false
  return proposals.some((proposal) => {
    const result = mainResult(proposal.tag)
    return (
      proposal.tag.effect === tag.effect &&
      proposal.tag.revision === tag.revision &&
      result !== null &&
      result !== previous
    )
  })
}

function hasCurrentProof(tag: Tag, proposals: Proposal[]) {
  return proposals.some(
    (proposal) =>
      proposal.tag.effect === tag.effect &&
      proposal.tag.revision === tag.revision &&
      proposal.tag.kind === tag.kind &&
      proposal.tag.nature === tag.nature,
  )
}

function reasonOf(
  context: ExchangeContext,
  { tag, stale }: PreviousRecord,
  proposals: Proposal[],
  current: TaggedRequirement[],
): Reason | null {
  if (stale) return 'source-unavailable'
  if (criterionRevised(context, tag, current)) return 'criterion-revised'
  if (resultChanged(tag, proposals)) return 'result-changed'
  return hasCurrentProof(tag, proposals) ? null : 'without-current-proof'
}

/**
 * Point out the records of earlier exchanges that the current suite and evidence no longer
 * support, each with its first applicable reason. Nothing is removed.
 */
export function outdatedRecords(
  context: ExchangeContext,
  previous: PreviousRecord[],
  proposals: Proposal[],
): OutdatedRecord[] {
  const current = taggedRequirements(context)
  const { responsible } = context.request
  return previous
    .flatMap((item) => {
      const reason = reasonOf(context, item, proposals, current)
      if (!reason) return []
      const { record, source } = item
      return [{ record, source, reason, responsible, nextStep: NEXT_STEP }]
    })
    .sort((left, right) => compareText(left.record, right.record))
}
