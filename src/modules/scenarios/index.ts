import { decisionTable } from './table.js'

type Table = ReturnType<typeof decisionTable>
type Row = Table['rows'][number]
interface Contrast {
  factor: string
  left: Row
  right: Row
  boundary: boolean
}

function neighbors(table: Table, index: number, factor: string) {
  const groups = new Map<string, Row[]>()
  const pairs: Contrast[] = []
  const boundary = table.ordered.includes(factor)
  for (const right of table.rows) {
    if (right.status !== 'specified') continue
    const key = right.indices.filter((_, axis) => axis !== index).join(',')
    const others = groups.get(key) ?? []
    for (const left of others) {
      if (boundary && Number(left.indices[index]) + 1 !== right.indices[index]) continue
      pairs.push({ factor, left, right, boundary })
    }
    others.push(right)
    groups.set(key, others)
  }
  return pairs
}

function score(pair: Contrast, rules: Set<string>, covered: Set<string>) {
  const { left, right, boundary } = pair
  const fresh = (row: Row) =>
    row.priorities.reduce(
      (best, { id, priority }) => (rules.has(id) ? best : Math.max(best, priority)),
      0,
    )
  // Pair keys use a stable axis order. Count an unchanged interaction only once.
  const gain = (row: Row, prior?: Row) =>
    row.pairs.filter((key, index) => key !== prior?.pairs[index] && !covered.has(key)).length
  return (
    Math.max(fresh(left), fresh(right)) * 1000 +
    Number(left.expected !== right.expected) * 200 +
    Number(boundary) * 80 +
    gain(left) +
    gain(right, left)
  )
}

function choose(pairs: Contrast[], used: Set<Row>, rules: Set<string>, covered: Set<string>) {
  let best: Contrast | undefined
  let high = -1
  for (const pair of pairs) {
    if (used.has(pair.left) || used.has(pair.right)) continue
    const weight = score(pair, rules, covered)
    if (weight > high) {
      high = weight
      best = pair
    }
  }
  return best
}

function example(row: Row) {
  return { values: row.values, expected: row.expected, rules: row.rules }
}

function bestSpokes(pairs: Contrast[]) {
  const graph = new Map<Row, Map<string, Contrast>>()
  const covered = new Set<string>()
  function add(origin: Row, edge: Contrast) {
    const links = graph.get(origin) ?? new Map<string, Contrast>()
    const prior = links.get(edge.factor)
    if (!prior || score(edge, covered, covered) > score(prior, covered, covered))
      links.set(edge.factor, edge)
    graph.set(origin, links)
  }
  for (const edge of pairs) {
    if (edge.left.expected === edge.right.expected) continue
    add(edge.left, edge)
    add(edge.right, { ...edge, left: edge.right, right: edge.left })
  }
  let result: Contrast[] = []
  let best = -1
  for (const links of graph.values()) {
    const weight = (pair: Contrast) => score(pair, covered, covered)
    const sorted = [...links.values()].sort((a, b) => weight(b) - weight(a))
    const [first, second] = sorted
    if (!first || !second) continue
    const total = weight(first) + weight(second)
    if (total > best) {
      result = [first, second]
      best = total
    }
  }
  return result
}

function markSelected(pair: Contrast, used: Set<Row>, rules: Set<string>, covered: Set<string>) {
  for (const row of [pair.left, pair.right]) {
    used.add(row)
    for (const id of row.rules) rules.add(id)
    for (const key of row.pairs) covered.add(key)
  }
}

function plan(table: Table) {
  const pairs = table.keys.flatMap((key, index) =>
    table.vary && table.vary !== key ? [] : neighbors(table, index, key),
  )
  const used = new Set<Row>()
  const rules = new Set<string>()
  const covered = new Set<string>()
  const shared = table.shared ? bestSpokes(pairs) : undefined
  const contrasts = []
  while (contrasts.length < table.limit) {
    const pair: Contrast | undefined = shared
      ? shared[contrasts.length]
      : choose(pairs, used, rules, covered)
    if (!pair) break
    markSelected(pair, used, rules, covered)
    contrasts.push({
      factor: pair.factor,
      boundary: pair.boundary,
      left: example(pair.left),
      right: example(pair.right),
    })
  }
  return { contrasts, rules, covered, count: used.size }
}

/** Recommend unexecuted comparisons. Neither side is assumed to pass before execution. */
export function scenarioPlan(...args: Parameters<typeof decisionTable>) {
  const table = decisionTable(...args)
  const { rows } = table
  const { contrasts, rules, covered, count } = plan(table)
  const feasible = new Set(rows.flatMap((row) => row.pairs))
  const issues = rows.filter((row) => row.status !== 'specified')
  const unresolved = issues.slice(0, 10).map((row) => ({ ...example(row), status: row.status }))
  return {
    contrasts,
    references: table.rules.map(({ id, reference }) => ({ id, ...reference })),
    coverage: {
      feasibleRows: rows.length,
      plannedRows: count,
      feasiblePairs: feasible.size,
      plannedPairs: covered.size,
      unplannedRules: table.rules.filter((rule) => !rules.has(rule.id)).map((rule) => rule.id),
    },
    diagnostics: { unresolved, omitted: issues.length - unresolved.length },
  }
}
