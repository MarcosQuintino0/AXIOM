import { isRecord } from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'

type MatrixRow = number[]
type Condition = [factor: number, value: number]

function isLabel(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 60 && value.trim() === value && Boolean(value)
}

/** Search feasible pairs and optional triples within the caller's constraints. */
export function combinations(input: unknown) {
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
  const keys = Object.keys(factors)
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
    rows = rows.flatMap((r) => values.map((_, i) => [...r, i]))
  }
  function patterns(items: unknown, complete: boolean): Condition[][] {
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
  const blocked = patterns(exclude, false)
  const valid = rows.filter((r) => !blocked.some((p) => p.every(([i, v]) => r[i] === v)))
  check(valid.length > 0, 'Todas as combinações foram excluídas')
  const pairs = (row: MatrixRow) =>
    row.flatMap((v, i) => row.slice(0, i).map((w, j) => [j, w, i, v].join('/')))
  const candidates = valid.map((row) => ({
    row,
    pairs: pairs(row),
    triple: axes?.map((i) => row[i]).join('/'),
  }))
  const triples = new Set(axes ? candidates.map((c) => c.triple) : [])
  const feasibleTriples = triples.size
  const missing = new Set(candidates.flatMap((c) => c.pairs))
  const feasible = missing.size
  for (const prior of patterns(tried, true)) {
    const found = candidates.find((c) => prior.every(([i, v]) => c.row[i] === v))
    check(found, 'Amostra anterior excluída')
    triples.delete(found.triple)
    for (const pair of found.pairs) missing.delete(pair)
  }
  const previous = feasible - missing.size
  const declaredTriples = feasibleTriples - triples.size
  const suggestions: { values: Record<string, string>; gain: number; newTriple?: boolean }[] = []
  while ((missing.size || triples.size) && suggestions.length < limit) {
    let best,
      gain = 0
    for (const candidate of candidates) {
      // With an explicit focus, break ties between new triples by pair gain.
      if (triples.size && !triples.has(candidate.triple)) continue
      const score = candidate.pairs.reduce((n, p) => n + Number(missing.has(p)), 0)
      if (!best || score > gain) {
        gain = score
        best = candidate
      }
    }
    check(best, 'Não há combinações disponíveis')
    for (const pair of best.pairs) missing.delete(pair)
    const newTriple = triples.delete(best.triple)
    const values = Object.fromEntries(
      best.row.map((valueIndex, axis) => {
        const key = keys[axis]
        check(key !== undefined, 'Fator inválido')
        const value = labels.get(key)?.[valueIndex]
        check(value !== undefined, 'Rótulo inválido')
        return [key, value]
      }),
    )
    suggestions.push({ values, gain, ...(axes && { newTriple }) })
  }
  return {
    combinations: valid.length,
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
