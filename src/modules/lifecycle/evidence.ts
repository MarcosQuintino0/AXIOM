import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import type { ExperimentStepInput } from '../../contracts/experiment-input.js'
import type { ExperimentResult, RunRecord } from '../../contracts/planning.js'
import { verified } from '../../core/persistence/evidence.js'
import { save } from '../../core/persistence/json.js'
import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import type { RunContext } from '../../core/types.js'
import { loopbackUrl } from '../lifecycle-regression.js'
import type { RecordedFinding } from '../report-types.js'
import { handoff, readReviewContinuity, reviewAssurance } from '../review.js'

export const findingId = /^F[1-9]\d*$/
const experimentId = /^E[1-9]\d*$/

interface AssertionEvidence {
  step: number
  operator: string
  expected?: unknown
  actual?: unknown
}

type FindingReference = Pick<RecordedFinding, 'id' | 'run' | 'steps' | 'replay'>

/** Compute the digest of a persisted lifecycle artifact. */
export function fileHash(file: string): string {
  return digest(readFileSync(file))
}

/** Decode the exact bytes used to check the artifact's recorded digest. */
export function readVerifiedJson(file: string, hash: string | undefined, message: string): unknown {
  const bytes = readFileSync(file)
  check(digest(bytes) === hash, message)
  const value: unknown = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
  return value
}

/** Locate the failed assertion, including the originally observed and expected operands. */
export function failureAt(
  plan: { steps: readonly ExperimentStepInput[] },
  result: ExperimentResult,
): AssertionEvidence | undefined {
  const error = result.error
  if (result.status !== 'failed' || error?.action !== 'assert' || !Number.isSafeInteger(error.step))
    return undefined
  const step = plan.steps[error.step - 1]
  if (
    step?.action !== 'assert' ||
    typeof error.operator !== 'string' ||
    error.operator !== step.operator ||
    !Object.hasOwn(error, 'expected') ||
    !Object.hasOwn(error, 'actual')
  )
    return undefined
  return {
    step: error.step,
    operator: error.operator,
    expected: error.expected,
    actual: error.actual,
  }
}

/** Compare the assertion step and both operands with the original failure. */
export function sameFailure(observed: AssertionEvidence | undefined, original: AssertionEvidence) {
  return (
    observed?.step === original.step &&
    observed.operator === original.operator &&
    isDeepStrictEqual(observed.expected, original.expected) &&
    isDeepStrictEqual(observed.actual, original.actual)
  )
}

/** Confirm that a successful run reached the same assertion and expected operand. */
export function successAt(result: ExperimentResult, assertion: AssertionEvidence): boolean {
  const observed = result.observations?.find(
    (entry) => entry.step === assertion.step && entry.action === 'assert',
  )?.value
  return (
    result.status === 'passed' &&
    isRecord(observed) &&
    observed.operator === assertion.operator &&
    Object.hasOwn(observed, 'expected') &&
    isDeepStrictEqual(observed.expected, assertion.expected)
  )
}

/** Keep both operands tied to the original comparison and any saved observation producer. */
export function comparisonSource(steps: readonly ExperimentStepInput[], index: number) {
  function source(operand: unknown): unknown {
    if (!isRecord(operand) || typeof operand.ref !== 'string') return operand
    const producer = steps.slice(0, index - 1).findLast((step) => step.saveAs === operand.ref)
    check(producer, 'Observação sem origem')
    const { saveAs, ...action } = producer
    const { ref, ...projection } = operand
    return { action, projection }
  }
  const step = steps[index - 1]
  check(step, 'Asserção sem etapa correspondente')
  return { actual: source(step.actual), operator: step.operator, expected: source(step.expected) }
}

function loadRun(dir: string, runs: RunRecord[], id: string) {
  check(experimentId.test(id), 'Execução de evidência inválida')
  const run = runs.find((entry) => entry.id === id)
  check(run?.planHash && run.resultHash, `Evidência incompleta: ${id}`)
  const plan = verified(dir, run, 'plan')
  const result = verified(dir, run, 'result')
  check(
    Array.isArray(plan.steps) && plan.steps.every(isRecord) && result.status === run.status,
    `Evidência incompatível: ${id}`,
  )
  return { run, plan, result }
}

function checkReplay(original: ReturnType<typeof loadRun>, replay: ReturnType<typeof loadRun>) {
  check(
    replay.run.replayOf === original.run.id &&
      replay.result.status === original.result.status &&
      replay.run.planHash === original.run.planHash,
    'O replay registrado não corresponde ao experimento original',
  )
  const failure = failureAt(original.plan, original.result)
  if (failure)
    check(
      sameFailure(failureAt(replay.plan, replay.result), failure),
      'O replay acusou outra falha',
    )
}

function isFindingReference(value: unknown): value is FindingReference {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.run === 'string' &&
    typeof value.steps === 'string' &&
    (value.replay === undefined || typeof value.replay === 'string')
  )
}

function isReportRun(value: unknown): value is RunRecord {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.status === 'string' &&
    typeof value.steps === 'number' &&
    (value.planHash === undefined || typeof value.planHash === 'string') &&
    (value.resultHash === undefined || typeof value.resultHash === 'string') &&
    (value.replayOf === undefined || typeof value.replayOf === 'string')
  )
}

function findingEvidence(dir: string, hash: string, id: string) {
  const report = readVerifiedJson(join(dir, 'report.json'), hash, 'Relato aberto ou alterado')
  check(isRecord(report) && Array.isArray(report.findings), 'Relato inválido')
  const original = report.findings.find(
    (entry: unknown): entry is FindingReference => isFindingReference(entry) && entry.id === id,
  )
  check(original, 'Finding missing from report')
  const { runs } = report
  check(Array.isArray(runs) && runs.every(isReportRun), 'Relato sem execuções')
  return { original, runs }
}

/** Verify a finding's latest review, report revision, and original/replay artifact digests. */
export function confirmed(ctx: RunContext, finding: string) {
  check(findingId.test(finding), 'Indique o ID do achado, como F1')
  const item = handoff(ctx, finding)
  const reviewFile = join(ctx.dir, 'reviews.json')
  const decision =
    existsSync(reviewFile) &&
    readReviewContinuity(ctx.dir).accepted.findLast((entry) => entry.finding === finding)
  check(
    decision && decision.verdict === 'confirmed' && decision.reportHash === ctx.state.reportHash,
    'O achado exige uma revisão confirmada vigente',
  )
  reviewAssurance(ctx, decision)
  const { original, runs } = findingEvidence(ctx.dir, decision.reportHash, finding)
  const openRun = (id: string) => loadRun(ctx.dir, runs, id)
  for (const { id } of item.evidence) openRun(id)
  const main = openRun(original.run)
  if (original.replay) checkReplay(main, openRun(original.replay))
  return { item, decision, original, main, loadRun: openRun, runs }
}

/** Verify the explicitly selected preparation runs and their recorded order. */
export function prerequisites(value: unknown, data: ReturnType<typeof confirmed>) {
  const others = (data.original.steps.match(/\bE[1-9]\d*\b/g) ?? []).filter(
    (id) => ![data.original.run, data.original.replay].includes(id),
  )
  const ids = value ?? []
  check(
    Array.isArray(ids) &&
      new Set(ids).size === ids.length &&
      ids.every((id: unknown): id is string => typeof id === 'string' && experimentId.test(id)),
    'Informe execuções preparatórias distintas em prerequisites',
  )
  check(
    others.every((id) => ids.includes(id)),
    'Inclua em prerequisites as execuções auxiliares do relato',
  )
  const relevant = ids.map(data.loadRun)
  const mainIndex = data.runs.findIndex((run) => run.id === data.main.run.id)
  let previousIndex = -1
  for (const { run, plan, result } of relevant) {
    const index = data.runs.findIndex((entry) => entry.id === run.id)
    check(
      result.status === 'passed' &&
        plan.steps.some(({ action }) => action === 'assert') &&
        index < mainIndex &&
        index > previousIndex,
      'A preparação deve usar execuções anteriores, aprovadas, com asserção e na ordem original',
    )
    previousIndex = index
  }
  return relevant
}

/** Require the target version to retain the original route, query, and fragment. */
export function compatibleTarget(value: unknown, original: URL): URL {
  const target = loopbackUrl(value)
  check(
    (['pathname', 'search', 'hash'] as const).every((part) => target[part] === original[part]),
    'A URL da outra versão deve preservar rota, parâmetros e fragmento da missão',
  )
  return target
}

/** Relocate same-origin absolute step URLs to the authorized version under test. */
export function relocated(
  steps: ExperimentStepInput[],
  baseline: URL,
  target: URL,
): ExperimentStepInput[] {
  return steps.map((step) => {
    const { action, url: value } = step
    if (
      typeof action !== 'string' ||
      !['navigate', 'api', 'network'].includes(action) ||
      typeof value !== 'string' ||
      !/^(?:[a-z][\w+.-]*:|[/\\]{2})/i.test(value)
    )
      return step
    const url = new URL(value, baseline)
    check(
      url.origin === baseline.origin && !url.username && !url.password,
      'Passo aponta para uma origem diferente da missão',
    )
    return { ...step, url: `${target.origin}${url.pathname}${url.search}${url.hash}` }
  })
}

/** Persist the browser result and record the digest used by the lifecycle receipt. */
export function collectResult(dir: string, result: ExperimentResult) {
  const file = join(dir, 'result.json')
  save(file, result)
  return {
    status: result.status,
    resultHash: fileHash(file),
    failedStep: result.error?.step,
    failedAction: result.error?.action,
  }
}
