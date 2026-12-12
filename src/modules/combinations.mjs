import { requireThat as check } from '../core/store.mjs'

// Select from the valid space only. A pair is feasible if at least one full row permits it.
export function combinations(input) {
  check(input && Object.keys(input).every(k => ['factors', 'exclude', 'tried', 'limit'].includes(k)), 'Matriz inválida')
  const { factors, exclude = [], tried = [], limit = 8 } = input
  const record = obj => obj && typeof obj === 'object' && !Array.isArray(obj)
  check(record(factors) && Number.isInteger(limit) && limit >= 1 && limit <= 30, 'Informe fatores e limite de 1 a 30')
  const keys = Object.keys(factors)
  check(keys.length >= 2 && keys.length <= 8 && keys.every(k => /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(k)), 'Use 2 a 8 fatores nomeados')
  let rows = [[]]
  for (const key of keys) {
    const values = factors[key]
    check(Array.isArray(values) && values.length >= 2 && values.length <= 12 && new Set(values).size === values.length &&
      values.every(v => typeof v === 'string' && v.length <= 60 && v.trim() === v && v), 'Use 2 a 12 rótulos distintos por fator')
    check(rows.length * values.length <= 4096, 'Divida a matriz em até 4096 combinações por consulta')
    rows = rows.flatMap(r => values.map((_, i) => [...r, i]))
  }
  function patterns(items, complete) {
    check(Array.isArray(items) && items.length <= 100, 'Informe até 100 condições por lista')
    return items.map(item => {
      check(record(item) && Object.keys(item).length && Object.keys(item).every(k => keys.includes(k) && factors[k].includes(item[k])) &&
        (!complete || Object.keys(item).length === keys.length), 'Condição inválida, informe todos os fatores em tried')
      return Object.entries(item).map(([k, value]) => [keys.indexOf(k), factors[k].indexOf(value)])
    })
  }
  const blocked = patterns(exclude, false)
  const valid = rows.filter(r => !blocked.some(p => p.every(([i, v]) => r[i] === v)))
  check(valid.length > 0, 'Todas as combinações foram excluídas')
  const pairs = row => row.flatMap((v, i) => row.slice(0, i).map((w, j) => [j, w, i, v].join('/')))
  const candidates = valid.map(row => ({ row, pairs: pairs(row) }))
  const missing = new Set(candidates.flatMap(c => c.pairs))
  const feasible = missing.size
  for (const prior of patterns(tried, true)) {
    const found = candidates.find(c => prior.every(([i, v]) => c.row[i] === v))
    check(found, 'Amostra anterior excluída')
    for (const pair of found.pairs) missing.delete(pair)
  }
  const previous = feasible - missing.size
  const suggestions = []
  while (missing.size && suggestions.length < limit) {
    let best, gain = 0
    for (const c of candidates) {
      const score = c.pairs.reduce((n, p) => n + Number(missing.has(p)), 0)
      if (score > gain) { gain = score; best = c }
    }
    for (const p of best.pairs) missing.delete(p)
    suggestions.push({ values: Object.fromEntries(keys.map((k, i) => [k, factors[k][best.row[i]]])), gain })
  }
  return { combinations: valid.length, feasiblePairs: feasible, declaredPairs: previous,
    projectedPairs: feasible - missing.size, remainingPairs: missing.size, suggestions }
}
