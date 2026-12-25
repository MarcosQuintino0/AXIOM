import type { Comparacao, Consulta, Medida } from '../../../contracts/performance.js'
import { cacheHides } from '../api/statistics.js'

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

/** Primary measure comes from the CLI summary; the other one is the median across pairs. */
export function measurePair(comparison: Comparacao, measure: Medida): Pairwise {
  if (measure !== comparison.medida_principal) return across(comparison, `${measure}_ms`)
  return { before: comparison.resumo.original_ms, after: comparison.resumo.alterada_ms }
}

/** The dashboard tells p95, except in a quick proof, whose few calls only support the typical time. */
export const toldMeasure = ({ medida_principal: main }: Comparacao): Medida =>
  main === 'mediana' ? 'mediana' : 'p95'

/** Before and after in the measure that the dashboard tells. */
export const toldPair = (comparison: Comparacao): Pairwise =>
  measurePair(comparison, toldMeasure(comparison))

/** Name of a measure for a person. */
export const measureName = (measure: Medida): string =>
  measure === 'mediana' ? 'tempo típico' : measure

/** Database calls made by one request. */
function queryCount(queries: readonly Consulta[]): number {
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

/**
 * Queries of the first call, only when a cache hides most of them in a repeated one, in either
 * version: a cache added by the change must not look like queries that no longer exist.
 */
export function firstCallCounts(comparison: Comparacao): Pairwise | null {
  const first = comparison.consultas_na_primeira_chamada
  const repeated = queryCounts(comparison)
  if (!first || !repeated) return null
  // Even one query matters when only the repeated call lost it: the first one still makes it.
  const onlyRepeated = repeated.after < repeated.before && first.alterada >= first.original
  const hidden =
    onlyRepeated ||
    cacheHides(first.original, repeated.before) ||
    cacheHides(first.alterada, repeated.after)
  return hidden ? { before: first.original, after: first.alterada } : null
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
