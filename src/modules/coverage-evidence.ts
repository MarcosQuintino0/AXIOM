import type { AssertionOutcome, ExperimentResult, RunRecord } from '../contracts/planning.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import { assertionGaps, checksBehavior, verified } from './investigation.js'

/** Rebuild checked and unchecked assertions from the recorded plan and result. */
export function runEvidence(ctx: Pick<RunContext, 'dir'>, run: RunRecord) {
  const plan = verified(ctx.dir, run, 'plan')
  const result: ExperimentResult = run.resultHash
    ? verified(ctx.dir, run, 'result')
    : { status: 'interrupted' }
  const reached = new Map<number, AssertionOutcome>(
    (result.observations ?? []).filter((o) => o.action === 'assert').map((o) => [o.step, 'passed']),
  )
  if (result.status === 'failed' && result.error?.action === 'assert')
    reached.set(result.error.step, 'failed')
  const checked = new Map(
    [...reached].filter(
      ([step, outcome]) =>
        !run.incompleteNetwork &&
        checksBehavior(plan, step) &&
        (outcome === 'failed'
          ? Boolean(run.failureKey)
          : result.status === 'passed' || Boolean(run.failureKey)),
    ),
  )
  const unchecked: number[] = assertionGaps(plan, result).uncheckedAssertions ?? []
  return {
    run,
    plan,
    result,
    checked,
    reached,
    signature: digest(JSON.stringify(plan.steps)),
    unchecked,
  }
}
