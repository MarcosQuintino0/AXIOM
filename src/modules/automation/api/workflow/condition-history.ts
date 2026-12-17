import type { Event, Scenario } from './model.js'

type Change = {
  caseId: string
  planEvent: string
  differentCandidateIds?: string[]
  previousPlanEvent?: string
}

type Prior = { event: string; condition: string }

function compareCondition(
  item: Scenario,
  planEvent: string,
  prior: Prior | undefined,
  proposals: Map<string, string>,
): Change | undefined {
  const entry = { caseId: item.id, planEvent }
  if (prior) {
    if (prior.condition === item.condition) return
    return { ...entry, previousPlanEvent: prior.event }
  }

  const different = item.candidateIds.filter((id) => proposals.get(id) !== item.condition)
  return different.length ? { ...entry, differentCandidateIds: different } : undefined
}

/** Compare recorded text only. A reviewer decides whether the new data preserve the condition. */
export function conditionHistory(history: Event[]) {
  const proposals = new Map<string, string>()
  const previous = new Map<string, Prior>()
  const changes: Change[] = []
  for (const event of history) {
    if (event.type === 'analysis') {
      event.candidates.forEach(({ id, condition }) => proposals.set(id, condition))
    }
    if (event.type !== 'reconcile') continue
    for (const item of event.cases) {
      const difference = compareCondition(item, event.id, previous.get(item.id), proposals)
      if (difference) changes.push(difference)
      previous.set(item.id, { event: event.id, condition: item.condition })
    }
  }
  return changes.length ? { conditionChanges: changes } : {}
}
