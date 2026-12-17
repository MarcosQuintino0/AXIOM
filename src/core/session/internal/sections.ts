import { isPriority } from '../../../contracts/planning.js'
import { isRecord, requireThat } from '../../shared/assertions.js'
import { usageTotals, validSessionTime } from '../usage.js'

type Row = Record<string, unknown>
function list(value: unknown, valid: (item: Row) => boolean = () => true) {
  return Array.isArray(value) && value.every((item: unknown) => isRecord(item) && valid(item))
}

function counts(row: Row, keys: string[]) {
  return keys.every((key) => Number.isSafeInteger(row[key]) && Number(row[key]) >= 0)
}

function validOmissions(value: unknown) {
  const fields = ['criteria', 'impact']
  if (!isRecord(value) || !counts(value, fields)) return false
  const subset = value.oversized
  if (subset === undefined) return true
  return (
    isRecord(subset) &&
    counts(subset, fields) &&
    fields.every((k) => Number(subset[k]) <= Number(value[k]))
  )
}

function text(row: Row, keys: string[]) {
  return keys.every((key) => typeof row[key] === 'string')
}

function coverage(value: unknown) {
  return (
    isRecord(value) &&
    Number.isSafeInteger(value.schema) &&
    ['rules', 'hypotheses', 'links', 'decisions', 'reviews'].every((field) => list(value[field]))
  )
}

function analysis(value: unknown) {
  return (
    isRecord(value) &&
    list(value.changes) &&
    list(value.risks) &&
    list(value.gaps) &&
    isRecord(value.provenance) &&
    list(value.provenance.repositories)
  )
}

function validComparisons(value: unknown, validRun: (value: unknown) => boolean) {
  return list(value, (row) => text(row, ['id', 'status', 'started']) && list(row.runs, validRun))
}

function strings(value: unknown) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

// Check the shapes consumed across commands. Each owning module still checks its domain rules.
const sections: Record<string, (value: unknown) => boolean> = {
  coverage,
  analysis,
  offeredLeads: strings,
  candidates: (value) =>
    list(
      value,
      (row) => text(row, ['id', 'title']) && isPriority(row.priority) && strings(row.after),
    ),
  leads: (value) =>
    list(value, (row) => text(row, ['operation', 'file', 'try']) && counts(row, ['line'])),
  operations: (value) =>
    list(value, (row) => text(row, ['name', 'area']) && isPriority(row.priority)),
  jobs: (value) =>
    list(
      value,
      (row) =>
        text(row, ['id', 'agent', 'status']) && counts(row, ['steps']) && strings(row.triggered),
    ),
  batches: (value) =>
    list(
      value,
      (row) => text(row, ['id', 'signature']) && list(row.executed) && Array.isArray(row.skipped),
    ),
  omitted: validOmissions,
  exploration: (value) =>
    isRecord(value) &&
    text(value, ['id', 'stop']) &&
    counts(value, ['attempts', 'divergences', 'reproduced']),
  improvement: (value) =>
    isRecord(value) && text(value, ['at', 'status']) && counts(value, ['count']),
  intelligence: (value) =>
    isRecord(value) &&
    Object.values(value).every(
      (item) => isRecord(item) && counts(item, ['nodes', 'edges', 'contradictions', 'gaps']),
    ),
}

/** Preserve missing legacy sections, but reject present malformed sections before resuming a run. */
export function checkSections(state: Row, validRun: (value: unknown) => boolean) {
  if (state.usage !== undefined) usageTotals(state.usage)
  if (state.comparisons !== undefined)
    requireThat(validComparisons(state.comparisons, validRun), 'Invalid session comparisons')
  for (const [key, valid] of Object.entries(sections)) {
    if (state[key] !== undefined) requireThat(valid(state[key]), 'Invalid session ' + key)
  }
  for (const key of ['closed', 'reportHash', 'improvementHash']) {
    if (state[key] !== undefined)
      requireThat(typeof state[key] === 'string', 'Invalid session ' + key)
  }
  requireThat(validSessionTime(state.opened), 'Invalid session opened')
}
