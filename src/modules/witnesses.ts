import { isDeepStrictEqual } from 'node:util'

import { safeLabel } from '../context/safety.js'
import { isRecord, type Observation, type RunRecord } from '../contracts/planning.js'
import type { RunContext } from '../core/types.js'
import { checksProduct, verified } from './investigation.js'

/** Index observed assertion failures and the observations they depend on. */
export function witnesses({ state, dir }: Pick<RunContext, 'state' | 'dir'>) {
  const candidates: {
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
  }[] = []
  const runs: RunRecord[] = state.runs
  for (const run of runs) {
    if (!run.resultHash || run.incompleteNetwork || run.status !== 'failed' || !run.statement)
      continue
    const plan = verified(dir, run, 'plan')
    const result = verified(dir, run, 'result')
    const error = result.error
    const step = error?.step
    if (
      result.status !== 'failed' ||
      result.unsettledNetwork?.length ||
      error?.action !== 'assert' ||
      typeof step !== 'number' ||
      !Number.isInteger(step) ||
      !checksProduct(plan, step)
    )
      continue
    const assertion = plan.steps[step - 1]
    if (
      !assertion ||
      assertion.operator !== error.operator ||
      !Object.hasOwn(error, 'actual') ||
      !Object.hasOwn(error, 'expected')
    )
      continue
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
    if (!sources.every((source): source is Observation => source !== undefined)) continue
    const last = sources.length ? Math.max(...sources.map((s) => s.step)) : step - 1
    const intervening = plan.steps.slice(last, step - 1).filter((x) => x.action !== 'assert').length
    const contrast = { operator: error.operator, actual: error.actual, expected: error.expected }
    const original = candidates.find((c) => c.run === run.replayOf)
    candidates.push({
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
              !!original &&
              original.step === step &&
              isDeepStrictEqual(original.contrast, contrast),
          }
        : {}),
      hypothesis: safeLabel(run.statement, 140),
    })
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
