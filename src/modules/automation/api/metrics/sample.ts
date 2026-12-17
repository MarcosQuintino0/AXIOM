import type { DimensionMinimum, Minimums, Opportunity, Row, Scored } from './types.js'

/** Read a manifest label without inheriting undeclared object properties. */
export function tag(opportunity: Opportunity, key: string) {
  return Object.hasOwn(opportunity.labels, key) ? opportunity.labels[key] : undefined
}

/** Group opportunities by a label in the frozen manifest. */
export function families<T>(items: readonly T[], labelOf: (item: T) => string | undefined) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = labelOf(item)
    if (key === undefined) continue
    const bucket = groups.get(key)
    if (bucket) bucket.push(item)
    else groups.set(key, [item])
  }
  return groups
}

/** Filter a predeclared subset without changing its denominator based on the observations. */
export function critical(row: Row) {
  return tag(row.opportunity, 'risk') === 'critical'
}

const IMMUTABLE_LABELS = ['system', 'systemScope', 'risk', 'origin', 'profile', 'complexity']

function checkRepetitions(rows: Row[], rule: NonNullable<Minimums['repetitions']>, path: string) {
  const units = families(rows, ({ opportunity }) => tag(opportunity, rule.key))
  const identityIncomplete = rows.some(
    ({ opportunity }) => tag(opportunity, rule.key) === undefined,
  )
  const reasons = identityIncomplete ? ['missing-label:' + rule.key] : []
  let complete = 0
  for (const [unit, group] of units) {
    const generations = group.map(({ opportunity }) => tag(opportunity, 'generation'))
    assertUnit(group, unit, path)
    if (
      generations.filter((value) => value !== undefined).length !==
      new Set(generations.filter((value) => value !== undefined)).size
    ) {
      throw new Error(path + ' repeats a unit and generation: ' + unit)
    }
    if (generations.some((value) => value !== undefined && !rule.generations.includes(value))) {
      throw new Error(path + ' has a generation outside the protocol: ' + unit)
    }
    if (rule.generations.every((value) => generations.includes(value))) complete++
    else reasons.push('incomplete-generations:' + unit)
  }
  if (complete < rule.distinct) reasons.push('minimum-complete-' + rule.key + ':' + rule.distinct)
  return reasons
}

function assertUnit(group: Row[], unit: string, path: string) {
  for (const key of IMMUTABLE_LABELS) {
    const distinct = new Set(group.map(({ opportunity }) => tag(opportunity, key)).filter(Boolean))
    if (distinct.size > 1) throw new Error(path + ' changes ' + key + ' within a unit: ' + unit)
  }
}

/** Verify exposure, required strata and repetitions in the frozen sample ledger. */
export function sampleReasons(rows: Row[], minimums: Minimums, path: string) {
  const reasons = rows.length < minimums.total ? ['minimum-exposure:' + minimums.total] : []
  if (minimums.repetitions) reasons.push(...checkRepetitions(rows, minimums.repetitions, path))
  reasons.push(
    ...(minimums.dimensions ?? []).flatMap((dimension) => dimensionReasons(rows, dimension)),
  )
  return reasons
}

function dimensionReasons(rows: Row[], dimension: DimensionMinimum) {
  const groups = families(rows, ({ opportunity }) => tag(opportunity, dimension.key))
  if (dimension.unique && [...groups.values()].some((items) => items.length > 1)) {
    throw new Error('Metric repeats a unique label: ' + dimension.key)
  }
  const populated = [...groups.values()].filter((group) => group.length >= dimension.each)
  const reasons = []
  if (populated.flat().length !== rows.length) reasons.push('underfilled-label:' + dimension.key)
  if (dimension.distinct && populated.length < dimension.distinct) {
    reasons.push('minimum-distinct-' + dimension.key + ':' + dimension.distinct)
  }
  reasons.push(...requiredValueReasons(dimension, groups))
  return reasons
}

function requiredValueReasons(dimension: DimensionMinimum, groups: Map<string, Row[]>) {
  const { values, allowOtherValues, each, key } = dimension
  if (!values) return []
  const reasons = values
    .filter((name) => (groups.get(name)?.length ?? 0) < each)
    .map((name) => 'minimum-' + key + ':' + name + ':' + each)
  if (!allowOtherValues && [...groups.keys()].some((name) => !values.includes(name))) {
    reasons.push('unexpected-label:' + key)
  }
  return reasons
}

/** Summarize the known result bounds and retain the identities of unresolved rows. */
export function tally(items: Scored[]) {
  let numerator = 0
  let denominator = 0
  let unknown = 0
  for (const item of items) {
    numerator += item.numerator
    denominator += item.denominator
    if (item.state !== 'measured') unknown += item.denominator
  }
  if (!Number.isSafeInteger(numerator))
    throw new Error('Metric numerator exceeds exact integer precision')
  return { numerator, denominator, unknown }
}

/** Keep reader-facing rates split by the relevant evaluation strata. */
export function breakdown(items: Scored[], method: 'rate' | 'zero') {
  const dimensions = [
    'system',
    'risk',
    'origin',
    'systemScope',
    'profile',
    'complexity',
    'generation',
  ]
  return Object.fromEntries(
    dimensions.flatMap((key) => {
      const groups = families(items, ({ row }) => tag(row.opportunity, key))
      if (groups.size === 0) return []
      return [
        [
          key,
          [...groups].map(([group, members]) => {
            const totals = tally(members)
            const value = members.some((item) => item.state === 'measured' || item.numerator > 0)
              ? (100 * totals.numerator) / totals.denominator
              : null
            return {
              group,
              ...totals,
              value:
                method === 'rate'
                  ? value
                  : totals.unknown === members.length
                    ? null
                    : totals.numerator,
            }
          }),
        ],
      ]
    }),
  )
}
