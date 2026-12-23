import type { Interval, Summary } from './model.js'

/** Largest probability that the median may fall outside the interval. */
const MAX_MISS = 0.05

function ascending(values: number[]) {
  return [...values].sort((left, right) => left - right)
}

/**
 * Median, nearest-rank p95 and range of a sample, without rounding.
 * The median of an even sample is the mean of the two central values.
 * Returns null for an empty sample.
 */
export function summarize(values: number[]): Summary | null {
  const ordered = ascending(values)
  const min = ordered[0]
  const max = ordered.at(-1)
  const low = ordered[Math.floor((ordered.length - 1) / 2)]
  const high = ordered[Math.floor(ordered.length / 2)]
  const p95 = ordered[Math.ceil((ordered.length * 95) / 100) - 1]
  const empty = min === undefined || max === undefined || p95 === undefined
  if (empty || low === undefined || high === undefined) return null
  return { samples: ordered.length, median: (low + high) / 2, p95, min, max }
}

/**
 * Largest rank k such that the k-th smallest and k-th largest values enclose the median with
 * at least 95% confidence, or 0 when no rank does. Works in logarithms to avoid underflow.
 */
function intervalRank(size: number) {
  let logTerm = -size * Math.LN2
  let tail = Math.exp(logTerm)
  let rank = 0
  while (2 * tail <= MAX_MISS && rank < size / 2) {
    rank += 1
    logTerm += Math.log((size - rank + 1) / rank)
    tail += Math.exp(logTerm)
  }
  return rank
}

/**
 * Distribution-free interval of the median from order statistics, with exact binomial(n, 1/2)
 * coverage of at least 95%. Returns null for fewer than six values.
 */
export function medianInterval(values: number[]): Interval | null {
  const ordered = ascending(values)
  const rank = intervalRank(ordered.length)
  const low = ordered[rank - 1]
  const high = ordered[ordered.length - rank]
  if (low === undefined || high === undefined) return null
  return { low, high }
}

/** Round for deterministic output. Never returns negative zero. */
export function round(value: number, digits = 3): number {
  const scale = 10 ** digits
  return Math.round(value * scale) / scale + 0
}
