import type { ExperimentPlan, ExperimentResult, Observation } from '../../contracts/planning.js'
import { isRecord } from '../../contracts/record.js'
import { sampleSteps } from './catalog.js'
import { resolvePath } from './values.js'

function missingField(observation: Observation, path: unknown) {
  return (
    Array.isArray(path) && path[0] === 'body' && path.length >= 2 && !resolvePath(observation, path)
  )
}

function refusedRow(plan: ExperimentPlan, observation: Observation, count: number, first: number) {
  const { step: source, value } = observation
  const step = count + source
  if (step < first || !isRecord(value) || (value.status !== 400 && value.status !== 422)) return
  const actual = plan.steps[step - 1]?.actual
  if (isRecord(actual) && missingField(observation, actual.path))
    return { source, step, status: value.status }
  return undefined
}

function interruption(plan: ExperimentPlan, result: ExperimentResult) {
  if (
    !plan.independentSamples ||
    !['error', 'failed'].includes(result.status) ||
    result.error?.action !== 'assert' ||
    result.unsettledNetwork?.length
  )
    return
  const count = sampleSteps(plan.steps, true).length
  const stop = result.error.step
  if (!Number.isInteger(stop) || stop <= count || stop > 2 * count) return
  const first = result.status === 'failed' ? stop + 1 : stop
  return { count, first }
}

function matchesRequest(
  plan: ExperimentPlan,
  { step, saveAs }: Observation,
  count: number,
  seen: Set<number>,
) {
  return (
    Number.isInteger(step) &&
    step >= 1 &&
    step <= count &&
    !seen.has(step) &&
    plan.steps[step - 1]?.saveAs === saveAs
  )
}

/** Report missing response fields as troubleshooting hints, never as findings or retries. */
export function refusedSamples(plan: ExperimentPlan, result: ExperimentResult) {
  const window = interruption(plan, result)
  if (!window) return
  const { count, first } = window
  const seen = new Set<number>()
  const rows = []
  for (const observation of result.observations ?? []) {
    if (observation.action !== 'api') continue
    if (!matchesRequest(plan, observation, count, seen)) return
    seen.add(observation.step)
    const row = refusedRow(plan, observation, count, first)
    if (row) rows.push(row)
  }
  if (rows.length < 2 || seen.size !== count) return
  return {
    rows,
    action:
      'Faltou o campo esperado em várias recusas. Preserve as previsões e confira a forma da chamada com um controle válido. Se a entrada original era permitida, investigue a recusa. Não conclua pelo código de resposta.',
  }
}
