import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { hasExactly, parseJson, readLines } from './lines.js'
import {
  collections,
  isCount,
  isUsageCounts,
  outcomes,
  summarize,
  tally,
  type UsageCounts,
  type UsageSummary,
} from './mission.js'

const maxMissions = 10000
const invalid = 'Invalid usage summary'
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const fields = [
  'type',
  'schema',
  'mission',
  'eligible',
  'outcome',
  'maxDurationMs',
  'counts',
  'collection',
  'automatic',
]

// The search accepts at most this many hits per query.
const maxHits = 100

/** Counters that only a successful query can produce. */
const resultCounts = [
  'empty',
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
] as const

function consistentCalls(counts: UsageCounts, maxDurationMs: number) {
  const { calls, succeeded, repeated, durationMs } = counts
  const failed =
    counts.failedArguments + counts.failedScope + counts.failedCollection + counts.failedQuery
  return [
    calls === succeeded + failed,
    repeated <= Math.max(0, calls - 1),
    maxDurationMs <= durationMs,
    // The total and the maximum are rounded separately, each by at most half a millisecond.
    2 * durationMs <= calls * (2 * maxDurationMs + 1) + 1,
  ].every(Boolean)
}

function consistentResults(counts: UsageCounts) {
  const { succeeded, empty, hits, continuations } = counts
  const answered = succeeded - empty
  return [
    succeeded > 0 || resultCounts.every((name) => counts[name] === 0),
    answered >= 0,
    hits >= answered && hits <= answered * maxHits,
    // A query only omits by limit after filling it with hits.
    answered > 0 || counts.omittedLimit === 0,
    // Each hit has at most one following line, either attached or omitted.
    continuations + counts.omittedContinuations <= hits,
    // Each delivered line raises at most a direct and an indirect alert.
    counts.alerts <= 2 * (hits + continuations),
  ].every(Boolean)
}

function parseSummary(line: string): UsageSummary {
  const row = parseJson(line)
  requireThat(isRecord(row) && hasExactly(row, fields), invalid)
  const { mission, eligible, maxDurationMs, counts } = row
  const outcome = outcomes.find((name) => name === row.outcome)
  requireThat(row.type === 'summary' && row.schema === 1, invalid)
  requireThat(typeof mission === 'string' && uuid.test(mission), invalid)
  requireThat(typeof eligible === 'boolean' && outcome, invalid)
  requireThat(isUsageCounts(counts) && consistentResults(counts), invalid)
  requireThat(isCount(maxDurationMs) && consistentCalls(counts, maxDurationMs), invalid)
  const summary = summarize({ mission, eligible, outcome, maxDurationMs, counts })
  requireThat(
    row.collection === summary.collection && row.automatic === summary.automatic,
    'Inconsistent usage summary',
  )
  return summary
}

function frequencies(names: readonly string[], values: string[]) {
  return Object.fromEntries(
    names.map((name) => [name, values.filter((value) => value === name).length]),
  )
}

/**
 * Aggregate summary lines against a mission count recorded outside this monitor.
 * Missing missions stay visible, and mission IDs are used only to refuse duplicates.
 */
export async function aggregateUsage(input: AsyncIterable<string>, expected: number) {
  requireThat(
    isCount(expected) && expected >= 1 && expected <= maxMissions,
    'Expected between 1 and 10000 missions',
  )
  const summaries = new Map<string, UsageSummary>()
  for await (const line of readLines(input)) {
    const summary = parseSummary(line)
    requireThat(!summaries.has(summary.mission), 'Duplicate mission summary')
    summaries.set(summary.mission, summary)
    requireThat(summaries.size <= expected, 'More summaries than expected missions')
  }
  const rows = [...summaries.values()]
  const eligible = rows.filter((row) => row.eligible)
  return {
    type: 'report',
    schema: 1,
    missions: {
      expected,
      received: rows.length,
      missing: expected - rows.length,
      eligible: eligible.length,
      ineligible: rows.length - eligible.length,
    },
    outcomes: frequencies(
      outcomes,
      rows.map((row) => row.outcome),
    ),
    collections: frequencies(
      collections,
      rows.map((row) => row.collection),
    ),
    eligibleCollections: frequencies(
      collections,
      eligible.map((row) => row.collection),
    ),
    counts: tally((name) => rows.reduce((total, row) => total + row.counts[name], 0)),
    maxDurationMs: rows.reduce((longest, row) => Math.max(longest, row.maxDurationMs), 0),
    automatic: 'not-observable',
  } as const
}
