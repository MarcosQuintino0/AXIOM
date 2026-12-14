import { lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { safeRelative, scopedPath } from '../../context/safety.js'
import type { DatabaseReader } from '../../contracts/experiment-input.js'
import type { ExperimentResult } from '../../contracts/planning.js'
import { save } from '../../core/persistence/json.js'
import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import type { RunContext } from '../../core/types.js'
import { runExperiment } from '../../tools/browser.js'
import { databaseReader } from '../database.js'
import { cleanText, loopbackUrl, validateFixture } from '../lifecycle-regression.js'
import type { confirmed } from './evidence.js'
import {
  collectResult,
  compatibleTarget,
  failureAt,
  fileHash,
  prerequisites,
  relocated,
  sameFailure,
  successAt,
} from './evidence.js'
import type { ActiveBug } from './records.js'
import { beginAttempt, textRequired } from './records.js'

type Confirmed = ReturnType<typeof confirmed>
type Failure = NonNullable<ReturnType<typeof failureAt>>

function retestTargets(ctx: RunContext, data: Confirmed, input: Record<string, unknown>) {
  const baseline = loopbackUrl(ctx.mission.url)
  const target = compatibleTarget(input.url, baseline)
  const initialVersion = textRequired(data.item.version, 'versão original', 180)
  const version = textRequired(input.version, 'versão corrigida', 180)
  const setup = textRequired(input.setup, 'preparação da versão corrigida')
  check(
    initialVersion !== 'não verificada' && initialVersion !== version,
    'Indique uma versão corrigida diferente da versão original registrada',
  )
  validateFixture({ version, setup })
  return { baseline, target, initialVersion, version, setup }
}

function retestExecutions(data: Confirmed, requested: unknown, baseline: URL, target: URL) {
  const preparations = prerequisites(requested, data)
  const executions = [...preparations, data.main].map(({ run, plan, result }) => ({
    source: { id: run.id, planHash: run.planHash, resultHash: run.resultHash },
    steps: relocated(plan.steps, baseline, target),
    previous: result,
  }))
  return { preparations, executions }
}

type Execution = ReturnType<typeof retestExecutions>['executions'][number]

async function retestDatabase(
  ctx: RunContext,
  input: unknown,
  executions: Execution[],
): Promise<{ reader?: DatabaseReader | undefined; databasePath?: string }> {
  if (!executions.some((execution) => execution.steps.some((step) => step.action === 'database')))
    return {}
  const path = safeRelative(input)
  const grant = ctx.mission.database
  check(
    grant && path && !path.startsWith('.qa/'),
    'Indique databasePath da versão corrigida dentro da missão',
  )
  const file = await scopedPath(ctx.root, path)
  check(lstatSync(file).isFile(), 'Indique uma base de reteste existente')
  const reader = databaseReader({ root: ctx.root, mission: { database: { ...grant, path } } })
  return { reader, databasePath: path }
}

interface RetestTarget {
  target: URL
  reader: DatabaseReader | undefined
}

async function executeRetest(
  dir: string,
  execution: Execution,
  relative: string,
  { target, reader }: RetestTarget,
) {
  const outDir = join(dir, relative)
  mkdirSync(outDir)
  const stepsFile = join(outDir, 'steps.json')
  save(stepsFile, execution.steps)
  const result = await runExperiment({
    url: target.href,
    steps: execution.steps,
    outDir,
    timeoutMs: 45_000,
    databaseReader: reader,
  })
  return {
    result,
    receipt: {
      ...execution.source,
      runPlanHash: fileHash(stepsFile),
      ...collectResult(outDir, result),
      evidence: `${relative}/result.json`,
    },
  }
}

function samePreparation(previous: ExperimentResult, result: ExperimentResult): boolean {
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

function verificationStatus(execution: Execution, result: ExperimentResult, failure: Failure) {
  if (successAt(result, failure)) return 'fixed'
  if (sameFailure(failureAt(execution, result), failure)) return 'still-failing'
  return 'retest-inconclusive'
}

async function runPreparations(dir: string, executions: Execution[], destination: RetestTarget) {
  const prepared = []
  for (const execution of executions) {
    const { result, receipt } = await executeRetest(
      dir,
      execution,
      `preparation-${execution.source.id}`,
      destination,
    )
    prepared.push(receipt)
    if (!samePreparation(execution.previous, result)) return { prepared, passed: false }
  }
  return { prepared, passed: true }
}

/** Replay sealed preparations and the original failing assertion against the corrected version. */
export async function retest(
  ctx: RunContext,
  { dir, bug }: ActiveBug,
  data: Confirmed,
  input: Record<string, unknown>,
) {
  const failure = failureAt(data.main.plan, data.main.result)
  check(failure, 'O reteste executável exige uma asserção original que falhou')
  const { baseline, target, initialVersion, version, setup } = retestTargets(ctx, data, input)
  const { preparations, executions } = retestExecutions(data, input.prerequisites, baseline, target)
  const main = executions.pop()
  check(main, 'Missing verification step')
  const { reader, databasePath } = await retestDatabase(ctx, input.databasePath, [
    ...executions,
    main,
  ])
  const session = beginAttempt(dir, bug, 'retest', {
    baseline: { version: cleanText(initialVersion), url: baseline.href },
    fixed: { version, url: target.href, setup, databasePath },
    prerequisites: preparations.map(({ run }) => run.id),
    comparison: { source: main.source, step: failure.step, operator: failure.operator },
  })
  const destination = { target, reader }
  const { prepared, passed } = await runPreparations(session.attemptDir, executions, destination)
  if (!passed) {
    bug.status = 'retest-inconclusive'
    return session.finish(bug.status, {
      prepared,
      reason: 'A preparação não comprovou as mesmas precondições',
    })
  }
  const { result, receipt } = await executeRetest(
    session.attemptDir,
    main,
    'verification',
    destination,
  )
  bug.status = verificationStatus(main, result, failure)
  return session.finish(bug.status, {
    prepared,
    verification: receipt,
    reason:
      bug.status === 'retest-inconclusive'
        ? 'A execução não permite comparar a mesma asserção e seu esperado'
        : undefined,
  })
}
