import { join } from 'node:path'

import { runBenchmark } from './measurements/benchmark.js'
import { validateBudget } from './measurements/campaign.js'
import { campaignHistory, readData, saveCampaign } from './measurements/history.js'

const root = join('artifacts', 'measurements')
const campaigns = join(root, 'campaigns')

function benchmark() {
  const report = runBenchmark(join(root, 'benchmarks'))
  if (!report.valid) process.exitCode = 1
  return report
}

function record(plan: string, result: string) {
  const report = saveCampaign(campaigns, readData(plan), readData(result))
  if (report.budgetStatus !== 'within') process.exitCode = 1
  return report
}

function run(args: string[]) {
  const [action, plan, result] = args
  if (action === 'validate' && args.length === 2 && plan) return validateBudget(readData(plan))
  if (action === 'record' && plan && result && args.length === 3) {
    return record(plan, result)
  }
  if (action === 'history' && args.length === 1) return campaignHistory(campaigns)
  if (action === 'benchmark' && args.length === 1) return benchmark()
  throw new Error(
    'Use measure -- validate <plan.json>, record <plan.json> <result.json>, history or benchmark.',
  )
}

try {
  console.log(JSON.stringify(run(process.argv.slice(2)), null, 2))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
