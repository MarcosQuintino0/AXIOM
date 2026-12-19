import type { ArmCost, Metric, MissionRecord, Role, TokenColumns, Usage } from './types.js'

/** Sum measured values. Any value not measured or lost to a technical failure makes the sum unknown. */
export function sumMetric(values: Metric[]): number | null {
  let total = 0
  for (const value of values) {
    if (value === 'not-applicable') continue
    if (typeof value !== 'number') return null
    total += value
  }
  return values.some((value) => typeof value === 'number') ? total : null
}

function add(left: number | null, right: number | null) {
  return left === null || right === null ? null : left + right
}

/** Keep fresh input, output, cache reads and cache writes in separate, non-overlapping columns. */
function tokens(records: MissionRecord[], role: Role): TokenColumns {
  const usages = records
    .filter((entry) => entry.role === role)
    .flatMap((entry) => entry.stages.map((step) => step.usage))
  const column = (key: keyof Usage) => {
    const values = usages.map((usage) => usage[key])
    if (role === 'operator' && values.includes('not-applicable')) return null
    return sumMetric(values)
  }
  const input = column('input')
  const output = column('output')
  const cacheRead = column('cacheRead')
  const cacheWrite = column('cacheWrite')
  const total = add(add(input, output), add(cacheRead, cacheWrite))
  return { input, output, cacheRead, cacheWrite, total }
}

function median(values: number[]): number | null {
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle]
  if (upper === undefined) return null
  const lower = sorted[sorted.length % 2 ? middle : middle - 1] ?? upper
  return (lower + upper) / 2
}

/** Group attempts by mission and keep only the latest attempt as the mission outcome. */
export function latestAttempts(records: MissionRecord[]): Map<string, MissionRecord[]> {
  const byMission = Map.groupBy(records, (entry) => entry.mission)
  const latest = new Map<string, MissionRecord[]>()
  for (const [mission, entries] of byMission) {
    const keys = new Set(
      entries.map((e) => JSON.stringify([e.product, e.delivery, e.family, e.pair])),
    )
    if (keys.size > 1) throw new Error('Ambiguous mission ID within a series: ' + mission)
    const last = Math.max(...entries.map((entry) => entry.attempt))
    latest.set(
      mission,
      entries.filter((entry) => entry.attempt === last),
    )
  }
  return latest
}

/** The judge decides when present. Every decisive record must be correct and proven. */
export function provenSuccess(attempt: MissionRecord[]): boolean | null {
  if (attempt.some((e) => e.role !== 'preparation' && e.verdict === 'abandoned')) return false
  const judges = attempt.filter((entry) => entry.role === 'judge')
  const decisive = judges.length ? judges : attempt.filter((entry) => entry.role === 'operator')
  if (
    !decisive.length ||
    decisive.some((e) => !['correct', 'incorrect', 'abandoned'].includes(e.verdict))
  )
    return null
  return decisive.every((e) => e.verdict === 'correct' && e.proven)
}

function missionDuration(records: MissionRecord[]): number | null {
  const operator = records.filter((entry) => entry.role === 'operator')
  const values = operator.flatMap((entry) => entry.stages.map((step) => step.durationMs))
  return values.includes('not-applicable') ? null : sumMetric(values)
}

function clientCost(records: MissionRecord[]) {
  const currencies = new Set(
    records
      .filter((entry) => typeof entry.clientCost.amount === 'number')
      .map((entry) => entry.clientCost.currency),
  )
  const amount = sumMetric(records.map((entry) => entry.clientCost.amount))
  const [currency] = currencies
  if (currencies.size !== 1 || !currency) return { clientCost: null, currency: null }
  return { clientCost: amount, currency }
}

/**
 * Tokens per proven mission divide every operator token of every attempt and agent of the arm
 * by the missions judged correct with proof. Missing counters or zero successes leave it undefined.
 */
export function armCost(records: MissionRecord[]): ArmCost {
  const latest = latestAttempts(records)
  const proven = [...latest.values()].filter(provenSuccess).length
  const abandoned = [...latest.values()].filter((entries) =>
    entries.some((entry) => entry.role !== 'preparation' && entry.verdict === 'abandoned'),
  ).length
  const absent = [...Map.groupBy(records, (entry) => entry.mission).values()].some((group) => {
    const attempts = new Set(
      group.filter((entry) => entry.role === 'operator').map((entry) => entry.attempt),
    )
    return group.some((entry) => entry.attempt > attempts.size)
  })
  const unknown = [...latest.values()].some((entries) => provenSuccess(entries) === null)
  const operator = absent
    ? { input: null, output: null, cacheRead: null, cacheWrite: null, total: null }
    : tokens(records, 'operator')
  const durations = [...Map.groupBy(records, (entry) => entry.mission).values()].map(
    missionDuration,
  )
  const complete = !absent && durations.every((value) => value !== null)
  const reason =
    operator.total === null || unknown || !complete
      ? 'incomplete'
      : proven === 0
        ? 'no-successes'
        : 'ok'
  return {
    missions: latest.size,
    proven,
    abandoned,
    operator,
    judge: tokens(records, 'judge'),
    preparation: tokens(records, 'preparation'),
    tokensPerProven: reason === 'ok' && operator.total !== null ? operator.total / proven : null,
    reason,
    medianMs: complete ? median(durations.filter((value) => value !== null)) : null,
    humanMs: sumMetric(records.map((entry) => entry.humanMs)),
    interventions: sumMetric(records.map((entry) => entry.interventions)),
    ...clientCost(records),
  }
}
