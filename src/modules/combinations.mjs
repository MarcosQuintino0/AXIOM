import { requireThat as check } from '../core/store.mjs'

// Select from the valid space only. A pair is feasible if at least one full row permits it.
export function combinations(input) {
  check(input && Object.keys(input).every(k => ['factors', 'exclude', 'tried', 'limit','focus'].includes(k)), 'Matriz inválida')
  const { factors, exclude = [], tried = [], limit = 8, focus } = input
  const record = obj => obj && typeof obj === 'object' && !Array.isArray(obj)
  check(record(factors) && Number.isInteger(limit) && limit >= 1 && limit <= 30, 'Informe fatores e limite de 1 a 30')
  const keys = Object.keys(factors)
  if (focus !== undefined) check(Array.isArray(focus) && focus.length===3 && new Set(focus).size===3 &&
    focus.every(name=>keys.includes(name)), 'Em focus, indique três fatores distintos da matriz')
  const axes = focus?.map(name=>keys.indexOf(name))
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
  const candidates = valid.map(row => ({ row, pairs: pairs(row), triple:axes?.map(i=>row[i]).join('/') }))
  const triples = new Set(axes ? candidates.map(c=>c.triple) : [])
  const feasibleTriples = triples.size
  const missing = new Set(candidates.flatMap(c => c.pairs))
  const feasible = missing.size
  for (const prior of patterns(tried, true)) {
    const found = candidates.find(c => prior.every(([i, v]) => c.row[i] === v))
    check(found, 'Amostra anterior excluída')
    triples.delete(found.triple)
    for (const pair of found.pairs) missing.delete(pair)
  }
  const previous = feasible - missing.size
  const declaredTriples = feasibleTriples - triples.size
  const suggestions = []
  while ((missing.size || triples.size) && suggestions.length < limit) {
    let best, gain = 0
    for (const c of candidates) {
      // With an explicit focus, break ties between new triples by pair gain.
      if (triples.size && !triples.has(c.triple)) continue
      const score = c.pairs.reduce((n, p) => n + Number(missing.has(p)), 0)
      if (!best || score > gain) { gain = score; best = c }
    }
    for (const p of best.pairs) missing.delete(p)
    const newTriple = triples.delete(best.triple)
    suggestions.push({ values: Object.fromEntries(keys.map((k, i) => [k, factors[k][best.row[i]]])), gain,
      ...(axes && {newTriple}) })
  }
  return { combinations: valid.length, feasiblePairs: feasible, declaredPairs: previous,
    projectedPairs: feasible - missing.size, remainingPairs: missing.size, suggestions,
    ...(axes && {feasibleTriples,declaredTriples,projectedTriples:feasibleTriples-triples.size,remainingTriples:triples.size}) }
}
