import type { Medida, Par, Rodada } from '../../contracts/performance.js'

/** Below this number of responses the p99 rests on too few calls. */
export const MIN_RESPONSES_P99 = 1000

/** Middle value, or the mean of the two middle ones. */
export function median(values: readonly number[]): number {
  if (!values.length) throw new Error('Mediana de lista vazia')
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle] as number
  return sorted.length % 2 ? upper : ((sorted[middle - 1] as number) + upper) / 2
}

/** Positive means the altered version took less time. */
export function gainPercent(before: number, after: number): number {
  if (before <= 0) throw new Error('Tempo original precisa ser maior que zero')
  return ((before - after) / before) * 100
}

/** Time of a round in the chosen measure. */
export const valueOf = (round: Rodada, medida: Medida): number =>
  medida === 'p99' ? round.p99_ms : round.p95_ms

/** p99 only when every round has enough responses, otherwise p95. */
export function chooseMeasure(rounds: readonly Rodada[]): Medida {
  return rounds.every((round) => round.respostas >= MIN_RESPONSES_P99) ? 'p99' : 'p95'
}

/**
 * Widest difference accepted between two arms of the same version. The p99 of a round rests on
 * about 1% of the calls, so it moves more than the p95 on a machine that is otherwise quiet.
 */
export const STABILITY_LIMITS: Readonly<Record<Medida, number>> = { p99: 10, p95: 5 }

/** Two decimal places. */
export const round2 = (value: number): number => Math.round(value * 100) / 100

export interface PairSummary {
  original_ms: number
  alterada_ms: number
  ganho_percentual: number
  ganho_ms: number
  pares_favoraveis: number
}

/** Medians per version, median of the per-pair gains and how many pairs favour the change. */
export function summarizePairs(pairs: readonly Par[], medida: Medida): PairSummary {
  const values = pairs.map((pair) => ({
    before: valueOf(pair.original, medida),
    after: valueOf(pair.alterada, medida),
  }))
  return {
    original_ms: round2(median(values.map((item) => item.before))),
    alterada_ms: round2(median(values.map((item) => item.after))),
    ganho_percentual: round2(median(values.map((i) => gainPercent(i.before, i.after)))),
    ganho_ms: round2(median(values.map((item) => item.before - item.after))),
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
  limit = STABILITY_LIMITS[medida],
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
