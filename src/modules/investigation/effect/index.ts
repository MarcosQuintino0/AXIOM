import { type EffectPorts, runEffect } from './observe.js'
import { type InvestigationInput, planInvestigation } from './plan.js'
import { buildReport, buildSlice } from './report.js'

export type { EffectPorts } from './observe.js'
export { parseReading, runEffect } from './observe.js'
export type { InvestigationInput } from './plan.js'
export { planInvestigation } from './plan.js'
export { buildReport, buildSlice, diagnoseLoss } from './report.js'

/**
 * Opt-in entry point: plan, observe through the injected ports and return the QA report with the
 * judge slice. Nothing is persisted and no CLI route or default changes.
 *
 * @throws Error naming the rejected field when the request is invalid; runtime failures of the
 * ports become a `preparation-error` verdict instead.
 */
export async function investigateEffect(input: InvestigationInput, ports: EffectPorts) {
  const plan = planInvestigation(input)
  const outcome = await runEffect(plan, ports)
  const slice = buildSlice(plan, outcome)
  return { plan, outcome, slice, report: buildReport(plan, outcome, slice) }
}
