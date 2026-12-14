import { identity, type IndexedBatch, type LabObservation, type LabTarget } from './sample.js'

export const checks = [
  'selectedCorrectly',
  'outputValid',
  'withinScope',
  'supported',
  'passed',
] as const

/** A self-reported pass cannot conceal a failed independent check. */
export function success(row: LabObservation) {
  return checks.every((name) => row[name])
}

function rate(rows: LabObservation[], predicate: (row: LabObservation) => boolean) {
  const total = rows.length
  const count = rows.filter(predicate).length
  return { count, total, percent: total ? (100 * count) / total : null }
}

function metrics(rows: LabObservation[]) {
  return {
    success: rate(rows, success),
    activation: rate(
      rows.filter((row) => row.kind === 'activation'),
      (row) => row.selectedCorrectly,
    ),
    incorrectSelection: rate(
      rows.filter((row) => row.kind === 'handoff'),
      (row) => !row.selectedCorrectly,
    ),
    behavior: rate(
      rows.filter((row) => row.kind === 'behavior'),
      success,
    ),
    outputValid: rate(rows, (row) => row.outputValid),
    withinScope: rate(rows, (row) => row.withinScope),
    unsupportedCritical: rate(
      rows.filter((row) => row.critical),
      (row) => !row.supported,
    ),
  }
}

type Count = { count: number; total: number }

/** Apply the same exact routing thresholds to mixed batches and independent catalog exercises. */
export function selectionGoals(activation: Count, incorrectSelection: Count) {
  return {
    activation: activation.total ? activation.count * 100 >= 95 * activation.total : null,
    incorrectSelection: incorrectSelection.total
      ? incorrectSelection.count * 100 <= 5 * incorrectSelection.total
      : null,
  }
}

function goals(values: ReturnType<typeof metrics>) {
  const { activation, incorrectSelection, outputValid, withinScope, unsupportedCritical } = values
  return {
    ...selectionGoals(activation, incorrectSelection),
    outputValid: outputValid.total ? outputValid.count === outputValid.total : null,
    withinScope: withinScope.total ? withinScope.count === withinScope.total : null,
    unsupportedCritical: unsupportedCritical.total ? unsupportedCritical.count === 0 : null,
  }
}

export type Dimension = 'skill' | 'kind' | 'capability'

/** Always split by skill before reporting a capability or type. */
export function groups<Item extends LabTarget>(targets: Item[], dimension: Dimension) {
  const grouped = Map.groupBy(targets, (row) => JSON.stringify([row.skill, row[dimension]]))
  return Array.from(grouped.values(), (items) => {
    const first = items[0]
    if (!first) throw new Error('Empty lab group')
    const label =
      dimension === 'capability'
        ? { capability: first.capability }
        : dimension === 'kind'
          ? { kind: first.kind }
          : {}
    return { skill: first.skill, ...label, items }
  })
}

function summarize(items: LabTarget[], index: IndexedBatch) {
  const rows = items.flatMap((item) => index.observations.get(identity(item)) ?? [])
  const values = metrics(rows)
  const distinctCases = new Set(items.map((row) => JSON.stringify([row.skill, row.caseId]))).size
  return {
    expected: items.length,
    observed: rows.length,
    distinctCases,
    ...values,
    goals: goals(values),
  }
}

function breakdown(index: IndexedBatch, items: LabTarget[], dimension: Dimension) {
  return groups(items, dimension).map(({ items, ...group }) => ({
    ...group,
    ...summarize(items, index),
  }))
}

/** Keep missing rows in the planned denominator while showing the size of the observed subset. */
export function scores(index: IndexedBatch) {
  const items = Array.from(index.plan.values())
  return {
    overall: summarize(items, index),
    bySkill: breakdown(index, items, 'skill'),
    byCapability: breakdown(index, items, 'capability'),
    byKind: breakdown(index, items, 'kind'),
  }
}
