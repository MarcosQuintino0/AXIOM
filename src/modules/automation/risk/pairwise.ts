import { requireThat as check } from '../../../core/shared/assertions.js'
import { type Choice, type Model, violates } from './model.js'
import { verifyCases } from './verify.js'

const NOTICE =
  'Pairs do not replace rules with three or more factors: declare those in critical. Expected results come from the rules; this tool does not invent them.'

export interface SearchLimits {
  perPair: number
  total: number
}

const DEFAULT_LIMITS: SearchLimits = { perPair: 20000, total: 2000000 }

type Pair = readonly [Choice, Choice]

interface Search {
  model: Model
  open: Map<string, Pair>
  steps: number
}

const pairKey = ([a, x]: Choice, [b, y]: Choice) =>
  a < b ? `${a}:${x}|${b}:${y}` : `${b}:${y}|${a}:${x}`

function allPairs(model: Model) {
  const choices = model.parameters.flatMap((item, index) =>
    item.values.map((_, value): Choice => [index, value]),
  )
  const pairs = choices.flatMap((left) =>
    choices.filter((right) => right[0] > left[0]).map((right): Pair => [left, right]),
  )
  return new Map(pairs.map((pair) => [pairKey(...pair), pair]))
}

function cover(open: Map<string, Pair>, row: number[]) {
  row.forEach((value, index) => {
    for (let other = index + 1; other < row.length; other += 1) {
      open.delete(pairKey([index, value], [other, row[other] ?? -1]))
    }
  })
}

/** Try first the values that close more open pairs with what is already chosen. */
function candidates(search: Search, row: number[], index: number) {
  const gain = (value: number) =>
    row.filter((other, at) => other >= 0 && search.open.has(pairKey([index, value], [at, other])))
      .length
  const values = search.model.parameters[index]?.values ?? []
  return values
    .map((_, value) => ({ value, gain: gain(value) }))
    .sort((left, right) => right.gain - left.gain || left.value - right.value)
}

/** Depth-first completion of a partial row: a full row, `none` when proven, or `limit`. */
function complete(search: Search, row: number[]): number[] | 'none' | 'limit' {
  if (search.steps <= 0) return 'limit'
  search.steps -= 1
  if (violates(row, search.model.forbidden)) return 'none'
  const index = row.indexOf(-1)
  if (index < 0) return row
  for (const { value } of candidates(search, row, index)) {
    const next = [...row]
    next[index] = value
    const found = complete(search, next)
    if (found !== 'none') return found
  }
  return 'none'
}

function generate(model: Model, limits: SearchLimits) {
  const open = allPairs(model)
  const rows = model.critical.map((item) => item.row)
  rows.forEach((row) => cover(open, row))
  const infeasible: Pair[] = []
  const unresolved: Pair[] = []
  let budget = limits.total
  // Deleting the current entry is safe while iterating a Map.
  for (const [id, pair] of open) {
    const seed = model.parameters.map(() => -1)
    for (const [index, value] of pair) seed[index] = value
    const allowed = Math.min(limits.perPair, budget)
    const search = { model, open, steps: allowed }
    const found = complete(search, seed)
    budget -= allowed - search.steps
    if (typeof found === 'string') {
      ;(found === 'none' ? infeasible : unresolved).push(pair)
      open.delete(id)
    } else {
      rows.push(found)
      cover(open, found)
    }
  }
  return { rows, infeasible, unresolved }
}

const nameOf = (model: Model, index: number) => model.parameters[index]?.name ?? ''

const valueOf = (model: Model, [index, value]: Choice) =>
  model.parameters[index]?.values[value] ?? null

/** Name the values of a row or a pair; `fromEntries` keeps any parameter name as data. */
const named = (model: Model, choices: readonly Choice[]) =>
  Object.fromEntries(
    choices.map((choice) => [nameOf(model, choice[0]), valueOf(model, choice)] as const),
  )

/** Build a deterministic pairwise set; `maxCases` truncates it and reports what became uncovered. */
export function pairwise(model: Model, limits: SearchLimits = DEFAULT_LIMITS) {
  const { rows, infeasible, unresolved } = generate(model, limits)
  const kept = rows.slice(0, model.maxCases ?? rows.length)
  const pairObject = (pair: Pair) => named(model, pair)
  const cases = kept.map((row, index) => {
    const critical = model.critical[index]
    const values = named(
      model,
      row.map((value, at): Choice => [at, value]),
    )
    return { values, ...(critical && { critical: critical.reason }) }
  })
  const verified = verifyCases(model, kept)
  check(!verified.violations.length, 'Generated a case that violates a constraint')
  const excluded = new Set([...infeasible, ...unresolved].map((pair) => pairKey(...pair)))
  const uncovered = verified.missing.filter((pair) => !excluded.has(pairKey(...pair)))
  return {
    schema: 1,
    kind: 'automation-risk-pairwise',
    notice: NOTICE,
    complete: !uncovered.length && !unresolved.length,
    pairs: {
      total: verified.total,
      covered: verified.total - verified.missing.length,
      infeasible: infeasible.length,
      uncovered: uncovered.length,
      unresolved: unresolved.length,
    },
    cases,
    infeasible: infeasible.map(pairObject),
    uncovered: uncovered.map(pairObject),
    unresolved: unresolved.map(pairObject),
  }
}
