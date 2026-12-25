import type { taskContext } from '../../modules/knowledge/task.js'
import { compactContext } from '../../modules/knowledge/transport.js'

type TaskContext = ReturnType<typeof taskContext>

/** Outcome of the automatic reference lookup. Only `consulted` carries results. */
export interface KnowledgeLookup {
  status: 'not-requested' | 'not-configured' | 'consulted' | 'unavailable'
  results?: TaskContext[]
}

/** The lookup as sent to the operator. Only the compact pilot changes the shape of the results. */
export interface DeliveredKnowledge {
  status: KnowledgeLookup['status']
  results?: (TaskContext | ReturnType<typeof compactContext>)[]
}

/**
 * How the resume pilot built the query. `used` means that the mission subject entered the query.
 * The `outcome` label tells whether the lookup itself worked.
 */
export type ResumeUsage =
  | { request: 'specific'; subject: 'not-requested' }
  | { request: 'generic'; subject: 'used' | 'blocked' }

export interface LookupRequest {
  route: 'prepared' | 'resume'
  /** Number of task contexts that the route asks for. */
  requested: number
  resume?: ResumeUsage | undefined
}

function enabled() {
  return process.env.QA_KNOWLEDGE_USAGE === '1'
}

/** Independent of the search pilots and of the usage summary. Only the exact value 1 opts in. */
export function resumePilot() {
  return process.env.QA_KNOWLEDGE_RESUME === '1'
}

/** Only the exact values opt in. Anything else keeps the normal behavior. */
function pilot() {
  const value = process.env.QA_KNOWLEDGE_PILOT
  return value === 'expanded' || value === 'compact' ? value : undefined
}

/** Both pilots run the same expanded search. They differ only in how the results are sent. */
export function pilotOptions() {
  if (!pilot()) return {}
  return { continuation: true, definitions: true, reviews: true, terminology: true }
}

/** Send the full result when it cannot be compacted exactly. It then has no `transport` label. */
function compactOrFull(result: TaskContext) {
  try {
    return compactContext(result)
  } catch {
    return result
  }
}

function deliver(knowledge: KnowledgeLookup): DeliveredKnowledge {
  if (pilot() !== 'compact' || !knowledge.results) return knowledge
  return { ...knowledge, results: knowledge.results.map(compactOrFull) }
}

function countLookup(requested: number, { status, results = [] }: KnowledgeLookup) {
  const attempted = status === 'consulted' || status === 'unavailable'
  const attempts = attempted ? requested : 0
  const total = (measure: (result: TaskContext) => number) =>
    results.reduce((sum, result) => sum + measure(result), 0)
  return {
    requested,
    attempts,
    responses: results.length,
    errors: attempts - results.length,
    empty: results.filter((result) => !result.hits.length).length,
    hits: total((result) => result.hits.length),
    conflicts: total((result) => result.conflicts.length),
    gaps: total((result) => result.gaps.length),
    alerts: total((result) => result.alerts?.length ?? 0),
  }
}

/**
 * Run the lookup once and, only with QA_KNOWLEDGE_USAGE=1, measure what it delivered.
 * The summary holds fixed labels and numbers, never queries, IDs, sources or paths. Conflicts,
 * gaps and alerts are summed per response, so two tasks can count the same one twice.
 * Delivery does not show that an agent read the references. Lookup errors propagate unchanged.
 * Counts and duration describe the original results, before the compact pilot reshapes them.
 */
export function observeLookup(
  { route, requested, resume }: LookupRequest,
  lookup: () => KnowledgeLookup,
  clock = () => performance.now(),
) {
  if (!enabled()) return { knowledge: deliver(lookup()) }
  const started = clock()
  const knowledge = lookup()
  const durationMs = Math.round(Math.max(0, clock() - started))
  return {
    knowledge: deliver(knowledge),
    knowledgeUsage: {
      schema: 1,
      origin: 'automatic',
      manual: 'not-observable',
      measures: 'delivery',
      reading: 'not-observable',
      route,
      ...(resume && { resume }),
      outcome: knowledge.status,
      counts: countLookup(requested, knowledge),
      durationMs,
    },
  }
}
