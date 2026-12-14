import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import {
  amount,
  type BudgetAgent,
  type CampaignPlan,
  costUnits,
  count,
  identifier,
  units,
  validateBudget,
} from './budget.js'

export { validateBudget }
export type { CampaignPlan }

interface Sample {
  agent: string
  input: number
  output: number
  cached: number | null
}

function quality(value: unknown) {
  if (value == null) return null
  check(isRecord(value), 'Invalid quality measurement.')
  const passed = count(value.passed, 'passed')
  const total = count(value.total, 'total')
  const criticalRegressions = count(value.criticalRegressions, 'critical regression')
  check(passed <= total && total > 0, 'Invalid quality sample.')
  return { passed, total, criticalRegressions }
}

function confirmed(value: unknown) {
  if (value == null) return null
  check(Array.isArray(value), 'Expected confirmed issue identifiers.')
  return [...new Set(value.map((item) => identifier(item, 'issue')))]
}

function timestamp(value: unknown) {
  if (value == null) return null
  check(
    typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value),
    'Expected a UTC start timestamp.',
  )
  const normalized = value.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z')
  check(
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === normalized,
    'Invalid start date.',
  )
  return normalized
}

function duration(value: unknown) {
  if (value == null) return null
  check(typeof value === 'number' && Number.isFinite(value) && value >= 0, 'Invalid duration.')
  return value
}

function sample(value: unknown): Sample {
  check(isRecord(value), 'Invalid usage sample.')
  const agent = identifier(value.agent, 'agent')
  const input = count(value.input, 'input')
  const output = count(value.output, 'output')
  const cached = value.cached == null ? null : count(value.cached, 'cached')
  check(cached === null || cached <= input, 'Cache cannot exceed input.')
  return { agent, input, output, cached }
}

function checkCumulative(previous: Sample, current: Sample) {
  check(
    previous.input <= current.input && previous.output <= current.output,
    'Usage samples must be cumulative.',
  )
  if (previous.cached === null || current.cached === null) return
  check(
    previous.cached <= current.cached &&
      previous.input - previous.cached <= current.input - current.cached,
    'Cache samples must be cumulative.',
  )
}

function lastSamples(value: unknown, plan: CampaignPlan) {
  const samples = new Map<string, Sample>()
  const withCache = new Map<string, Sample>()
  if (value == null) return []
  check(Array.isArray(value), 'Expected agent usage.')
  const allowed = new Set(plan.agents.map((item) => item.agent))
  for (const entry of value) {
    const current = sample(entry)
    check(allowed.has(current.agent), 'Unplanned agent: ' + current.agent)
    const previous = samples.get(current.agent)
    if (previous) checkCumulative(previous, current)
    if (current.cached !== null) {
      const previousCache = withCache.get(current.agent)
      if (previousCache && previousCache !== previous) checkCumulative(previousCache, current)
      withCache.set(current.agent, current)
    }
    samples.set(current.agent, current)
  }
  return [...samples.values()]
}

function observedResult(value: unknown, plan: CampaignPlan) {
  check(isRecord(value), 'Expected a campaign result.')
  if (value.id !== undefined) check(plan.id === value.id, 'Campaign identifier mismatch.')
  return {
    id: plan.id,
    startedAt: timestamp(value.startedAt),
    durationMs: duration(value.durationMs),
    startupMs: duration(value.startupMs),
    peakRssBytes: value.peakRssBytes == null ? null : count(value.peakRssBytes, 'peak RSS'),
    storageBytes: value.storageBytes == null ? null : count(value.storageBytes, 'stored bytes'),
    volume: value.volume == null ? null : count(value.volume, 'volume'),
    usage: lastSamples(value.usage, plan),
    quality: quality(value.quality),
    confirmedIssues: confirmed(value.confirmedIssues),
  }
}

function agentCost(plan: BudgetAgent, actual: Sample | undefined) {
  const { agent, model } = plan
  const cached = actual?.cached ?? null
  const charge = actual && cached !== null ? costUnits({ ...actual, cached }, plan.pricing) : null
  const floor = actual
    ? costUnits(
        { ...actual, cached: plan.pricing.input > plan.pricing.cached ? actual.input : 0 },
        plan.pricing,
      )
    : 0n
  return {
    floor,
    agent,
    model,
    input: actual?.input ?? null,
    output: actual?.output ?? null,
    cached,
    tokens: actual ? count(actual.input + actual.output, 'agent token') : null,
    charge,
  }
}

function budgetStatus(plan: CampaignPlan, tokens: number, charges: bigint, complete: boolean) {
  if (tokens > plan.maxTokens || charges > units(plan.maxCost, 12)) return 'exceeded'
  return complete ? 'within' : 'unknown'
}

function totals(plan: CampaignPlan, usage: Sample[]) {
  const byAgent = new Map(usage.map((entry) => [entry.agent, entry]))
  const rows = plan.agents.map((agent) => agentCost(agent, byAgent.get(agent.agent)))
  const unmeasuredAgents = rows.filter((entry) => entry.tokens === null).map((row) => row.agent)
  const unpricedAgents = rows.filter((entry) => entry.charge === null).map((row) => row.agent)
  const knownTokens = count(
    rows.reduce((sum, row) => sum + (row.tokens ?? 0), 0),
    'total token',
  )
  const knownCharges = rows.reduce((sum, row) => sum + (row.charge ?? 0n), 0n)
  const minimumCharges = rows.reduce((sum, row) => sum + (row.charge ?? row.floor), 0n)
  const agents = rows.map(({ charge, floor, ...row }) => ({
    minimumCharge: row.tokens === null ? null : amount(charge ?? floor),
    ...row,
    amount: charge === null ? null : amount(charge),
  }))
  const complete = unpricedAgents.length === 0
  const input = usage.reduce((sum, row) => sum + row.input, 0)
  const cached = usage.reduce((sum, row) => sum + (row.cached ?? 0), 0)
  return {
    agents,
    unmeasuredAgents,
    unpricedAgents,
    knownTokens: usage.length ? knownTokens : null,
    minimumAmount: usage.length ? amount(minimumCharges) : null,
    knownAmount: unpricedAgents.length === rows.length ? null : amount(knownCharges),
    tokens: unmeasuredAgents.length ? null : knownTokens,
    input: unmeasuredAgents.length ? null : input,
    output: unmeasuredAgents.length ? null : knownTokens - input,
    cached: complete ? cached : null,
    cacheFraction: complete && input ? cached / input : null,
    amount: complete ? amount(knownCharges) : null,
    budgetStatus: budgetStatus(plan, knownTokens, minimumCharges, complete),
  }
}

/** Normalize only declared telemetry fields. Keep user text and arbitrary payloads out of history. */
export function campaignRecord(budget: unknown, measurement: unknown) {
  const { plan } = validateBudget(budget)
  return { plan, result: observedResult(measurement, plan) }
}

function ratio(value: number | null, issues: number | null) {
  return issues && value !== null ? value / issues : null
}

/** Combine cumulative usage with independently confirmed, deduplicated issue identifiers. */
export function summarizeCampaign(budget: unknown, measurement: unknown) {
  const { plan, result } = campaignRecord(budget, measurement)
  const { usage, confirmedIssues, ...metrics } = result
  const totalsByAgent = totals(plan, usage)
  const distinct = confirmedIssues?.length ?? null
  return {
    ...metrics,
    currency: plan.currency,
    maxTokens: plan.maxTokens,
    maxCost: plan.maxCost,
    ...totalsByAgent,
    distinct,
    costPerIssue: ratio(totalsByAgent.amount, distinct),
    tokensPerIssue: ratio(totalsByAgent.tokens, distinct),
    durationPerIssueMs: ratio(result.durationMs, distinct),
  }
}
