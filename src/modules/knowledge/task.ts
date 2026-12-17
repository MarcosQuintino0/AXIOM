import type { KnowledgeView } from '../../context/knowledge/index.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { type KnowledgeQuery, searchKnowledge } from './index.js'
import type { KnowledgeTask } from './priority.js'
type Search = ReturnType<typeof searchKnowledge>

function role(hit: Search['hits'][number]) {
  if (hit.kind === 'decision') return 'review'
  if (hit.via && hit.via.relation !== 'equivalent') return 'related'
  if (hit.kind === 'rule' || hit.kind === 'document') return 'reference'
  return 'observation'
}

function nextAction(result: Search, task: KnowledgeTask, excluded: string[]) {
  if (result.conflicts.length) return 'resolve-conflict'
  if (!result.hits.length) return 'no-context'
  if (result.hits.some((hit) => hit.review?.verdict === 'refuted')) return 'review-refutation'
  if (excluded.length || result.gaps.length || result.omitted.budget || result.omitted.limit)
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
  return { ...result, task, citations, excluded, nextAction: nextAction(result, task, excluded) }
}
