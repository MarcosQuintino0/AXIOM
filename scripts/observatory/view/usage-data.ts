import type { summarizeCampaign } from '../../measurements/campaign.js'

interface TokenCounters {
  input: number | null
  output: number | null
  cached: number | null
}

interface CampaignAgent extends TokenCounters {
  modelNumber: number
  tokens: number | null
  estimatedCost: number | null
}

interface CampaignUsage extends TokenCounters {
  currency: string
  estimatedCost: number | null
  agents: CampaignAgent[]
}

export interface CampaignMeasurement {
  startedAt: string | null
  durationMs: number | null
  tokens: number | null
  distinct: number | null
  usage?: CampaignUsage
}

type Summary = ReturnType<typeof summarizeCampaign>

function usageCounters(summary: Summary): CampaignUsage {
  const models = new Map<string, number>()
  const agents = summary.agents.map(({ model, input, output, cached, tokens, amount }) => {
    const modelNumber = models.get(model) ?? models.size + 1
    models.set(model, modelNumber)
    return { modelNumber, input, output, cached, tokens, estimatedCost: amount }
  })
  const { currency, input, output, cached, amount } = summary
  return { currency, input, output, cached, estimatedCost: amount, agents }
}

/** Project only the counters used by the dashboard. Model ordinals belong to one campaign. */
export function campaignMeasurement(summary: Summary, includeUsage: boolean): CampaignMeasurement {
  const { startedAt, durationMs, tokens, distinct } = summary
  const totals = { startedAt, durationMs, tokens, distinct }
  return includeUsage ? { ...totals, usage: usageCounters(summary) } : totals
}
