import type { RunContext, RunState } from '../core/types.js'
import type { critic } from '../modules/coverage.js'
import { type experiment, verified } from '../modules/investigation.js'
import { schedule } from '../modules/planning.js'
import { followEffects, strategy } from '../modules/strategy.js'

const maxOperationSuggestions = 4

type ExecutionResult = Awaited<ReturnType<typeof experiment>>
type Schedule = ReturnType<typeof schedule>
type Portfolio = NonNullable<Schedule['portfolio']>

function offerLead(state: RunState, portfolio: Portfolio) {
  if (!state.leads?.length) return undefined
  const checks = new Map(
    portfolio.operations.map((operation) => [operation.name, operation.checks]),
  )
  const offered = state.offeredLeads ?? []
  const unused = state.leads.filter(
    (lead) => checks.has(lead.operation) && !offered.includes(lead.operation),
  )
  const [lead] = unused.sort(
    (first, second) => (checks.get(first.operation) ?? 0) - (checks.get(second.operation) ?? 0),
  )
  if (lead) state.offeredLeads = [...offered, lead.operation]
  return lead
}

function operationGuidance(state: RunState, { left, flows, portfolio }: Schedule, status: string) {
  if (!portfolio) return {}
  const { total, unprobed, probed, verified, next, interaction, challenge } = portfolio
  const suggestion =
    !flows && interaction
      ? { interaction }
      : !flows && challenge && ['passed', 'failed'].includes(status)
        ? { challenge }
        : {}
  const lead = left.stop ? undefined : offerLead(state, portfolio)
  return {
    operations: { total, unprobed, probed, verified, next: next.slice(0, maxOperationSuggestions) },
    ...suggestion,
    ...(lead ? { lead } : {}),
  }
}

function effectGuidance(flows: Schedule['flows'], status: string) {
  if (!flows) return {}
  const { total, observed, unresolved, next, journey } = flows
  return {
    effects: { total, observed, unresolved, next },
    ...(journey && status === 'passed' ? { journey } : {}),
  }
}

function persistenceGuidance(context: RunContext, { left }: Schedule, result: ExecutionResult) {
  if (left.stop || !result.observations?.some((observation) => observation.action === 'api'))
    return {}
  const run = context.state.runs.at(-1)!
  const persistence = followEffects(verified(context.dir, run, 'plan'), result)
  return persistence ? { persistence } : {}
}

function nextReview({ id, throughRun, next }: ReturnType<typeof critic>) {
  return {
    id,
    throughRun,
    next: next
      ? {
          kind: next.kind,
          subject: next.subject,
          action: next.next,
          signals: next.signals,
          assertions: next.assertions,
          discriminator: next.discriminator,
        }
      : null,
  }
}

/** Record an automatic review and assemble the next actions permitted by the current budget. */
export function executionGuidance(
  context: RunContext,
  result: ExecutionResult,
  reviewCoverage: typeof critic,
) {
  const { state } = context
  if (!state.candidates?.length && !state.coverage?.rules?.length) return undefined

  const scheduled = schedule(context)
  const { next, left, flows } = scheduled
  return {
    next: next?.id,
    action: next?.action,
    left,
    strategy: strategy(context, scheduled, result),
    ...persistenceGuidance(context, scheduled, result),
    review: nextReview(reviewCoverage(context, { scheduled, automatic: true })),
    ...operationGuidance(state, scheduled, result.status),
    ...effectGuidance(flows, result.status),
  }
}
