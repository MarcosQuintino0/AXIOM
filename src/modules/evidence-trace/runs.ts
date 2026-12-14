import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { safeLabel } from '../../context/safety.js'
import type {
  ExperimentPlan,
  ExperimentResult,
  RiskEvidence,
  RunRecord,
} from '../../contracts/planning.js'
import { checkOutput } from '../../core/persistence/artifacts.js'
import { verified } from '../../core/persistence/evidence.js'
import {
  arrayOf,
  hasErrorCode,
  isRecord,
  requireThat as check,
} from '../../core/shared/assertions.js'
import type { RunContext } from '../../core/types.js'
import { failureAt, sameFailure } from '../lifecycle/evidence.js'
import { collectRiskEvidence } from '../planning.js'
import { type ArtifactPair, declarations, label, step, type TraceStep } from './contract.js'

export interface RunProof {
  record: ArtifactPair
  checks: RiskEvidence[]
  plan: ExperimentPlan
  result: ExperimentResult
}

function loadPlan(dir: string, run: RunRecord) {
  checkOutput(join(dir, run.id), true)
  checkOutput(join(dir, run.id, 'plan.json'))
  const plan = verified(dir, run, 'plan')
  check(
    isRecord(plan) && Array.isArray(plan.steps) && plan.steps.length === run.steps && run.steps > 0,
    'Invalid plan',
  )
  check(
    plan.steps.every((entry) => isRecord(entry) && label(entry.action)),
    'Invalid step',
  )
  const risks = declarations(plan.risks ?? [])
  check(
    risks && isDeepStrictEqual([...new Set(risks)], run.risks ?? []),
    'Inconsistent risk assignment',
  )
  check(isDeepStrictEqual(plan.riskChecks, run.riskChecks), 'Inconsistent assertion links')
  const probeLink = ({ risk, step }: { risk: string; step: number }) => ({ risk, step })
  check(
    isDeepStrictEqual((plan.probes ?? []).map(probeLink), (run.probes ?? []).map(probeLink)),
    'Inconsistent flow links',
  )
  return { plan, risks }
}

function technicalStage(result: ExperimentResult, size: number) {
  if (result.status !== 'error' || !isRecord(result.error)) return false
  const { step, action } = result.error
  return (
    (step === 0 && (action === 'open' || action === 'setup')) ||
    (step === size + 1 && action === 'final-snapshot')
  )
}

function loadResult(dir: string, run: RunRecord, plan: ExperimentPlan) {
  checkOutput(join(dir, run.id, 'result.json'))
  const result = verified(dir, run, 'result')
  check(isRecord(result) && result.status === run.status, 'Invalid status')
  const reached = (entry: unknown) =>
    isRecord(entry) &&
    typeof entry.step === 'number' &&
    Number.isSafeInteger(entry.step) &&
    !!label(entry.action) &&
    plan.steps[entry.step - 1]?.action === entry.action
  check(
    Array.isArray(result.observations ?? []) && result.observations?.every(reached) !== false,
    'Invalid observations',
  )
  check(
    !result.error || reached(result.error) || technicalStage(result, plan.steps.length),
    'Invalid error',
  )
  return result
}

function replayMatches(run: RunRecord, proof: RunProof, prior: Map<string, RunProof>) {
  if (!run.replayOf) return true
  const original = prior.get(run.replayOf)
  if (
    !original ||
    !isDeepStrictEqual(original.plan, proof.plan) ||
    original.result.status !== proof.result.status
  )
    return false
  if (original.result.status !== 'failed') return true
  const error = failureAt(original.plan, original.result)
  return !!error && sameFailure(failureAt(proof.plan, proof.result), error)
}

function proofFor(run: RunRecord, plan: ExperimentPlan, result: ExperimentResult) {
  const { id, status, planHash, resultHash } = run
  check(planHash && resultHash, 'Missing evidence digest')
  const record = {
    run: id,
    status,
    plan: id + '/plan.json',
    planHash,
    result: id + '/result.json',
    resultHash,
  }
  const checks = collectRiskEvidence(plan, result, run)
  return { record, checks, plan, result }
}

function outcomeIssues(run: RunRecord, result: ExperimentResult) {
  if (run.incompleteNetwork || result.unsettledNetwork?.length) return ['incomplete-network']
  if (result.technical || !['passed', 'failed'].includes(result.status))
    return ['technical-outcome']
  if (!result.observations?.length && !result.error) return ['missing-observation']
  if (result.status === 'failed' && !result.error) return ['missing-failure']
  return []
}

function planStep(ctx: RunContext, run: RunRecord, plan: ExperimentPlan, risks: string[]) {
  const missing = risks.some((risk) => !ctx.state.candidates?.some((entry) => entry.id === risk))
  return step('plan', '.qa/' + run.id + '/plan.json', run.started, {
    facts: {
      risks,
      replayOf: label(run.replayOf) || null,
      hash: label(run.planHash),
      hypothesis: label(plan.hypothesis),
      expected: label(plan.expected),
      origin: label(plan.source),
      alternative: label(plan.alternative),
    },
    issues: missing ? ['unknown-risk'] : [],
  })
}

function inspectRun(
  ctx: RunContext,
  run: RunRecord,
  proofs: Map<string, RunProof>,
  steps: TraceStep[],
) {
  const { id, started, finished } = run
  let stage: 'plan' | 'observation' = 'plan'
  let ref = '.qa/' + id + '/plan.json'
  try {
    const { plan, risks } = loadPlan(ctx.dir, run)
    steps.push(planStep(ctx, run, plan, risks))
    stage = 'observation'
    ref = '.qa/' + id + '/result.json'
    const result = loadResult(ctx.dir, run, plan)
    const proof = proofFor(run, plan, result)
    const issues = outcomeIssues(run, result)
    if (!replayMatches(run, proof, proofs)) issues.push('replay-mismatch')
    steps.push(
      step(stage, ref, finished, {
        facts: {
          status: label(result.status),
          hash: proof.record.resultHash,
          failureStep: result.error?.step ?? null,
          checks: proof.checks.map(
            ({ risk, step, outcome }) => label(risk) + '#' + step + ' ' + outcome,
          ),
        },
        issues,
      }),
    )
    if (!issues.length) proofs.set(id, proof)
  } catch (cause) {
    const error = hasErrorCode(cause, 'ENOENT') ? 'missing-artifact' : 'invalid-artifact'
    steps.push(step(stage, ref, stage === 'plan' ? started : finished, { issues: [error] }))
  }
}

/** Verify the exact bytes of each persisted attempt, with no product execution. */
export function runProofs(ctx: RunContext, steps: TraceStep[]) {
  const proofs = new Map<string, RunProof>()
  const ids = new Set<string>()
  for (const run of ctx.state.runs) {
    check(/^E[1-9]\d*$/.test(run.id) && !ids.has(run.id), 'Invalid or duplicate experiment ID')
    ids.add(run.id)
    inspectRun(ctx, run, proofs, steps)
  }
  if (!ids.size)
    steps.push(step('plan', '.qa/state.json#runs', null, { issues: ['missing-experiment'] }))
  return proofs
}

/** Associate each acceptance criterion only with a recorded ticket risk and reached checks. */
export function traceCriteria(ctx: RunContext, proofs: Map<string, RunProof>) {
  const criteria: unknown = ctx.mission.ticket?.acceptanceCriteria ?? []
  check(
    arrayOf(criteria, (entry): entry is string => typeof entry === 'string'),
    'Invalid criteria',
  )
  return criteria.map((entry, index) => {
    const reference = 'critério ' + (index + 1)
    const title = safeLabel(entry, 400).trim()
    const risk = ctx.state.candidates?.find(
      (item) => item.origin === 'ticket' && item.source === reference && item.title === title,
    )
    const checks = [...proofs.values()].flatMap(({ record, checks }) =>
      checks
        .filter((item) => item.risk === risk?.id)
        .map((item) => record.run + '#' + item.step + ' ' + item.outcome),
    )
    const issues = risk ? (checks.length ? [] : ['untested-criterion']) : ['unmapped-criterion']
    return step('criterion', 'mission.json#ticket.acceptanceCriteria/' + index, null, {
      facts: { expected: label(entry), risk: label(risk?.id) || null, checks },
      issues,
    })
  })
}
