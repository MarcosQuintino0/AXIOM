import type { Comparacao, Consulta, Medida, Rodada } from '../../../contracts/performance.js'

/** Median of a non-empty list. */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle] ?? Number.NaN
  return sorted.length % 2 ? upper : ((sorted[middle - 1] ?? upper) + upper) / 2
}

/** Positive when `after` is smaller (faster) than `before`. */
export function gainPercent(before: number, after: number): number {
  return before === 0 ? 0 : ((before - after) / before) * 100
}

export interface Pairwise {
  before: number
  after: number
}

export type RoundKey = 'p99_ms' | 'p95_ms' | 'mediana_ms' | 'erros_percentual' | 'respostas'

/** Median of each version across the pairs. */
export function across(comparison: Comparacao, key: RoundKey): Pairwise {
  return {
    before: median(comparison.pares.map((pair) => pair.original[key])),
    after: median(comparison.pares.map((pair) => pair.alterada[key])),
  }
}

/** Value of the chosen percentile in one round. */
export function measureOf(round: Rodada, measure: Medida): number {
  return measure === 'p99' ? round.p99_ms : round.p95_ms
}

/** Primary measure comes from the CLI summary; the other one is the median across pairs. */
export function measurePair(comparison: Comparacao, measure: Medida): Pairwise {
  if (measure !== comparison.medida_principal) return across(comparison, `${measure}_ms`)
  return { before: comparison.resumo.original_ms, after: comparison.resumo.alterada_ms }
}

/** Database calls made by one request. */
export function queryCount(queries: readonly Consulta[]): number {
  return queries.reduce((total, query) => total + query.chamadas_por_requisicao, 0)
}

/** Database calls of the heaviest request, before and after, when they were recorded. */
export function queryCounts(comparison: Comparacao | null): Pairwise | null {
  const queries = comparison?.consultas
  if (!queries) return null
  // The original is the heaviest request diagnosed; the change must answer for its own heaviest.
  const after = Math.max(
    queryCount(queries.alterada),
    ...(comparison.consultas_totais?.alterada ?? []),
  )
  return { before: queryCount(queries.original), after }
}

/** True when the count depends on the request, so one number is only the largest case. */
export function queriesVary(comparison: Comparacao): boolean {
  const totals = comparison.consultas_totais
  return !!totals && [totals.original, totals.alterada].some((list) => new Set(list).size > 1)
}

/** Mean database time of one request, summed over its statements. */
export function databaseMs(queries: readonly Consulta[]): number {
  return queries.reduce(
    (total, query) => total + query.chamadas_por_requisicao * query.tempo_medio_ms,
    0,
  )
}

/** Pair whose gain is the middle one: the honest example to show. */
export function typicalPair(comparison: Comparacao): number {
  const gains = comparison.pares.map((pair) =>
    gainPercent(
      measureOf(pair.original, comparison.medida_principal),
      measureOf(pair.alterada, comparison.medida_principal),
    ),
  )
  const sorted = gains.map((gain, index) => ({ gain, index })).sort((a, b) => a.gain - b.gain)
  return sorted[Math.floor((sorted.length - 1) / 2)]?.index ?? 0
}
