import { compareText } from '../view.js'
import { type CaseIndex, compareLabels, confirmedMinimum, type Group } from './inventory.js'
import type { ComparisonRow, ComparisonTotal, ConfirmedChange } from './model.js'
import { buildRow } from './rows.js'

type Run = Map<string, CaseIndex>

interface Pair {
  group: Group
  before: Group | undefined
  after: Group | undefined
}

/** Join the groups of two runs by case and label. */
function pairGroups(current: Run, baseline: Run): Pair[] {
  const pairs = new Map<string, Pair>()
  for (const index of current.values())
    for (const group of index.groups.values())
      pairs.set(group.key, { group, before: undefined, after: group })
  for (const index of baseline.values())
    for (const group of index.groups.values()) {
      const found = pairs.get(group.key)
      if (found) found.before = group
      else pairs.set(group.key, { group, before: group, after: undefined })
    }
  return [...pairs.values()]
}

function requirementIds(group: Group | undefined) {
  return [...(group?.requirements.keys() ?? [])]
}

function changeOf({ group, before, after }: Pair, current: Run, baseline: Run): ConfirmedChange {
  const minimum = (run: Run, found: Group | undefined) => {
    const index = run.get(group.case)
    return index && found ? confirmedMinimum(index, found) : 0
  }
  const baselineRequirements = requirementIds(before).sort(compareText)
  return {
    before: minimum(baseline, before),
    after: minimum(current, after),
    baselineRequirements,
    requirementLost: baselineRequirements.length > 0 && !requirementIds(after).length,
  }
}

function addTotal(totals: Map<string, ComparisonTotal>, row: ComparisonRow, pair: Pair) {
  const change = row.baseline
  if (!change) return
  const found = totals.get(pair.group.labelKey)
  const ids = new Set([...(found?.baselineRequirements ?? []), ...change.baselineRequirements])
  totals.set(pair.group.labelKey, {
    ...pair.group.label,
    before: (found?.before ?? 0) + change.before,
    after: (found?.after ?? 0) + change.after,
    baselineRequirements: [...ids].sort(compareText),
    requirementLost: false,
    reduced: false,
  })
}

/** Rows with their change against the baseline, and the totals that decide what was reduced. */
export function compareRuns(current: Run, baseline: Run) {
  const totals = new Map<string, ComparisonTotal>()
  const declared = new Set<string>()
  const rows = pairGroups(current, baseline).map((pair) => {
    const row = buildRow(current.get(pair.group.case), pair.after, pair.group)
    row.baseline = changeOf(pair, current, baseline)
    addTotal(totals, row, pair)
    if (row.requirements.length) declared.add(pair.group.labelKey)
    return row
  })
  const judged = [...totals].map(([key, total]) => ({
    ...total,
    requirementLost: total.baselineRequirements.length > 0 && !declared.has(key),
    reduced: total.after < total.before,
  }))
  return { rows, totals: judged.sort(compareLabels) }
}
