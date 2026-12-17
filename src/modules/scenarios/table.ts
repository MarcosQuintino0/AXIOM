import type { KnowledgeView } from '../../context/knowledge/index.js'
import { arrayOf, isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { decisionGrid } from '../combinations.js'

type Grid = ReturnType<typeof decisionGrid>
type Row = Grid['rows'][number]
type Collection = KnowledgeView & { excluded?: string[] }

function fields(data: unknown, names: string[]) {
  check(
    isRecord(data) && Object.keys(data).every((key) => names.includes(key)),
    'Invalid decision table fields',
  )
  return data
}

function label(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.length <= 250 && value === value.trim()
  )
}

function citation(rule: Record<string, unknown>, view: Collection | undefined) {
  const { source, digest } = rule
  check(label(source), 'Missing rule reference')
  if (!view) {
    check(digest === undefined, 'Cited records need a catalog')
    return { source }
  }
  const record = view.items.find((item) => item.id === source)
  check(record && record.digest === digest && !record.stale, 'Missing or stale rule reference')
  check(record.kind === 'rule' || record.kind === 'document', 'Use a normative reference')
  check(
    !view.conflicts.some((group) => group.ids.includes(source)),
    'Resolve conflicting references',
  )
  return {
    source,
    digest: record.digest,
    origin: record.origin,
    line: record.line,
    text: record.text,
  }
}

function parseRule(input: unknown, grid: Grid, view: Collection | undefined) {
  const rule = fields(input, ['id', 'when', 'expect', 'priority', 'source', 'digest'])
  const { id, when, expect, priority = 1 } = rule
  check(label(id) && label(expect) && isRecord(when), 'Expected a named decision with an outcome')
  check(
    typeof priority === 'number' &&
      Number.isSafeInteger(priority) &&
      priority >= 1 &&
      priority <= 5,
    'Priority must be 1 to 5',
  )
  const conditions = Object.entries(when).map(([name, raw]) => {
    const domain = grid.labels.get(name)
    const values: unknown = Array.isArray(raw) ? raw : [raw]
    check(
      domain &&
        arrayOf(values, label) &&
        values.length &&
        values.length <= domain.length &&
        new Set(values).size === values.length &&
        values.every((value) => domain.includes(value)),
      'Unknown condition',
    )
    return { name, values }
  })
  check(conditions.length, 'A decision needs at least one condition')
  return { id, expect, priority, conditions, reference: citation(rule, view) }
}

type Rule = ReturnType<typeof parseRule>
function classify(row: Row, rules: Rule[]) {
  const matching = rules.filter((rule) =>
    rule.conditions.every(({ name, values }) => values.some((value) => row.values[name] === value)),
  )
  const outcomes = new Set(matching.map((rule) => rule.expect))
  const status = outcomes.size === 1 ? 'specified' : outcomes.size ? 'conflict' : 'unspecified'
  return {
    ...row,
    status,
    expected: status === 'specified' ? matching[0]?.expect : undefined,
    priorities: matching.map(({ id, priority }) => ({ id, priority })),
    rules: matching.map((rule) => rule.id),
  }
}

function bind(input: unknown, view: Collection) {
  const target = fields(input, ['organization', 'product', 'version', 'asOf'])
  check(
    target.organization === view.organization &&
      target.product === view.product &&
      target.version === view.version &&
      target.asOf === view.asOf,
    'Different collection or date',
  )
}

function validateBinding(model: Record<string, unknown>, view: Collection | undefined) {
  const { revision } = model
  if (view) {
    bind(model.binding, view)
    check(
      view.revision === revision && !view.excluded?.length && !view.gaps.length,
      'Review collection revision or gaps',
    )
  } else check(revision === undefined && model.binding === undefined, 'Revision needs a catalog')
}

function sharedMode(model: Record<string, unknown>, limit: number) {
  const { shared = false, vary } = model
  check(typeof shared === 'boolean', 'Invalid shared mode')
  if (shared)
    check(
      limit === 2 && vary === undefined,
      'Shared mode requires two comparisons on distinct factors',
    )
  return shared
}

/** Validate finite domains, evidence binding and outcomes before choosing any examples. */
export function decisionTable(input: unknown, view?: Collection) {
  const model = fields(input, [
    'factors',
    'exclude',
    'rules',
    'limit',
    'ordered',
    'revision',
    'binding',
    'vary',
    'shared',
  ])
  const { factors, exclude = [], rules, limit = 3, ordered = [] } = model
  validateBinding(model, view)
  check(
    typeof limit === 'number' && Number.isSafeInteger(limit) && limit >= 1 && limit <= 15,
    'Expected 1 to 15 contrasts',
  )
  const grid = decisionGrid(factors, exclude)
  check(
    arrayOf(ordered, label) && ordered.every((key) => grid.labels.has(key)),
    'Unknown ordered factor',
  )
  check(Array.isArray(rules) && rules.length >= 1 && rules.length <= 64, 'Expected 1 to 64 rules')
  const { vary } = model
  check(vary === undefined || (label(vary) && grid.labels.has(vary)), 'Unknown contrast factor')
  const parsed = rules.map((item: unknown) => parseRule(item, grid, view))
  check(new Set(parsed.map((rule) => rule.id)).size === parsed.length, 'Duplicate rule')
  const rows = grid.rows.map((row) => classify(row, parsed))
  return {
    rows,
    shared: sharedMode(model, limit),
    vary,
    keys: grid.keys,
    ordered,
    limit,
    rules: parsed,
  }
}
