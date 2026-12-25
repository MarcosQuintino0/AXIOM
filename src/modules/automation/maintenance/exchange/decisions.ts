import type { KnowledgeRecord } from '../../../../context/knowledge/index.js'
import { digest } from '../../../../core/shared/hash.js'
import { compareText } from '../view.js'
import { activeDecisions, grounds } from './grounds.js'
import type { DecisionDraft, ExchangeContext, PreviousRecord } from './model.js'
import { type TaggedRequirement, taggedRequirements } from './outdated.js'
import { proposalId } from './tag.js'

const NEXT_STEP =
  'O revisor independente reproduz o cenário, preenche veredito, justificativa, datas, autor ' +
  'e fonte e depois sincroniza uma fonte `stored` no catálogo.'

/**
 * Records that the parents cite, directly or not, including themselves. Null when any of them is
 * missing or stale, because a review cannot cite it.
 */
function closure(parents: string[], records: ReadonlyMap<string, KnowledgeRecord>) {
  const required = new Set(parents)
  const cited: { id: string; digest: string }[] = []
  // Iterating the growing set visits each transitive parent exactly once.
  for (const id of required) {
    const record = records.get(id)
    if (!record || record.stale) return null
    cited.push({ id, digest: record.digest })
    for (const parent of record.derivedFrom ?? []) required.add(parent)
  }
  return cited.sort((left, right) => compareText(left.id, right.id))
}

interface Candidate {
  previous: PreviousRecord
  match: TaggedRequirement
  /** Knowledge record of the rule that supports the criterion. */
  ruleRecord: string
}

function draft(context: ExchangeContext, candidate: Candidate): DecisionDraft[] {
  const { previous, match, ruleRecord } = candidate
  const { view, request } = context
  const { organization, product, version, revision } = view
  const derivedFrom = [...new Set([previous.record, ruleRecord])].sort(compareText)
  const records = new Map(view.items.map((item) => [item.id, item]))
  const references = closure(derivedFrom, records)
  if (!references) return []
  const { requirement, tag } = match
  const text =
    'Examinar se há divergência com a regra ' +
    requirement.rule +
    ' revisão ' +
    requirement.revision +
    ' na operação ' +
    requirement.operation +
    ', campo ' +
    requirement.subject.field +
    '.'
  const target = previous.record
  // Another citation graph or target is another review, published next to the earlier one.
  const graph = JSON.stringify([derivedFrom, references, target])
  const prefix = 'parecer-' + tag.effect + '-' + tag.revision + '-'
  let id = prefix + digest(graph).slice(0, 12)
  // A fresh opinion must not replace the disputed one or invalidate its refutation.
  for (let attempt = 1; records.has(id); attempt++) {
    id = prefix + digest(graph + ':' + attempt).slice(0, 12)
  }
  const item: DecisionDraft['item'] = {
    id,
    source: null,
    kind: 'decision',
    origin: null,
    line: null,
    version,
    text,
    validFrom: null,
    validTo: null,
    derivedFrom,
    review: {
      organization,
      product,
      revision,
      reviewedOn: null,
      author: null,
      reviewer: null,
      verdict: null,
      reason: null,
      references,
      target,
    },
  }
  return [{ item, reviewer: request.reviewer, nextStep: NEXT_STEP }]
}

/** Propositions that a decision examined, whichever of their records it cites. */
function examinedPropositions(
  context: ExchangeContext,
  divergences: PreviousRecord[],
  current: TaggedRequirement[],
) {
  const decisions = activeDecisions(context)
  const examined = divergences.filter((divergence) =>
    decisions.some((decision) =>
      current.some((match) => grounds(context, decision, match, divergence)),
    ),
  )
  return new Set(examined.map(({ tag }) => proposalId(tag)))
}

/** Divergence records that still match a linked requirement and that no decision examines. */
function candidates(context: ExchangeContext, previous: PreviousRecord[]): Candidate[] {
  const current = taggedRequirements(context)
  const divergences = previous.filter(({ tag }) => tag.nature === 'divergence')
  const examined = examinedPropositions(context, divergences, current)
  return divergences
    .filter(({ tag, stale }) => !stale && !examined.has(proposalId(tag)))
    .sort((left, right) => compareText(left.record, right.record))
    .flatMap((item) => {
      const match = current.find(
        ({ tag }) => tag.effect === item.tag.effect && tag.revision === item.tag.revision,
      )
      if (!match) return []
      const criterion = context.criteria.get(match.requirement.rule)
      if (criterion?.state !== 'linked' || !criterion.record) return []
      return [{ previous: item, match, ruleRecord: criterion.record.id }]
    })
}

/**
 * Draft one decision for each unexamined divergence. The drafts are incomplete on purpose: only an
 * independent reviewer can turn them into decisions that the collection accepts.
 */
export function draftDecisions(
  context: ExchangeContext,
  previous: PreviousRecord[],
): DecisionDraft[] {
  // Records with the same proposition share one draft: the first by record ID.
  const drafts = new Map<string, DecisionDraft>()
  for (const candidate of candidates(context, previous)) {
    const key = proposalId(candidate.previous.tag)
    if (drafts.has(key)) continue
    for (const entry of draft(context, candidate)) drafts.set(key, entry)
  }
  return [...drafts.values()].sort((left, right) => compareText(left.item.id, right.item.id))
}
