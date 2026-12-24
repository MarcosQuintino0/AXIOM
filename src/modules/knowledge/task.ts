import { refutationsOf } from '../../context/knowledge/authority.js'
import type { KnowledgeView } from '../../context/knowledge/index.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { type KnowledgeQuery, searchKnowledge } from './index.js'
import type { KnowledgeTask } from './priority.js'
type Search = ReturnType<typeof searchKnowledge>

/**
 * A delivered item cited by active refutations, even when those reviews were not delivered.
 * A direct refutation disputes the rule. An indirect one only disputes something derived from it.
 */
export interface RefutationAlert {
  kind: 'direct-refutation' | 'indirect-refutation'
  /** ID of the cited record, including a derived reference or a review. */
  rule: string
  count: number
  decisions: string[]
}

/** Alerts name at most this many decisions. `count` always keeps the total. */
const alertSample = 5

function role(hit: Search['hits'][number]) {
  if (hit.kind === 'decision') return 'review'
  if (hit.via && hit.via.relation !== 'equivalent') return 'related'
  if (hit.kind === 'rule' || hit.kind === 'document') return 'reference'
  return 'observation'
}

function alert(kind: RefutationAlert['kind'], rule: string, ids: string[]): RefutationAlert[] {
  if (!ids.length) return []
  return [{ kind, rule, count: ids.length, decisions: ids.slice(0, alertSample) }]
}

/** Check the whole authorized view, exposing only IDs and never the text of an omitted review. */
function refutationAlerts(view: KnowledgeView, hits: Search['hits']) {
  const refutations = refutationsOf(view)
  return hits
    .flatMap((hit) => (hit.continuation ? [hit, hit.continuation] : [hit]))
    .filter((hit) => hit.disputedBy || hit.disputedDerivatives)
    .flatMap((hit) => {
      const { direct, indirect } = refutations(hit)
      return [
        ...alert('direct-refutation', hit.id, direct),
        ...alert('indirect-refutation', hit.id, indirect),
      ]
    })
}

function nextAction(result: Search, task: KnowledgeTask, excluded: string[], refuted: boolean) {
  if (result.conflicts.length) return 'resolve-conflict'
  if (!result.hits.length) return 'no-context'
  if (refuted || result.hits.some((hit) => hit.review?.verdict === 'refuted'))
    return 'review-refutation'
  if (
    result.hits.some((hit) => hit.authorityIncomplete || hit.continuation?.authorityIncomplete) ||
    excluded.length ||
    result.gaps.length ||
    result.omitted.budget ||
    result.omitted.limit ||
    result.omitted.continuation
  )
    return 'review-omissions'
  if (!result.hits.some((hit) => role(hit) === 'reference')) return 'verify-expectation'
  return task === 'plan' ? 'design-scenarios' : 'check-observable-effects'
}

/** The returned references guide QA work. They never adjudicate a defect. */
export function taskContext(
  view: KnowledgeView & { excluded?: string[] },
  task: string,
  query: KnowledgeQuery,
) {
  check(task === 'plan' || task === 'investigate', 'Expected plan or investigate')
  const result = searchKnowledge(view, query, task)
  const citations = result.hits.map((hit) => ({ id: hit.id, role: role(hit) }))
  const excluded = view.excluded ?? []
  const alerts = refutationAlerts(view, result.hits)
  const refuted = alerts.some(({ kind }) => kind === 'direct-refutation')
  return {
    ...result,
    task,
    citations,
    excluded,
    ...(alerts.length && { alerts }),
    nextAction: nextAction(result, task, excluded, refuted),
  }
}
