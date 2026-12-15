import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { ExperimentOptions } from '../../contracts/experiment-input.js'
import type { ExperimentPlan, ExperimentResult, RunRecord } from '../../contracts/planning.js'
import { checkOutput } from '../../core/persistence/artifacts.js'
import { verified } from '../../core/persistence/evidence.js'
import { save } from '../../core/persistence/json.js'
import { policy } from '../../core/policy.js'
import { checkRunLimits } from '../../core/run-limits.js'
import { isRecord, requireThat } from '../../core/shared/assertions.js'
import { now } from '../../core/shared/clock.js'
import { digest } from '../../core/shared/hash.js'
import type { RunContext } from '../../core/types.js'
import { databaseReader } from '../database.js'
import { applyProbeResults, validateProbes } from '../flows.js'
import {
  checksBehavior,
  checksProduct,
  collectRiskEvidence,
  remaining,
  validatePlan,
  validateRiskChecks,
} from '../planning.js'
import { planEnvelope } from '../planning/input.js'
import { validateOperationLinks } from '../portfolio.js'
import { expandSamples } from '../samples.js'

const MILLISECONDS_PER_MINUTE = 60_000
const MAX_RUN_MILLISECONDS = 45_000
const HYPOTHESIS_FIELDS = ['hypothesis', 'expected', 'source', 'alternative'] as const

type Runner = (options: ExperimentOptions) => Promise<ExperimentResult>

function resolvePlan(context: RunContext, input: unknown) {
  requireThat(isRecord(input), 'Informe steps')
  const expanded = expandSamples(input)
  if (input.replay) {
    const origin = context.state.runs.find(({ id }) => id === input.replay)
    requireThat(origin?.resultHash, 'Experimento anterior incompleto ou inexistente')
    return { plan: verified(context.dir, origin, 'plan'), origin }
  }
  return { plan: planEnvelope(expanded, 'Informe steps'), origin: undefined }
}

function validateHypothesis(plan: ExperimentPlan) {
  if (!plan.hypothesis) return
  for (const field of HYPOTHESIS_FIELDS) {
    const value = plan[field]
    requireThat(typeof value === 'string' && value.trim(), 'Campo obrigatório: ' + field)
  }
}

function recordHypothesis({ state: { hypotheses } }: RunContext, plan: ExperimentPlan) {
  const { hypothesis, expected, source, alternative } = plan
  if (!hypothesis) return

  hypotheses.push({
    id: 'H' + (hypotheses.length + 1),
    statement: hypothesis,
    source,
    expected,
    alternative,
    at: now(),
  })
}

function prepareExperiment(context: RunContext, input: unknown) {
  const { state } = context
  const left = remaining(context)
  requireThat(!left.awaitingUsage, 'Registre o consumo com usage antes de iniciar o ensaio')
  requireThat(!left.stop, 'Sessão fechada ou orçamento esgotado')
  const { plan, origin } = resolvePlan(context, input)
  requireThat(Array.isArray(plan.steps) && plan.steps.length > 0, 'Informe steps')
  checkRunLimits(plan.steps)
  requireThat(
    plan.steps.length <= left.steps,
    'Limite de ações excedido. O plano exige ' +
      plan.steps.length +
      ' passos e restam ' +
      left.steps +
      '.',
  )
  const risks = validatePlan(context, plan)
  validateOperationLinks(context, plan)
  const probes = validateProbes(state, plan, risks, origin ? checksProduct : checksBehavior)
  const riskChecks = validateRiskChecks(plan, risks, probes)
  validateHypothesis(plan)
  return { plan, origin, risks, probes, riskChecks, left }
}

/** Estimate step and attempt costs without recording a hypothesis or opening the browser. */
export function preflight(context: RunContext, input: unknown) {
  const { plan, left } = prepareExperiment(context, input)
  const steps = plan.steps.length
  const after = { steps: left.steps - steps, runs: left.runs - 1 }
  return { steps, after, canRepeat: after.runs > 0 && after.steps >= steps }
}

function reserveRun(
  context: RunContext,
  prepared: ReturnType<typeof prepareExperiment>,
): RunRecord {
  const { state, dir, flush } = context
  const { plan, origin, risks, probes, riskChecks } = prepared
  if (!origin) recordHypothesis(context, plan)
  const run: RunRecord = {
    id: 'E' + (state.runs.length + 1),
    started: now(),
    steps: plan.steps.length,
    replayOf: origin?.id,
    statement: plan.hypothesis,
    risks,
    status: 'interrupted',
    ...(state.operations?.length ? { hasOperations: Boolean(plan.operations?.length) } : {}),
    ...(riskChecks ? { riskChecks } : {}),
    ...(probes?.length ? { probes } : {}),
  }
  checkOutput(dir, true)
  mkdirSync(dir, { recursive: true })
  // Reserving a new directory prevents reuse of an evidence destination.
  mkdirSync(join(dir, run.id))
  storeEvidence(context, run, 'plan', plan)
  state.runs.push(run)
  flush()
  return run
}

function storeEvidence(
  { dir }: RunContext,
  run: RunRecord,
  kind: 'plan' | 'result',
  value: ExperimentPlan | ExperimentResult,
): void {
  const file = join(dir, run.id, kind + '.json')
  save(file, value)
  run[`${kind}Hash`] = digest(readFileSync(file))
}

async function invokeRunner(
  context: RunContext,
  { run, plan }: { run: RunRecord; plan: ExperimentPlan },
  availableTime: number,
  runner: Runner,
): Promise<ExperimentResult> {
  try {
    requireThat(availableTime > 0, 'Tempo da sessão esgotado')
    return await runner({
      url: context.mission.url,
      steps: plan.steps,
      outDir: join(context.dir, run.id),
      timeoutMs: Math.min(MAX_RUN_MILLISECONDS, availableTime),
      databaseReader: databaseReader(context),
    })
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : String(error) }
  }
}

function directFailure(plan: ExperimentPlan, result: ExperimentResult, run: RunRecord) {
  if (
    result.status === 'failed' &&
    result.error?.action === 'assert' &&
    !run.incompleteNetwork &&
    checksProduct(plan, result.error.step)
  ) {
    return result.error
  }
  return undefined
}

function finishRun(
  context: RunContext,
  plan: ExperimentPlan,
  result: ExperimentResult,
  run: RunRecord,
) {
  storeEvidence(context, run, 'result', result)
  run.status = result.status
  if (result.unsettledNetwork?.length) run.incompleteNetwork = true
  const failure = directFailure(plan, result, run)
  run.checked =
    Boolean(failure) ||
    (result.status === 'passed' &&
      !run.incompleteNetwork &&
      Boolean(
        result.observations?.some(
          ({ action, step }) => action === 'assert' && checksBehavior(plan, step),
        ),
      ))
  if (failure) {
    run.failureKey = digest(
      JSON.stringify([plan.steps.slice(0, failure.step), failure.actual, failure.expected]),
    )
  }
  const riskEvidence = collectRiskEvidence(plan, result, run)
  run.riskEvidence = riskEvidence
  applyProbeResults(run.probes, result, riskEvidence)
  run.finished = now()
  context.flush()
  return riskEvidence
}

/** Reserve the attempt before running and seal the evidence before recording the outcome. */
export async function experiment(context: RunContext, input: unknown, runner: Runner) {
  const prepared = prepareExperiment(context, input)
  const { plan, left } = prepared
  const run = reserveRun(context, prepared)
  const { maxMinutes } = policy(context.mission)
  const availableTime =
    Date.parse(context.state.opened) + maxMinutes * MILLISECONDS_PER_MINUTE - Date.now()
  const result = await invokeRunner(context, { run, plan }, availableTime, runner)
  const riskEvidence = finishRun(context, plan, result, run)
  return {
    id: run.id,
    ...result,
    ...assertionGaps(plan, result),
    ...(run.probes?.length ? { probes: run.probes } : {}),
    ...(run.risks?.length ? { riskEvidence } : {}),
    remainingRuns: left.runs - 1,
  }
}

/** Return one-based indexes of planned assertions never reached by a partial execution. */
export function assertionGaps(
  plan: Pick<ExperimentPlan, 'steps'>,
  result: ExperimentResult,
): { uncheckedAssertions?: number[] } {
  if (result.status === 'passed') return {}
  const reached = new Set(
    (result.observations ?? []).filter(({ action }) => action === 'assert').map(({ step }) => step),
  )
  if (result.status === 'failed' && result.error?.action === 'assert')
    reached.add(result.error.step)
  const skipped = plan.steps.flatMap(({ action }, index) =>
    action === 'assert' && !reached.has(index + 1) ? [index + 1] : [],
  )
  return skipped.length ? { uncheckedAssertions: skipped } : {}
}
