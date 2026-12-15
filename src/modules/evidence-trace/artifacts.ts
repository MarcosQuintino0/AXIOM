import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import type { ExperimentPlan, ExperimentResult, RunRecord } from '../../contracts/planning.js'
import { checkOutput } from '../../core/persistence/artifacts.js'
import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { declarations, label } from './contract.js'

/** Resolve a numbered artifact only inside a QA-owned directory with no linked files. */
export function checkRunArtifact(dir: string, id: string, kind: 'plan' | 'result') {
  check(/^E[1-9]\d*$/.test(id), 'Invalid experiment ID')
  checkOutput(join(dir, id), true)
  checkOutput(join(dir, id, kind + '.json'))
}

/** Bind the decoded plan to the steps and links recorded by the execution command. */
export function validateRecordedPlan(plan: ExperimentPlan, run: RunRecord) {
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
  return risks
}

function technicalStage(result: ExperimentResult, size: number) {
  if (result.status !== 'error' || !isRecord(result.error)) return false
  const { step, action } = result.error
  return (
    (step === 0 && (action === 'open' || action === 'setup')) ||
    (step === size + 1 && action === 'final-snapshot')
  )
}

/** Check that observations and errors refer to steps of the sealed experiment plan. */
export function validateRecordedResult(
  result: ExperimentResult,
  plan: ExperimentPlan,
  run: RunRecord,
) {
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
}
