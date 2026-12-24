import type { Medida, Par, Rodada } from '../../contracts/performance.js'

/** Below this number of responses the p99 rests on too few calls. */
export const MIN_RESPONSES_P99 = 1000

/** The first call may run a few metadata queries only once, so a small difference says nothing. */
const CACHE_FACTOR = 2
const CACHE_MIN_QUERIES = 5

/** True when repeating a call makes far fewer queries than its first time: a cache answers them. */
export const cacheHides = (first: number, repeated: number): boolean =>
  first >= repeated * CACHE_FACTOR && first - repeated >= CACHE_MIN_QUERIES

/** Middle value, or the mean of the two middle ones. */
export function median(values: readonly number[]): number {
  if (!values.length) throw new Error('Mediana de lista vazia')
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle] ?? Number.NaN
  return sorted.length % 2 ? upper : ((sorted[middle - 1] ?? upper) + upper) / 2
}

/** Positive means the altered version took less time. */
export function gainPercent(before: number, after: number): number {
  if (before <= 0) throw new Error('Tempo original precisa ser maior que zero')
  return ((before - after) / before) * 100
}

/** Time of a round in the chosen measure. */
const valueOf = (round: Rodada, medida: Medida): number =>
  medida === 'p99' ? round.p99_ms : round.p95_ms

/** p99 only when every round has enough responses, otherwise p95. */
export function chooseMeasure(rounds: readonly Rodada[]): Medida {
  return rounds.every((round) => round.respostas >= MIN_RESPONSES_P99) ? 'p99' : 'p95'
}

/** Above this difference between two arms of the same version no useful gain can be proven. */
export const STABILITY_LIMIT_PERCENT = 25

/** Two decimal places. */
export const round2 = (value: number): number => Math.round(value * 100) / 100

export interface PairSummary {
  original_ms: number
  alterada_ms: number
  ganho_percentual: number
  ganho_ms: number
  pares_favoraveis: number
}

/** Median of the gains of each pair, which compares rounds measured side by side. */
export const pairGain = (pairs: readonly Par[], medida: Medida): number =>
  round2(
    median(pairs.map((p) => gainPercent(valueOf(p.original, medida), valueOf(p.alterada, medida)))),
  )

/**
 * Medians per version and how many pairs favour the change. The gain is computed between the two
 * medians shown, so a reader can redo it.
 */
export function summarizePairs(pairs: readonly Par[], medida: Medida): PairSummary {
  const values = pairs.map((pair) => ({
    before: valueOf(pair.original, medida),
    after: valueOf(pair.alterada, medida),
  }))
  const original = round2(median(values.map((item) => item.before)))
  const changed = round2(median(values.map((item) => item.after)))
  return {
    original_ms: original,
    alterada_ms: changed,
    ganho_percentual: round2(gainPercent(original, changed)),
    ganho_ms: round2(original - changed),
    pares_favoraveis: values.filter((item) => item.after < item.before).length,
  }
}

export interface Stability {
  diferenca_percentual: number
  limite_percentual: number
  estavel: boolean
}

/** Two arms of the same version, run in alternating order, must give nearly the same median. */
export function stabilityOf(
  armA: readonly Rodada[],
  armB: readonly Rodada[],
  medida: Medida,
  limit = STABILITY_LIMIT_PERCENT,
): Stability {
  const first = median(armA.map((round) => valueOf(round, medida)))
  const second = median(armB.map((round) => valueOf(round, medida)))
  const difference = round2(Math.abs(gainPercent(first, second)))
  return {
    diferenca_percentual: difference,
    limite_percentual: limit,
    estavel: difference <= limit,
  }
}
