import { isRecord } from '../contracts/planning.js'
import { concise } from '../core/presentation.js'
import { requireThat } from '../core/shared/assertions.js'
import type { RunContext } from '../core/types.js'
import type { coverageMap } from '../modules/coverage.js'
import { experiment, preflight } from '../modules/investigation.js'
import { evidenceSummary } from '../modules/team.js'
import { witnesses } from '../modules/witnesses.js'
import { executionGuidance } from './execution-guidance.js'
import { readBody } from './input.js'

const maxPendingCases = 5
const maxReviewCandidates = 4
const finalReviewThreshold = 1

type ExecutionResult = Awaited<ReturnType<typeof experiment>>
type ExecutionInput = Record<string, unknown>
type ExecutionOutput = (ExecutionResult | ReturnType<typeof concise>) &
  ReturnType<typeof unverifiedEvidence> &
  ReturnType<typeof finalReview> & {
    guidance?: NonNullable<ReturnType<typeof executionGuidance>>
  }

function choiceMatchesRun({ subject, considered }: Record<string, unknown>, risks: unknown) {
  return (
    Array.isArray(risks) &&
    risks.includes(subject) &&
    Array.isArray(considered) &&
    considered.some((alternative: unknown) => alternative !== subject)
  )
}

function prepareDecision(
  context: RunContext,
  input: ExecutionInput,
  updateCoverage: typeof coverageMap,
) {
  if (input?.choice === undefined) return undefined
  const choice = input.choice
  const { state } = context
  const review = state.coverage?.reviews.at(-1)
  requireThat(
    !input.replay &&
      review &&
      review.throughRun === state.runs.at(-1)?.id &&
      isRecord(choice) &&
      choice.review === review.id &&
      choiceMatchesRun(choice, input.risks),
    'Em choice, use a revisão atual, um risco desta execução e uma alternativa considerada',
  )
  const draft = { ...context, state: { ...state } }
  updateCoverage(draft, { decisions: [{ ...choice, action: 'prioritize' }] })
  return draft.state.coverage
}

function unverifiedEvidence(context: RunContext, result: ExecutionResult) {
  if (!result.uncheckedAssertions?.length) return {}
  const { offline, unverifiedStatusHints, pendingCases, refusedSamples } = evidenceSummary(
    context,
    result.id,
  )
  const signals = [
    ...(offline ?? []).filter((item) => !item.pass),
    ...(unverifiedStatusHints ?? []),
  ]
  return {
    ...(signals.length ? { unverifiedSteps: signals.map((signal) => signal.step) } : {}),
    ...(refusedSamples && context.mission.mode !== 'ticket' && !context.state.runs.at(-1)?.replayOf
      ? {
          refusedSamples: {
            ...refusedSamples,
            rows: refusedSamples.rows.slice(0, maxPendingCases),
          },
        }
      : {}),
    ...(pendingCases ? { pendingCases: pendingCases.slice(0, maxPendingCases) } : {}),
  }
}

function finalReview(context: RunContext, remainingRuns: number) {
  if (
    remainingRuns > finalReviewThreshold ||
    !context.state.runs.some((run) => run.status === 'failed')
  )
    return {}
  const { candidates } = witnesses(context)
  if (!candidates.length) return {}
  return {
    review: {
      command: 'digest',
      candidates: candidates
        .slice(0, maxReviewCandidates)
        .map(({ run, step, intervening, identical }) => ({ run, step, intervening, identical })),
    },
  }
}

/** Execute one decoded plan under the caller's session lock, without reopening its input file. */
export async function executeInput(
  context: RunContext,
  input: ExecutionInput,
): Promise<ExecutionOutput> {
  const { runExperiment } = await import('../tools/browser.js')
  const { critic, coverageMap } = await import('../modules/coverage.js')

  const pending = prepareDecision(context, input, coverageMap)
  const result = await experiment(context, input, runExperiment)
  if (pending) {
    pending.decisions.at(-1)!.appliedTo = result.id
    context.state.coverage = pending
  }

  const output = context.mission.output === 'compact' ? concise(result) : result
  const evidence = unverifiedEvidence(context, result)
  const guidance = executionGuidance(context, result, critic)
  return {
    ...output,
    ...evidence,
    ...(guidance ? { guidance } : {}),
    ...finalReview(context, result.remainingRuns),
  }
}

/** Validate a proposed run and its decision without committing either. */
export async function preflightCommand(context: RunContext, file?: string) {
  const input = readBody<ExecutionInput>(file)
  const { coverageMap } = await import('../modules/coverage.js')
  prepareDecision(context, input, coverageMap)
  return preflight(context, input)
}

/** Execute an experiment plan after validating any decision associated with the current review. */
export async function runCommand(context: RunContext, file?: string) {
  return executeInput(context, readBody<ExecutionInput>(file))
}

/** Execute the preserved plan of a recorded experiment. */
export function replayCommand(context: RunContext, id?: string) {
  return executeInput(context, { replay: id })
}
