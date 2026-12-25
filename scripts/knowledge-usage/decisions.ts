import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { hasExactly } from './lines.js'
import { isCount } from './mission.js'

const maxExpected = 10_000
const maxRowCount = 1_000_000
const maxMeasure = 1_000_000_000
const decisions = ['proven', 'incorrect', 'unproven', 'unknown', 'budget', 'error'] as const
const fields = [
  'slot',
  'available',
  'automatic',
  'requests',
  'responses',
  'empty',
  'reads',
  'decision',
  'tokens',
  'ms',
]

type Decision = (typeof decisions)[number]

interface Flags {
  available: boolean
  automatic: boolean
}

interface Lookups {
  requests: number
  responses: number
  empty: number
  reads: number
}

interface Row extends Flags, Lookups {
  slot: number
  decision: Decision
  tokens: number | null
  ms: number | null
}

function isWithin(value: unknown, max: number): value is number {
  return isCount(value) && value <= max
}

function isMeasure(value: unknown): value is number | null {
  return value === null || isWithin(value, maxMeasure)
}

function parseFlags({ available, automatic }: Record<string, unknown>): Flags {
  requireThat(
    typeof available === 'boolean' && typeof automatic === 'boolean',
    'Invalid availability flags',
  )
  requireThat(available || !automatic, 'Automatic delivery without availability')
  return { available, automatic }
}

function parseLookups(row: Record<string, unknown>): Lookups {
  const { requests, responses, empty, reads } = row
  requireThat(
    isWithin(requests, maxRowCount) &&
      isWithin(responses, maxRowCount) &&
      isWithin(empty, maxRowCount) &&
      isWithin(reads, maxRowCount),
    'Invalid lookup counts',
  )
  requireThat(empty <= responses && responses <= requests, 'Inconsistent lookup counts')
  return { requests, responses, empty, reads }
}

function parseRow(value: unknown, expected: number): Row {
  requireThat(isRecord(value) && hasExactly(value, fields), 'Invalid decision row')
  const { slot, tokens, ms } = value
  requireThat(isWithin(slot, expected) && slot >= 1, 'Invalid slot')
  requireThat(isMeasure(tokens) && isMeasure(ms), 'Invalid measurement')
  const decision = decisions.find((name) => name === value.decision)
  requireThat(decision, 'Invalid decision')
  const flags = parseFlags(value)
  const lookups = parseLookups(value)
  requireThat(flags.available || lookups.requests === 0, 'Lookup without availability')
  return { slot, ...flags, ...lookups, decision, tokens, ms }
}

function parseTrial(value: unknown) {
  requireThat(isRecord(value) && hasExactly(value, ['expected', 'rows']), 'Invalid decision trial')
  const { expected, rows } = value
  requireThat(
    isWithin(expected, maxExpected) && expected >= 1,
    'Expected between 1 and 10000 missions',
  )
  requireThat(Array.isArray(rows), 'Invalid decision rows')
  requireThat(rows.length <= expected, 'More rows than expected missions')
  const parsed = Array.from(rows, (row: unknown) => parseRow(row, expected))
  requireThat(new Set(parsed.map(({ slot }) => slot)).size === parsed.length, 'Duplicate slot')
  return { expected, rows: parsed }
}

/** The total covers known values only and stays null when nothing was measured. */
function measure(values: (number | null)[]) {
  const known = values.filter((value) => value !== null)
  return {
    knownTotal: known.length ? known.reduce((total, value) => total + value, 0) : null,
    known: known.length,
    missing: values.length - known.length,
  }
}

function countDecisions(rows: Row[]) {
  const counts: Record<Decision, number> = {
    proven: 0,
    incorrect: 0,
    unproven: 0,
    unknown: 0,
    budget: 0,
    error: 0,
  }
  for (const { decision } of rows) counts[decision] += 1
  return counts
}

/**
 * Aggregate the synthetic trial rows of one anonymous arm without exposing slots.
 * Measurement gaps count received rows; absent rows appear only in `missions.missing`.
 * Deliveries and reads are observations and never prove that the agent used the content.
 * Failures use fixed messages and never quote the input.
 */
export function summarizeDecisions(value: unknown) {
  const { expected, rows } = parseTrial(value)
  const count = (accepts: (row: Row) => boolean) => rows.filter(accepts).length
  const sum = (name: keyof Lookups) => rows.reduce((total, row) => total + row[name], 0)
  const requests = sum('requests')
  const responses = sum('responses')
  const outcomes = countDecisions(rows)
  const tokens = measure(rows.map((row) => row.tokens))
  const complete = rows.length === expected && tokens.missing === 0
  return {
    missions: { expected, received: rows.length, missing: expected - rows.length },
    available: count((row) => row.available),
    automatic: count((row) => row.automatic),
    lookups: {
      missionsWithLookup: count((row) => row.requests > 0),
      availableWithoutLookup: count((row) => row.available && row.requests === 0),
      requests,
      responses,
      empty: sum('empty'),
      lost: requests - responses,
    },
    originals: { missionsWithRead: count((row) => row.reads > 0), reads: sum('reads') },
    outcomes,
    tokens,
    ms: measure(rows.map((row) => row.ms)),
    tokensPerProven:
      complete && outcomes.proven > 0 && tokens.knownTotal !== null
        ? tokens.knownTotal / outcomes.proven
        : null,
  }
}
