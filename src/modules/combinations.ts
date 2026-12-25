import { isRecord } from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'

type MatrixRow = number[]
type Condition = [factor: number, value: number]

function isLabel(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 60 && value.trim() === value && Boolean(value)
}

interface Matrix {
  keys: string[]
  labels: Map<string, string[]>
  rows: MatrixRow[]
}

interface Candidate {
  row: MatrixRow
  pairs: string[]
  triple: string | undefined
}

interface RemainingCoverage {
  pairs: Set<string>
  triples: Set<string | undefined>
}

function matrixInput(input: unknown) {
  check(
    isRecord(input) &&
      Object.keys(input).every((k) =>
        ['factors', 'exclude', 'tried', 'limit', 'focus'].includes(k),
      ),
    'Matriz inválida',
  )
  const { factors, exclude = [], tried = [], limit = 8, focus } = input
  check(
    isRecord(factors) &&
      typeof limit === 'number' &&
      Number.isInteger(limit) &&
      limit >= 1 &&
      limit <= 30,
    'Informe fatores e limite de 1 a 30',
  )
  return { factors, exclude, tried, limit, focus }
}

function focusAxes(focus: unknown, keys: string[]) {
  let axes: number[] | undefined
  if (focus !== undefined) {
    check(
      Array.isArray(focus) &&
        focus.length === 3 &&
        new Set(focus).size === 3 &&
        focus.every((name) => typeof name === 'string' && keys.includes(name)),
      'Em focus, indique três fatores distintos da matriz',
    )
    axes = focus.map((name: string) => keys.indexOf(name))
  }
  return axes
}

function enumerate(factors: Record<string, unknown>, keys: string[]): Matrix {
  check(
    keys.length >= 2 &&
      keys.length <= 8 &&
      keys.every((k) => /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(k)),
    'Use 2 a 8 fatores nomeados',
  )
  const labels = new Map<string, string[]>()
  let rows: MatrixRow[] = [[]]
  for (const key of keys) {
    const values = factors[key]
    check(
      Array.isArray(values) &&
        values.length >= 2 &&
        values.length <= 12 &&
        new Set(values).size === values.length &&
        values.every(isLabel),
      'Use 2 a 12 rótulos distintos por fator',
    )
    labels.set(key, values)
    check(
      rows.length * values.length <= 4096,
      'Divida a matriz em até 4096 combinações por consulta',
    )
    rows = rows.flatMap((row) => values.map((_, index) => [...row, index]))
  }
  return { keys, labels, rows }
}

function patterns(items: unknown, complete: boolean, { keys, labels }: Matrix): Condition[][] {
  check(Array.isArray(items) && items.length <= 100, 'Informe até 100 condições por lista')
  return items.map((item) => {
    check(
      isRecord(item) &&
        Object.keys(item).length &&
        (!complete || Object.keys(item).length === keys.length),
      'Condição inválida, informe todos os fatores em tried',
    )
    return Object.entries(item).map(([key, value]) => {
      const index = typeof value === 'string' ? labels.get(key)?.indexOf(value) : undefined
      check(
        index !== undefined && index >= 0,
        'Condição inválida, informe todos os fatores em tried',
      )
      return [keys.indexOf(key), index]
    })
  })
}

function matches(row: MatrixRow, pattern: Condition[]) {
  return pattern.every(([axis, value]) => row[axis] === value)
}

function feasibleCandidates(
  matrix: Matrix,
  exclude: unknown,
  axes: number[] | undefined,
): Candidate[] {
  const { rows } = matrix
  const blocked = patterns(exclude, false, matrix)
  const valid = rows.filter((row) => !blocked.some((pattern) => matches(row, pattern)))
  check(valid.length > 0, 'Todas as combinações foram excluídas')
  const pairs = (row: MatrixRow) =>
    row.flatMap((value, axis) =>
      row.slice(0, axis).map((prior, index) => [index, prior, axis, value].join('/')),
    )
  return valid.map((row) => ({
    row,
    pairs: pairs(row),
    triple: axes?.map((i) => row[i]).join('/'),
  }))
}

function markCovered({ pairs, triples }: RemainingCoverage, candidate: Candidate) {
  for (const pair of candidate.pairs) pairs.delete(pair)
  return triples.delete(candidate.triple)
}

function bestCandidate(candidates: Candidate[], { pairs: missing, triples }: RemainingCoverage) {
  let best: Candidate | undefined
  let gain = 0
  for (const candidate of candidates) {
    // With an explicit focus, break ties between new triples by pair gain.
    if (triples.size && !triples.has(candidate.triple)) continue
    const score = candidate.pairs.reduce((total, pair) => total + Number(missing.has(pair)), 0)
    if (!best || score > gain) {
      gain = score
      best = candidate
    }
  }
  check(best, 'Não há combinações disponíveis')

  return { best, gain }
}

function rowValues({ keys, labels }: Matrix, row: MatrixRow) {
  return Object.fromEntries(
    row.map((valueIndex, axis) => {
      const key = keys[axis]
      check(key !== undefined, 'Fator inválido')
      const value = labels.get(key)?.[valueIndex]
      check(value !== undefined, 'Rótulo inválido')
      return [key, value]
    }),
  )
}

/** Reuse the bounded feasible grid and its pair identifiers for decision tables. */
export function decisionGrid(factors: unknown, exclude: unknown) {
  check(isRecord(factors), 'Expected named factors')
  const matrix = enumerate(factors, Object.keys(factors))
  const rows = feasibleCandidates(matrix, exclude, undefined).map(({ row, pairs }) => ({
    indices: row,
    pairs,
    values: rowValues(matrix, row),
  }))
  return { keys: matrix.keys, labels: matrix.labels, rows }
}

function suggest(
  matrix: Matrix,
  candidates: Candidate[],
  remaining: RemainingCoverage,
  options: { limit: number; focused: boolean },
) {
  const { limit, focused } = options
  const { pairs: missing, triples } = remaining
  const suggestions: { values: Record<string, string>; gain: number; newTriple?: boolean }[] = []
  while ((missing.size || triples.size) && suggestions.length < limit) {
    const { best, gain } = bestCandidate(candidates, remaining)
    const newTriple = markCovered(remaining, best)
    const values = rowValues(matrix, best.row)
    suggestions.push({ values, gain, ...(focused && { newTriple }) })
  }
  return suggestions
}

/** Search feasible pairs and optional triples within the caller's constraints. */
export function combinations(input: unknown) {
  const { factors, exclude, tried, limit, focus } = matrixInput(input)
  const keys = Object.keys(factors)
  const axes = focusAxes(focus, keys)
  const matrix = enumerate(factors, keys)
  const candidates = feasibleCandidates(matrix, exclude, axes)
  const triples = new Set(axes ? candidates.map((c) => c.triple) : [])
  const feasibleTriples = triples.size
  const missing = new Set(candidates.flatMap((c) => c.pairs))
  const feasible = missing.size
  const remaining = { pairs: missing, triples }
  for (const prior of patterns(tried, true, matrix)) {
    const found = candidates.find(({ row }) => matches(row, prior))
    check(found, 'Amostra anterior excluída')
    markCovered(remaining, found)
  }
  const previous = feasible - missing.size
  const declaredTriples = feasibleTriples - triples.size
  const suggestions = suggest(matrix, candidates, remaining, { limit, focused: axes !== undefined })
  return {
    combinations: candidates.length,
    feasiblePairs: feasible,
    declaredPairs: previous,
    projectedPairs: feasible - missing.size,
    remainingPairs: missing.size,
    suggestions,
    ...(axes && {
      feasibleTriples,
      declaredTriples,
      projectedTriples: feasibleTriples - triples.size,
      remainingTriples: triples.size,
    }),
  }
}

// Proof change for the draft mode.
