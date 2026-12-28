import { requireThat } from '../../src/core/shared/assertions.js'

/** Valid pairs of one study. The warm-up pair comes before them and is never reported. */
export const validPairs = 10

export type PairOrder = 'AB' | 'BA'

/** Wall time of the same mission with a process per command (A) and a process per mission (B). */
export interface SpeedPair {
  pair: number
  order: PairOrder
  msA: number
  msB: number
}

/** Alternate which arm starts. Pair 0 is the warm-up. */
export function orderOf(pair: number): PairOrder {
  requireThat(Number.isSafeInteger(pair) && pair >= 0, 'Expected a pair number')
  return pair % 2 === 1 ? 'AB' : 'BA'
}

/** Refuse to measure outside a slot granted by the laboratory queue. */
export function checkLease(environment: NodeJS.ProcessEnv) {
  requireThat(
    environment.LAB_VAGA?.trim() && environment.LAB_PROJETO?.trim(),
    'Run this study through the laboratory queue (npm run lab)',
  )
}

/** Middle value, or the mean of the two middle values. */
export function median(values: readonly number[]) {
  const ordered = [...values].sort((left, right) => left - right)
  const low = ordered[Math.floor((ordered.length - 1) / 2)]
  const high = ordered[Math.floor(ordered.length / 2)]
  requireThat(low !== undefined && high !== undefined, 'Expected at least one value')
  return (low + high) / 2
}

function isDuration(value: number) {
  return Number.isFinite(value) && value > 0
}

function checkPairs(pairs: readonly SpeedPair[]) {
  requireThat(pairs.length === validPairs, 'Expected ' + validPairs + ' valid pairs')
  for (const [index, { pair, order, msA, msB }] of pairs.entries()) {
    requireThat(pair === index + 1 && order === orderOf(pair), 'Unexpected pair or order')
    requireThat(isDuration(msA) && isDuration(msB), 'Expected positive durations')
  }
}

function rounded(value: number, digits: number) {
  return Number(value.toFixed(digits))
}

/** Summarize a complete study. Ratios are B divided by A, so a value below 1 favors B. */
export function summarize(pairs: readonly SpeedPair[]) {
  checkPairs(pairs)
  const timesA = pairs.map(({ msA }) => msA)
  const timesB = pairs.map(({ msB }) => msB)
  const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0)
  return {
    totalMs: { A: rounded(total(timesA), 2), B: rounded(total(timesB), 2) },
    medianMs: { A: rounded(median(timesA), 2), B: rounded(median(timesB), 2) },
    ratioOfTotals: rounded(total(timesB) / total(timesA), 4),
    medianPairRatio: rounded(median(pairs.map(({ msA, msB }) => msB / msA)), 4),
  }
}

/** Build the content of `result.json`: timings only, never the mission or what it observed. */
export function speedReport(pairs: readonly SpeedPair[]) {
  return {
    schema: 1,
    scope: 'local-microbenchmark',
    arms: { A: 'process-per-command', B: 'process-per-mission' },
    ratio: 'B/A',
    runtime: { node: process.version, platform: process.platform },
    warmupPairs: 1,
    summary: summarize(pairs),
    decision: decideSpeed(pairs),
    pairs: pairs.map(({ pair, order, msA, msB }) => ({
      pair,
      order,
      msA: rounded(msA, 2),
      msB: rounded(msB, 2),
    })),
  }
}

/** Apply the experiment rule before rounding times for display. */
export function decideSpeed(pairs: readonly SpeedPair[]) {
  checkPairs(pairs)
  const totals = (order: PairOrder) =>
    pairs
      .filter((p) => p.order === order)
      .reduce((total, p) => ({ A: total.A + p.msA, B: total.B + p.msB }), { A: 0, B: 0 })
  const AB = totals('AB')
  const BA = totals('BA')
  const wins = pairs.filter((p) => p.msB < p.msA).length
  const met = wins >= 9 && AB.B < AB.A && BA.B < BA.A && AB.B + BA.B <= 0.85 * (AB.A + BA.A)
  return { wins, met, AB, BA }
}
