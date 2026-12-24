import { randomUUID } from 'node:crypto'

import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { type ContextOutcome, type FailureStage, runContext } from './context.js'

const countNames = [
  'calls',
  'succeeded',
  'repeated',
  'empty',
  'failedArguments',
  'failedScope',
  'failedCollection',
  'failedQuery',
  'rejected',
  'hits',
  'conflicts',
  'gaps',
  'excluded',
  'omittedInactive',
  'omittedBudget',
  'omittedLimit',
  'omittedContinuations',
  'continuations',
  'alerts',
  'durationMs',
] as const

type CountName = (typeof countNames)[number]
export type UsageCounts = Record<CountName, number>

export const outcomes = ['finished', 'aborted', 'incomplete', 'failed'] as const
export type MissionOutcome = (typeof outcomes)[number]

export const collections = [
  'observed',
  'partial',
  'failed',
  'no-query',
  'not-eligible',
  'unknown',
] as const
type CollectionState = (typeof collections)[number]

interface MissionFacts {
  mission: string
  eligible: boolean
  outcome: MissionOutcome
  maxDurationMs: number
  counts: UsageCounts
}

const failureCounts = {
  arguments: 'failedArguments',
  scope: 'failedScope',
  collection: 'failedCollection',
  query: 'failedQuery',
} as const satisfies Record<FailureStage, CountName>

/** Accept only nonnegative safe integers from external summaries. */
export function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0
}

/** Reject missing, additional or invalid counters. */
export function isUsageCounts(value: unknown): value is UsageCounts {
  return (
    isRecord(value) &&
    Object.keys(value).length === countNames.length &&
    countNames.every((name) => isCount(value[name]))
  )
}

/** Build every counter from one rule and verify the totals. */
export function tally(read: (name: CountName) => number): UsageCounts {
  const counts: unknown = Object.fromEntries(countNames.map((name) => [name, read(name)]))
  requireThat(isUsageCounts(counts), 'Invalid usage counts')
  return counts
}

// Observed and no-query both require a mission that finished without losing a command.
function classify({ eligible, outcome, counts }: MissionFacts): CollectionState {
  const lost = counts.calls - counts.succeeded + counts.rejected
  if (counts.succeeded) return lost || outcome !== 'finished' ? 'partial' : 'observed'
  if (lost) return 'failed'
  if (outcome !== 'finished') return 'unknown'
  return eligible ? 'no-query' : 'not-eligible'
}

/** Create the only record meant to be kept: a random mission ID, states and numbers. */
export function summarize(facts: MissionFacts) {
  return {
    type: 'summary',
    schema: 1,
    ...facts,
    collection: classify(facts),
    automatic: 'not-observable',
  } as const
}

export type UsageSummary = ReturnType<typeof summarize>

function countOutcome(counts: UsageCounts, outcome: ContextOutcome) {
  if (!outcome.ok) {
    counts[failureCounts[outcome.stage]]++
    return
  }
  const { hits, conflicts, gaps, excluded, omitted } = outcome.result
  counts.succeeded++
  if (!hits.length) counts.empty++
  counts.hits += hits.length
  counts.conflicts += conflicts.length
  counts.gaps += gaps.length
  counts.excluded += excluded.length
  counts.omittedInactive += omitted.inactive
  counts.omittedBudget += omitted.budget + (omitted.support?.budget ?? 0)
  counts.omittedLimit += omitted.limit + (omitted.support?.limit ?? 0)
  counts.omittedContinuations += omitted.continuation ?? 0
  counts.continuations += hits.filter((hit) => hit.continuation).length
  counts.alerts += outcome.result.alerts?.length ?? 0
}

/** Observe one mission in memory. Repetition digests never leave this closure. */
export function openMission(eligible: boolean, clock = () => performance.now()) {
  const mission = randomUUID()
  const counts = tally(() => 0)
  const seen = new Set<string>()
  const duration = { total: 0, max: 0 }

  function query(args: string[]) {
    const key = digest(JSON.stringify(args))
    const started = clock()
    const outcome = runContext(args)
    const elapsed = Math.max(0, clock() - started)
    duration.total += elapsed
    duration.max = Math.max(duration.max, elapsed)
    counts.calls++
    if (seen.has(key)) counts.repeated++
    seen.add(key)
    countOutcome(counts, outcome)
    return outcome
  }

  function reject() {
    counts.rejected++
  }

  function close(outcome: MissionOutcome) {
    return summarize({
      mission,
      eligible,
      outcome,
      maxDurationMs: Math.round(duration.max),
      counts: { ...counts, durationMs: Math.round(duration.total) },
    })
  }

  return { mission, query, reject, close }
}

export type Mission = ReturnType<typeof openMission>
