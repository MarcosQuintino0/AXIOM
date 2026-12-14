import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'

export interface Counts {
  input: number
  cached: number
  output: number
}

export interface BudgetAgent extends Counts {
  agent: string
  model: string
  pricing: Counts
}

export interface CampaignPlan {
  id: string
  approved: true
  currency: string
  maxTokens: number
  maxCost: number
  agents: BudgetAgent[]
}

/** Validate a nonnegative counter, including explicit zero. */
export function count(value: unknown, label: string) {
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0,
    'Invalid ' + label + ' count.',
  )
  return value
}

/** Accept compact synthetic identifiers, never free text from a prompt. */
export function identifier(value: unknown, label: string) {
  check(
    typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(value),
    'Invalid ' + label + ' identifier.',
  )
  return value
}

/** Parse exact decimal units so a rounding error cannot admit an over-budget campaign. */
export function units(value: unknown, scale: number) {
  check(
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e9,
    'Invalid monetary amount.',
  )
  const parts = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(value))
  check(parts?.[1], 'Invalid decimal amount.')
  const fraction = parts[2] ?? ''
  const factor = scale + Number(parts[3] ?? 0) - fraction.length
  check(factor >= 0, 'Unsupported monetary precision.')
  return BigInt(parts[1] + fraction) * 10n ** BigInt(factor)
}

/** Convert the integer amount back to the campaign currency for reporting only. */
export function amount(picos: bigint) {
  return Number(picos) / 1e12
}

/** Rates use million-token units and six decimal places. Cached input is already in input. */
export function costUnits(tokens: Counts, pricing: Counts) {
  return (
    BigInt(tokens.input - tokens.cached) * units(pricing.input, 6) +
    BigInt(tokens.cached) * units(pricing.cached, 6) +
    BigInt(tokens.output) * units(pricing.output, 6)
  )
}

function rates(value: unknown) {
  check(isRecord(value), 'Missing per-million prices.')
  const price = (rate: unknown) => Number(units(rate, 6)) / 1e6
  return { input: price(value.input), cached: price(value.cached), output: price(value.output) }
}

function agentPlan(value: unknown): BudgetAgent {
  check(isRecord(value), 'Invalid planned agent.')
  const agent = identifier(value.agent, 'agent')
  const { model } = value
  check(
    typeof model === 'string' &&
      model.trim() === model &&
      /^[A-Za-z0-9][A-Za-z0-9 _./:-]{0,99}$/.test(model),
    'Invalid model.',
  )
  const input = count(value.input, 'input')
  const cached = count(value.cached, 'cached')
  const output = count(value.output, 'output')
  check(cached <= input && input + output > 0, 'Invalid planned usage.')
  return { agent, model, input, cached, output, pricing: rates(value.pricing) }
}

function parsePlan(value: unknown): CampaignPlan {
  check(isRecord(value) && value.approved === true, 'Budget approval is required.')
  const id = identifier(value.id, 'campaign')
  const { currency, maxCost } = value
  check(typeof currency === 'string' && /^[A-Z]{3}$/.test(currency), 'Invalid campaign currency.')
  check(typeof maxCost === 'number', 'Missing cost limit.')
  units(maxCost, 12)
  const maxTokens = count(value.maxTokens, 'token limit')
  check(Array.isArray(value.agents) && value.agents.length > 0, 'Missing planned agents.')
  const agents = value.agents.map(agentPlan)
  check(new Set(agents.map((row) => row.agent)).size === agents.length, 'Duplicate planned agent.')
  return { id, approved: true, currency, maxTokens, maxCost, agents }
}

/** Check every agent and both aggregate limits before starting any paid work. */
export function validateBudget(value: unknown) {
  const plan = parsePlan(value)
  let estimatedTokens = 0
  let expected = 0n
  let ceiling = 0n
  for (const agent of plan.agents) {
    estimatedTokens = count(estimatedTokens + agent.input + agent.output, 'aggregate token')
    expected += costUnits(agent, agent.pricing)
    const cached = agent.pricing.cached > agent.pricing.input ? agent.input : 0
    ceiling += costUnits({ ...agent, cached }, agent.pricing)
  }
  check(estimatedTokens <= plan.maxTokens, 'Planned usage exceeds the token limit.')
  check(ceiling <= units(plan.maxCost, 12), 'Possible charges exceed the approved cost limit.')
  return { plan, estimatedTokens, estimatedCost: amount(expected), worstCaseCost: amount(ceiling) }
}
