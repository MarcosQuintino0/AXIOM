import { isDeepStrictEqual } from 'node:util'

import {
  type ExperimentPlan,
  type ExperimentResult,
  type ExperimentStep,
  isRecord as record,
  type Observation,
  type OperationLink,
  type RunRecord,
} from '../../contracts/planning.js'
import { verified } from '../../core/persistence/evidence.js'
import { sampleSteps, validateOperationLinks } from './catalog.js'
import { type ComparisonContext, recordRequest } from './signals.js'
import type { OperationAudit, PortfolioContext } from './types.js'
import { matchAssertion, type MatchedAssertion } from './values.js'

const liveSources = new Set([
  'click',
  'fill',
  'select',
  'check',
  'press',
  'text',
  'cells',
  'inspect',
])
const valueActions = new Set([
  'api',
  'download',
  'select',
  'text',
  'cells',
  'database',
  'controls',
  'geometry',
  'inspect',
  'snapshot',
])

interface EvidenceSession extends ComparisonContext {
  run: string
  byStep: Map<number, OperationAudit | undefined>
  captured: Map<string, Observation>
  interactions: { step: number; target: unknown; session: string }[]
}

function rememberCapture(captured: Map<string, Observation>, observation: Observation | undefined) {
  if (observation?.saveAs && Object.hasOwn(observation, 'value'))
    captured.set(observation.saveAs, observation)
}

function reached(
  step: ExperimentStep,
  observation: Observation | undefined,
): observation is Observation {
  if (observation?.action !== step.action || observation.saveAs !== step.saveAs) return false
  if (
    step.action === 'api' &&
    (!record(observation.value) || !Number.isInteger(observation.value.status))
  )
    return false
  return !valueActions.has(step.action) || Object.hasOwn(observation, 'value')
}

function observeStep(
  session: EvidenceSession,
  index: number,
  step: ExperimentStep,
  observation: Observation | undefined,
) {
  if (!reached(step, observation)) return
  const operation = session.byStep.get(index)
  if (operation) {
    operation.probes++
    operation.probe = { run: session.run, step: index }
  }
  rememberCapture(session.captured, observation)
  if (liveSources.has(step.action) && step.target)
    session.interactions.push({
      step: index,
      target: step.target,
      session: observation.session ?? 'primary',
    })
  if (step.action === 'navigate' || step.action === 'reload') session.interactions.length = 0
}

function creditSources(
  session: EvidenceSession,
  index: number,
  assertion: { step: ExperimentStep; failed: boolean; match: MatchedAssertion },
) {
  const { match, failed } = assertion
  const credited = new Set<OperationAudit>()
  for (const source of match.matched) {
    const checked = session.byStep.get(source)
    if (!checked) continue
    recordRequest(session, checked, { run: session.run, step: source }, assertion)
    if (credited.has(checked)) continue
    credited.add(checked)
    checked.checks++
    checked.check = { run: session.run, step: index, source, outcome: failed ? 'failed' : 'passed' }
  }
}

function checkAssertion(
  session: EvidenceSession,
  index: number,
  step: ExperimentStep,
  {
    observation,
    failed,
  }: { observation: Observation | undefined; failed: Observation | undefined },
) {
  const failure = failed?.step === index ? failed : undefined
  const data = failure ?? (observation?.action === 'assert' ? observation.value : undefined)
  const match = matchAssertion(step, data, session.captured)
  if (!match) return
  if (match.liveTarget) {
    const activeSession = (failure ?? observation)?.session ?? 'primary'
    const interaction = session.interactions.findLast(
      (row) => row.session === activeSession && isDeepStrictEqual(row.target, match.liveTarget),
    )
    if (interaction) match.matched.push(interaction.step)
  }
  creditSources(session, index, { step, failed: Boolean(failure), match })
  rememberCapture(session.captured, observation)
}

function collectEvidence(
  { plan, result, run }: { plan: ExperimentPlan; result: ExperimentResult; run: string },
  links: OperationLink[],
  byName: Map<string, OperationAudit>,
) {
  const batch = sampleSteps(plan.steps, plan.independentSamples).length > 0
  const contexts = new Map<number, string>()
  const byStep = new Map(
    links.flatMap((link) => link.steps.map((step) => [step, byName.get(link.name)])),
  )
  const observations = new Map((result.observations ?? []).map((row) => [row.step, row]))
  const failed =
    result.status === 'failed' && result.error?.action === 'assert' ? result.error : undefined
  const session: EvidenceSession = {
    run,
    steps: plan.steps,
    batch,
    contexts,
    byStep,
    captured: new Map(),
    interactions: [],
  }
  for (const [offset, step] of plan.steps.entries()) {
    const index = offset + 1
    if (failed && index > failed.step) break
    const observation = observations.get(index)
    if (step.action === 'assert') checkAssertion(session, index, step, { observation, failed })
    else observeStep(session, index, step, observation)
  }
}

function eligibleRun(run: RunRecord) {
  return (
    run.hasOperations !== false &&
    run.planHash &&
    run.resultHash &&
    ['passed', 'failed'].includes(run.status) &&
    !run.incompleteNetwork &&
    run.counted !== false &&
    !run.technical
  )
}

function eligibleResult(run: RunRecord, result: ExperimentResult) {
  return (
    result.status === run.status &&
    !result.unsettledNetwork?.length &&
    result.counted !== false &&
    !result.technical
  )
}

/** Include only eligible sealed runs and stop attribution at the first failing assertion. */
export function reviewRuns(ctx: PortfolioContext, byName: Map<string, OperationAudit>) {
  if (!ctx.dir) return
  for (const run of ctx.state.runs ?? []) {
    if (!eligibleRun(run)) continue
    const plan = verified(ctx.dir, run, 'plan')
    if (!plan.operations?.length || plan.counted === false) continue
    const result = verified(ctx.dir, run, 'result')
    if (!eligibleResult(run, result)) continue
    collectEvidence({ plan, result, run: run.id }, validateOperationLinks(ctx, plan), byName)
  }
}
