import { breakdown, critical, families, sampleReasons, tag, tally } from './sample.js'
import { score } from './score.js'
import type { Method, MetricRule, Minimums, Row, Scored } from './types.js'

type Rate = 'minimum' | 'maximum' | 'zero'

function rateMethod(method: Method): Rate {
  if (method === 'zero') return 'zero'
  return method === 'maximum' || method === 'stability' ? 'maximum' : 'minimum'
}

function issueIds(items: Scored[], select: (item: Scored) => boolean) {
  return items.filter(select).map(({ row }) => row.opportunity.id)
}

function baselineViolation(items: Scored[], method: Rate, target: number, exposureReady: boolean) {
  const { numerator, denominator, unknown } = tally(items)
  if (method === 'zero') return numerator > 0
  if (method === 'minimum') {
    const best = (numerator + unknown) * 100
    return (exposureReady || target === 100) && best < target * denominator
  }
  return exposureReady && numerator * 100 > target * denominator
}

interface RateOptions {
  method: Rate
  target: number
  minimums: Minimums
  path: string
  allAdverseCritical?: boolean
}

function decideRates(items: Scored[], options: RateOptions) {
  const { method, target, minimums, path, allAdverseCritical } = options
  const informational = minimums.total === 0
  const rows = items.map(({ row }) => row)
  const pending = sampleReasons(rows, minimums, path)
  const totals = tally(items)
  const violations = items.flatMap((item) => item.violations)
  if (allAdverseCritical) {
    const criticalLosses = issueIds(
      items,
      (item) =>
        critical(item.row) &&
        (method === 'maximum'
          ? item.numerator > 0
          : item.state === 'measured' && item.numerator === 0),
    )
    if (criticalLosses.length) violations.push(...criticalLosses.map((id) => 'critical-miss:' + id))
  }
  if (!informational && baselineViolation(items, method, target, pending.length === 0)) {
    violations.push('threshold:' + path)
  }
  if (!informational && totals.unknown > 0) pending.push('incomplete-observations:' + path)
  if (!informational && totals.denominator === 0) pending.push('no-exposure:' + path)
  return { totals, violations, pending }
}

function floorResult(items: Scored[], target: number, exposure: number, name: string) {
  const reasons = decideRates(items, {
    method: 'minimum',
    target,
    minimums: { total: exposure },
    path: name,
  })
  const value =
    reasons.totals.unknown < items.length
      ? (100 * reasons.totals.numerator) / reasons.totals.denominator
      : null
  return { name, target, value, ...reasons }
}

function regressionFloors(items: Scored[]) {
  const systems = families(items, ({ row }) => tag(row.opportunity, 'system'))
  const reserved = items.filter(({ row }) => tag(row.opportunity, 'systemScope') === 'reserved')
  const reservedSystems = families(reserved, ({ row }) => tag(row.opportunity, 'system'))
  const historical = items.filter(({ row }) => tag(row.opportunity, 'origin') === 'historical')
  const groups = [
    floorResult(reserved, 90, 3 * 3, 'reserved-systems'),
    floorResult(historical, 85, 20 * 3, 'historical-families'),
    ...[...systems].map(([system, group]) => floorResult(group, 80, 3, 'system:' + system)),
  ]
  const pending = groups.flatMap((group) => group.pending)
  if (systems.size < 8) pending.push('minimum-distinct-systems:8')
  if (reservedSystems.size < 3) pending.push('minimum-reserved-systems:3')
  if (items.filter(({ row }) => critical(row)).length < 90)
    pending.push('minimum-critical-regression-pairs:90')
  for (const [system, members] of systems) {
    const distinct = families(members, ({ row }) => tag(row.opportunity, 'systemScope'))
    if (distinct.size > 1)
      throw new Error('B02 changes the reserve classification of system: ' + system)
  }
  for (const key of ['systemScope', 'system', 'origin', 'risk']) {
    if (items.some(({ row }) => !validRegressionLabel(row, key)))
      pending.push('missing-label:' + key)
  }
  return { groups, pending, violations: groups.flatMap((group) => group.violations) }
}

function validRegressionLabel(row: Row, key: string) {
  const value = tag(row.opportunity, key)
  if (key === 'systemScope') return value === 'open' || value === 'reserved'
  if (key === 'origin') return value === 'historical' || value === 'seeded'
  return value !== undefined
}

function insufficientRisk(id: string, rows: Row[]) {
  return (
    ['A01', 'B02', 'B04', 'B06', 'B07'].includes(id) &&
    rows.some(({ opportunity }) => !['critical', 'normal'].includes(tag(opportunity, 'risk') ?? ''))
  )
}

function buildRate(
  items: Scored[],
  { method: rate, target, path: name }: RateOptions,
  result: ReturnType<typeof decideRates>,
) {
  const { totals, violations, pending } = result
  const anyFinding = items.some((item) => item.state === 'measured' || item.numerator > 0)
  const value =
    anyFinding && totals.denominator > 0
      ? rate === 'zero'
        ? totals.numerator
        : (100 * totals.numerator) / totals.denominator
      : null
  return {
    name,
    target,
    value,
    ...totals,
    violations,
    pending,
    breakdown: breakdown(items, rate === 'zero' ? 'zero' : 'rate'),
    outcomes: {
      missing: issueIds(items, (item) => item.state === 'missing'),
      lost: issueIds(items, ({ row }) => row.observation?.status === 'lost'),
      inconclusive: issueIds(items, (item) => item.state === 'inconclusive'),
      refused: issueIds(items, (item) => item.state === 'refused'),
    },
  }
}

/** Evaluate one bin of a rate or event metric, including critical and regression floors. */
export function evaluateRate(
  id: string,
  rows: Row[],
  rule: MetricRule,
  { minimums, name, method }: { minimums: Minimums; name: string; method: Method },
) {
  const rate = rateMethod(method)
  const target = name === 'main' ? rule.target : rate === 'zero' ? 0 : 100
  const items = rows.map((row) => score(row, method, id + '/' + name))
  const options = {
    method: rate,
    target,
    minimums,
    path: name,
    allAdverseCritical: rule.allAdverseCritical ?? false,
  }
  const result = decideRates(items, options)
  if (insufficientRisk(id, rows)) result.pending.push('invalid-or-missing-risk')
  const floors = id === 'B02' ? regressionFloors(items) : null
  if (floors) {
    result.pending.push(...floors.pending)
    result.violations.push(...floors.violations)
  }
  return {
    ...buildRate(items, options, result),
    target: minimums.total === 0 ? null : target,
    floors: floors?.groups ?? [],
  }
}
