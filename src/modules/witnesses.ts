import { isDeepStrictEqual } from 'node:util'

import { safeLabel } from '../context/safety.js'
import {
  type ExperimentPlan,
  type ExperimentResult,
  type ExperimentStep,
  isRecord,
  type Observation,
  type RunRecord,
} from '../contracts/planning.js'
import type { RunContext } from '../core/types.js'
import { checksProduct, verified } from './investigation.js'

interface Witness {
  run: string
  step: number
  risks: string[]
  intervening: number
  pending: number
  sourceSteps: number[]
  contrast: { operator: string | undefined; actual: unknown; expected: unknown }
  replayOf?: string
  identical?: boolean
  hypothesis: string
}

function failedComparison(result: ExperimentResult) {
  const error = result.error
  if (result.status !== 'failed' || result.unsettledNetwork?.length || error?.action !== 'assert')
    return
  return error
}

function failedAssertion(plan: ExperimentPlan, result: ExperimentResult) {
  const error = failedComparison(result)
  if (!error) return
  const { step } = error
  if (typeof step !== 'number' || !Number.isInteger(step) || !checksProduct(plan, step)) return
  const assertion = plan.steps[step - 1]
  if (
    !assertion ||
    assertion.operator !== error.operator ||
    !Object.hasOwn(error, 'actual') ||
    !Object.hasOwn(error, 'expected')
  )
    return

  return { assertion, error, step }
}

function sourceSteps(
  plan: ExperimentPlan,
  result: ExperimentResult,
  step: number,
  assertion: ExperimentStep,
) {
  const refs = [assertion.actual, assertion.expected].flatMap((x) =>
    isRecord(x) && x.ref ? [x.ref] : [],
  )
  const sources = refs.map((ref) =>
    result.observations?.find(
      (o) =>
        o.saveAs === ref &&
        o.step < step &&
        plan.steps[o.step - 1]?.saveAs === ref &&
        plan.steps[o.step - 1]?.action === o.action,
    ),
  )

  if (!sources.every((source): source is Observation => source !== undefined)) return
  return sources
}

function witnessFor(dir: string, run: RunRecord, candidates: Witness[]): Witness | undefined {
  if (!run.resultHash || run.incompleteNetwork || run.status !== 'failed' || !run.statement) return
  const plan = verified(dir, run, 'plan')
  const result = verified(dir, run, 'result')
  const failure = failedAssertion(plan, result)
  if (!failure) return
  const { step, error } = failure
  const sources = sourceSteps(plan, result, step, failure.assertion)
  if (!sources) return
  const last = sources.length ? Math.max(...sources.map((s) => s.step)) : step - 1
  const intervening = plan.steps.slice(last, step - 1).filter((x) => x.action !== 'assert').length
  const contrast = { operator: error.operator, actual: error.actual, expected: error.expected }
  const original = candidates.find((c) => c.run === run.replayOf)
  return {
    run: run.id,
    step,
    risks: run.risks ?? [],
    intervening,
    pending: plan.steps.length - step,
    sourceSteps: sources.map((s) => s.step),
    contrast,
    ...(run.replayOf
      ? {
          replayOf: run.replayOf,
          identical:
            !!original && original.step === step && isDeepStrictEqual(original.contrast, contrast),
        }
      : {}),
    hypothesis: safeLabel(run.statement, 140),
  }
}

/** Index observed assertion failures and the observations they depend on. */
export function witnesses({ state, dir }: Pick<RunContext, 'state' | 'dir'>) {
  const candidates: Witness[] = []
  for (const run of state.runs) {
    const witness = witnessFor(dir, run, candidates)
    if (witness) candidates.push(witness)
  }
  return {
    candidates: candidates
      .sort((a, b) => a.intervening - b.intervening || a.step - b.step)
      .map(({ contrast, ...c }) => ({
        ...c,
        operator: contrast.operator,
        expected: safeLabel(JSON.stringify(contrast.expected), 120),
        actual: safeLabel(JSON.stringify(contrast.actual), 120),
      })),
    instruction:
      'Revise a regra e o controle. Escolha a falha que comprova o sintoma sem depender de fluxos alheios. Confirme por outra via antes de relatar.',
  }
}
