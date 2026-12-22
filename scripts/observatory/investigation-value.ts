import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'

type Measurement = number | null
type Status = boolean | null
const horizon = 10
const threshold = 11
const metricCount = 12
const maxCount = 1_000_000_000_000
const costKeys = ['tokens', 'ms', 'usdMicros', 'humanMs'] as const
type Cost = Record<(typeof costKeys)[number], Measurement>
interface Pair {
  control: Cost
  candidate: Cost
}

function fields(value: unknown, keys: readonly string[]) {
  check(
    isRecord(value) &&
      Object.keys(value).length === keys.length &&
      keys.every((key) => Object.hasOwn(value, key)),
    'Invalid investigation record',
  )
  return value
}

function count(value: unknown) {
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maxCount,
    'Expected a bounded nonnegative count',
  )
  return value
}

function measurement(value: unknown) {
  return value === null ? null : count(value)
}

function parseCost(value: unknown): Cost {
  const row = fields(value, costKeys)
  return {
    tokens: measurement(row.tokens),
    ms: measurement(row.ms),
    usdMicros: measurement(row.usdMicros),
    humanMs: measurement(row.humanMs),
  }
}

function pairs(value: unknown) {
  check(Array.isArray(value) && value.length === horizon, 'Expected ten delivery pairs')
  return Array.from(value, (entry: unknown, i): Pair => {
    const row = fields(entry, ['delivery', 'control', 'candidate'])
    check(row.delivery === i + 1, 'Expected consecutive delivery numbers')
    return { control: parseCost(row.control), candidate: parseCost(row.candidate) }
  })
}

function quality(value: unknown) {
  if (value === null) return null
  const row = fields(value, [
    'control',
    'candidate',
    'common',
    'critical',
    'criticalHits',
    'reports',
    'confirmed',
    'reproduced',
  ])
  const control = count(row.control)
  const candidate = count(row.candidate)
  const common = count(row.common)
  const critical = count(row.critical)
  const criticalHits = count(row.criticalHits)
  const reports = count(row.reports)
  const confirmed = count(row.confirmed)
  const reproduced = count(row.reproduced)
  check(
    common <= control && common <= candidate && candidate <= confirmed && candidate <= reproduced,
    'Inconsistent cause counts',
  )
  check(criticalHits <= critical && criticalHits <= confirmed, 'Inconsistent critical counts')
  check(confirmed <= reports && reproduced <= reports, 'Inconsistent report counts')
  return {
    preservation: control === 0 ? null : common === control,
    critical: critical === 0 ? null : criticalHits === critical,
    precision: reports === 0 ? null : confirmed * 100 >= reports * 98,
    reproduction: reports === 0 ? null : reproduced * 100 >= reports * 98,
  }
}

function memorySafety(value: unknown): Status {
  const row = fields(value, ['criticalChecks', 'criticalErrors'])
  if (row.criticalChecks === null && row.criticalErrors === null) return null
  const checks = count(row.criticalChecks)
  const errors = count(row.criticalErrors)
  check(errors <= checks, 'Inconsistent memory counts')
  return checks === 0 ? null : errors === 0
}

function both(discovery: Status | undefined, continuity: Status | undefined) {
  if (discovery === false || continuity === false) return false
  return discovery === true && continuity === true ? true : null
}

function safeguards(row: Record<string, unknown>) {
  const free = quality(row.discovery)
  const repeated = quality(row.continuity)
  return {
    preservation: both(free?.preservation, repeated?.preservation),
    critical: both(free?.critical, repeated?.critical),
    precision: both(free?.precision, repeated?.precision),
    reproduction: both(free?.reproduction, repeated?.reproduction),
    memorySafety: memorySafety(row.memory),
  }
}

function total(values: Cost[]): Cost {
  function sum(key: keyof Cost) {
    let result = 0
    for (const row of values) {
      const amount = row[key]
      if (amount === null) return null
      result += amount
    }
    return result
  }
  return {
    tokens: sum('tokens'),
    ms: sum('ms'),
    usdMicros: sum('usdMicros'),
    humanMs: sum('humanMs'),
  }
}

function cumulative(rows: Pair[], deliveries: number): Pair {
  const slice = rows.slice(0, deliveries)
  return {
    control: total(slice.map((r) => r.control)),
    candidate: total(slice.map((r) => r.candidate)),
  }
}

function saving(pair: Pair, key: keyof Cost, percent: number): Status {
  const base = pair.control[key]
  const next = pair.candidate[key]
  if (base === null || next === null) return null
  if (base === 0 && next === 0) return null
  return percent === 0 ? next < base : next * 100 <= base * (100 - percent)
}

// Payback requires at least one strict gain, with no loss on the other technical costs.
function ahead({ control, candidate }: Pair): Status {
  let improved = false
  for (const key of ['ms', 'tokens', 'usdMicros'] as const) {
    const base = control[key]
    const next = candidate[key]
    if (base === null || next === null) return null
    if (next > base) return false
    if (next < base) improved = true
  }
  return improved
}

function costs(rows: Pair[]) {
  const first = rows[0]!
  const second = rows[1]!
  const fifth = cumulative(rows, 5)
  const last = cumulative(rows, horizon)
  const measured = [last.control, last.candidate].every(
    (c) => c.ms !== null && c.tokens !== null && c.usdMicros !== null,
  )
  const index = rows.findIndex((_, i) => ahead(cumulative(rows, i + 1)) === true)
  const breakEven = index < 0 ? null : index + 1
  const payback = measured ? breakEven !== null && breakEven <= 5 && ahead(last) === true : null
  return {
    measured,
    breakEven,
    first,
    second,
    fifth,
    last,
    efficiency: {
      secondTokens: saving(second, 'tokens', 20),
      secondTime: saving(second, 'ms', 20),
      totalTokens: saving(last, 'tokens', 30),
      totalPrice: saving(last, 'usdMicros', 30),
      humanTime: saving(last, 'humanMs', 20),
      payback,
      netTime: saving(last, 'ms', 0),
    },
  }
}

/**
 * Score a pre-adjudicated paired study. Missing data never reduces the denominator.
 * The caller verifies scope, identity of causes, inclusion of all attempts and comparable budgets.
 * This arithmetic report does not authorize promotion or validate the underlying evidence.
 */
export function investigationValue(input: unknown) {
  const row = fields(input, ['schema', 'discovery', 'continuity', 'memory', 'deliveries'])
  check(row.schema === 'investigation-value/1', 'Invalid investigation schema')
  const gates = safeguards(row)
  const qualityPassed = Object.values(gates).every((v) => v === true)
  const { efficiency, ...summary } = costs(pairs(row.deliveries))
  const metrics = { ...gates, ...efficiency }
  const met = Object.values(metrics).filter((v) => v === true).length
  const targetReached = qualityPassed && summary.measured && met >= threshold
  return { metrics, met, total: metricCount, qualityPassed, targetReached, ...summary }
}
