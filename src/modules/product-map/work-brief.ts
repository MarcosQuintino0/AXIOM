import type { WorkRow } from './work-row.js'

const columns = [
  'id',
  'revision',
  'layer',
  'module',
  'area',
  'operation',
  'match',
  'terms',
  'via',
  'mode',
  'authority',
  'coverage',
  'execution',
  'executionFrom',
  'rule',
  'next',
] as const

/** Explains only what the column names and values do not say by themselves. */
const legend = {
  terms: 'request terms found; null when associated',
  via: 'id of the direct match that led here',
  associated: 'cites the same rule as via; not independent proof, and via lends no coverage',
  weak: 'clue for review: few terms in common, or only the module and area of via',
  coverage: 'origin of the reviewed automation of this criterion; none = not covered',
  executionFrom: 'origin of the execution state; none = never run',
  rule: 'zero-based position in rules, listed as [item, decision]; null if not approved',
  next: 'query-criterion: run product-map criterion with id and revision; review-*: review first',
}

type Cell = string | number | null

/** Positional form of the detailed rows. Only the knowledge digest is left out. */
export interface BriefTable {
  legend: typeof legend
  columns: typeof columns
  /** Each cited reference appears once. Different digests of one item stay as separate entries. */
  rules: [item: string, decision: string][]
  rows: Cell[][]
}

function relationCells(row: WorkRow) {
  if (row.match === 'associated') return { terms: null, via: row.via }
  return { terms: row.matchedTerms, via: row.match === 'weak' ? (row.via ?? null) : null }
}

function origins(values: readonly string[]) {
  return values.join('+') || 'none'
}

function cellsOf(row: WorkRow, rule: number | null): Cell[] {
  const cells: Record<(typeof columns)[number], Cell> = {
    id: row.id,
    revision: row.revision,
    layer: row.layer,
    module: row.module,
    area: row.area,
    operation: row.operation ?? null,
    match: row.match,
    ...relationCells(row),
    mode: row.mode,
    authority: row.authority,
    coverage: origins(row.coverageFrom),
    execution: row.execution,
    executionFrom: origins(row.executionFrom),
    rule,
    next: row.next,
  }
  return columns.map((column) => cells[column])
}

/** Encode the detailed rows, in the same order, without repeating field names or references. */
export function briefTable(detailed: readonly WorkRow[]): BriefTable {
  const positions = new Map<string, number>()
  const rules: BriefTable['rules'] = []
  const rows = detailed.map((row) => {
    if (!row.knowledge) return cellsOf(row, null)
    const { item, decision, digest } = row.knowledge
    const key = JSON.stringify([item, decision, digest])
    const position = positions.get(key) ?? rules.length
    if (position === rules.length) {
      positions.set(key, position)
      rules.push([item, decision])
    }
    return cellsOf(row, position)
  })
  return { legend, columns, rules, rows }
}
