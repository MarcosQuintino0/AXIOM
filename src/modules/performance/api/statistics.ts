import type { Medida, Par, Rodada } from '../../../contracts/performance.js'
import { gainPercent, median, round2 } from '../shared/statistics.js'

/** Name of the test in the rounds of a quick proof, which has no k6 script. */
export const QUICK_TEST = 'prova-rapida'

/** Below this number of responses the p99 rests on too few calls. */
export const MIN_RESPONSES_P99 = 1000

/** The first call may run a few metadata queries only once, so a small difference says nothing. */
const CACHE_FACTOR = 2
const CACHE_MIN_QUERIES = 5

/** True when repeating a call makes far fewer queries than its first time: a cache answers them. */
export const cacheHides = (first: number, repeated: number): boolean =>
  first >= repeated * CACHE_FACTOR && first - repeated >= CACHE_MIN_QUERIES

/** Time of a round in the chosen measure. */
const valueOf = (round: Rodada, medida: Medida): number => round[`${medida}_ms`]

/** The typical time in a quick proof; else p99 when every round has enough responses, or p95. */
export function chooseMeasure(rounds: readonly Rodada[]): Medida {
  if (rounds.length && rounds.every((round) => round.teste === QUICK_TEST)) return 'mediana'
  return rounds.every((round) => round.respostas >= MIN_RESPONSES_P99) ? 'p99' : 'p95'
}

/** Above this difference between two arms of the same version no useful gain can be proven. */
export const STABILITY_LIMIT_PERCENT = 25
/** The quick proof keeps judging a busy machine, because the required gain is twice the noise. */
const QUICK_STABILITY_LIMIT_PERCENT = 40

/** Largest noise that still lets a comparison be judged. */
export const stabilityLimit = (medida: Medida): number =>
  medida === 'mediana' ? QUICK_STABILITY_LIMIT_PERCENT : STABILITY_LIMIT_PERCENT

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
  limit = stabilityLimit(medida),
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

/**
 * Noise of a quick proof: the original rounds of the odd pairs against those of the even ones. It
 * spares separate rounds, and every pair must still favour the change.
 */
export function pairStability(pairs: readonly Par[]): Stability | null {
  const arm = (rest: number) =>
    pairs.filter((_, index) => index % 2 === rest).map((pair) => pair.original)
  const [odd, even] = [arm(0), arm(1)]
  return odd.length && even.length ? stabilityOf(odd, even, 'mediana') : null
}
