import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import type { ExperimentResult } from '../../contracts/planning.js'
import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import type { RunContext } from '../../core/types.js'
import { cleanText, loopbackUrl } from '../lifecycle-regression.js'
import { hasComparisonProof } from '../product-map/evidence/comparison.js'
import { recheckEffect } from './effect-proof.js'
import type { confirmed } from './evidence.js'
import {
  compatibleTarget,
  failureAt,
  prerequisites,
  readVerifiedJson,
  relocated,
  successAt,
} from './evidence.js'
import type { VersionTarget } from './records.js'
import { readApprovedRetestReceipts, textRequired } from './records.js'

type Confirmed = ReturnType<typeof confirmed>
type SealedRun = Confirmed['main']

const inconsistent = 'O reteste não comprova a correção da falha confirmada. Repita o reteste'

interface ReplayReference {
  id: string
  planHash: string
  runPlanHash: string
  status: string
  resultHash: string
  evidence: string
}

interface ReplayTargets {
  baseline: URL
  fixed: URL
}

/** Confirm that a replayed preparation reached every original assertion with the same expectation. */
export function samePreparation(previous: ExperimentResult, result: ExperimentResult): boolean {
  const assertions = previous.observations?.filter((entry) => entry.action === 'assert') ?? []
  return (
    assertions.length > 0 &&
    assertions.every(
      ({ step, value }) =>
        isRecord(value) &&
        typeof value.operator === 'string' &&
        successAt(result, { step, operator: value.operator, expected: value.expected }),
    )
  )
}

function reachedStep(value: unknown): boolean {
  return isRecord(value) && typeof value.action === 'string' && typeof value.step === 'number'
}

function savedResult(value: unknown): value is ExperimentResult {
  return (
    isRecord(value) &&
    typeof value.status === 'string' &&
    (value.observations === undefined ||
      (Array.isArray(value.observations) && value.observations.every(reachedStep))) &&
    (value.error === undefined || reachedStep(value.error))
  )
}

function replayReference(value: unknown): value is ReplayReference {
  return (
    isRecord(value) &&
    ['id', 'planHash', 'runPlanHash', 'status', 'resultHash', 'evidence'].every(
      (key) => typeof value[key] === 'string',
    )
  )
}

function recheckedTargets(
  ctx: RunContext,
  data: Confirmed,
  record: { baseline: VersionTarget; fixed: VersionTarget },
): ReplayTargets {
  const baseline = loopbackUrl(ctx.mission.url)
  const fixed = compatibleTarget(record.fixed.url, baseline)
  const original = textRequired(data.item.version, 'versão original', 180)
  const version = record.fixed.version
  check(
    original !== 'não verificada' &&
      record.baseline.url === baseline.href &&
      record.baseline.version === cleanText(original) &&
      record.fixed.url === fixed.href &&
      textRequired(version, 'versão corrigida', 180) === version &&
      version !== original,
    inconsistent,
  )
  return { baseline, fixed }
}

function consistentAssertions(plan: SealedRun['plan'], result: ExperimentResult) {
  const assertions = plan.steps.flatMap((step, index) =>
    step.action === 'assert' ? [index + 1] : [],
  )
  const observed = result.observations
    ?.filter((entry) => entry.action === 'assert')
    .map((entry) => entry.step)
  return (
    assertions.length > 0 &&
    isDeepStrictEqual(assertions, observed) &&
    assertions.every((step) => hasComparisonProof({ plan, result }, step, 'passed', undefined))
  )
}

function replayed(
  attemptDir: string,
  reference: unknown,
  source: SealedRun,
  { folder, targets }: { folder: string; targets: ReplayTargets },
): ExperimentResult {
  check(
    replayReference(reference) &&
      reference.id === source.run.id &&
      reference.planHash === source.run.planHash &&
      reference.evidence === `${folder}/result.json`,
    inconsistent,
  )
  const stepsFile = join(attemptDir, folder, 'steps.json')
  const steps = readVerifiedJson(stepsFile, reference.runPlanHash, 'Passos do reteste alterados')
  check(
    isDeepStrictEqual(steps, relocated(source.plan.steps, targets.baseline, targets.fixed)),
    inconsistent,
  )
  const resultFile = join(attemptDir, reference.evidence)
  const result = readVerifiedJson(resultFile, reference.resultHash, 'Evidência do reteste alterada')
  check(
    savedResult(result) &&
      result.status === reference.status &&
      consistentAssertions(source.plan, result),
    inconsistent,
  )
  return result
}

/**
 * Re-evaluate the current approved retest against the confirmed finding before granting credit.
 *
 * Besides the receipt digests, it requires the original targets and versions, the sealed source
 * run and comparison, the original preparations in order, the exact relocated steps and a saved
 * result that reaches the original failing assertion with the same operator and expected operand.
 * Receipts without this proof stay readable but never grant permanent credit.
 */
export function recheckedRetest(
  ctx: RunContext,
  data: Confirmed,
  dir: string,
  bug: unknown,
): ReturnType<typeof readApprovedRetestReceipts> {
  const record = readApprovedRetestReceipts(dir, bug)
  recheckEffect(ctx.mission, data.decision.finding, record)
  const failure = failureAt(data.main.plan, data.main.result)
  check(
    failure && hasComparisonProof(data.main, failure.step, 'failed', data.main.run.failureKey),
    'Evidência de falha original incompatível com o reteste',
  )
  const targets = recheckedTargets(ctx, data, record)
  const preparations = prerequisites(record.prerequisites, data)
  const { run } = data.main
  const source = { id: run.id, planHash: run.planHash, resultHash: run.resultHash }
  check(
    isDeepStrictEqual(record.comparison, {
      source,
      step: failure.step,
      operator: failure.operator,
    }) && record.prepared.length === preparations.length,
    inconsistent,
  )
  preparations.forEach((preparation, index) => {
    const folder = `preparation-${preparation.run.id}`
    const replay = { folder, targets }
    const result = replayed(record.attemptDir, record.prepared[index], preparation, replay)
    check(samePreparation(preparation.result, result), inconsistent)
  })
  const replay = { folder: 'verification', targets }
  const result = replayed(record.attemptDir, record.verification, data.main, replay)
  check(successAt(result, failure), inconsistent)
  return record
}
