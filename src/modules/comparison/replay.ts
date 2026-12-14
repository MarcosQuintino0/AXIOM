import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import type {
  ArtifactReceipt,
  ComparisonEntry,
  SavedExecution,
} from '../../contracts/comparison.js'
import { save } from '../../core/persistence/json.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { now } from '../../core/shared/clock.js'
import type { RunContext } from '../../core/types.js'
import type { ExperimentOptions } from '../../tools/browser.js'
import { isObjectLike } from '../../tools/browser-values.js'
import type { ComparisonExecution, ComparisonRunResult } from '../compare-records.js'
import { cleanText } from '../lifecycle-regression.js'
import { remaining } from '../planning.js'
import { readSealedRecord, sealArtifact } from './artifacts.js'
import type { ReplayReaders, ReplayTask } from './plan.js'

type ExecutionStatus = 'passed' | 'failed' | 'error'

/** A runner can execute locally or provide recorded evidence for the same input. */
export type ComparisonRunner = (options: ExperimentOptions) => unknown

function getMessage(error: unknown) {
  const message = isObjectLike(error) ? (error.message ?? error) : error
  return cleanText(String(message)).slice(0, 400)
}

function isExecutionStatus(status: unknown): status is ExecutionStatus {
  return status === 'passed' || status === 'failed' || status === 'error'
}

type RunnerResult = ComparisonRunResult & { status: ExecutionStatus; artifacts?: unknown }
interface ExecutionContext {
  ctx: RunContext
  runner: ComparisonRunner
  entry: ComparisonEntry
  directory: string
  readers: ReplayReaders
}

function includeDownloads(
  observations: ComparisonRunResult['observations'],
  include: (id: string, reportedPath: unknown, file: string) => void,
) {
  for (const observation of observations ?? []) {
    if (
      observation.action === 'download' &&
      Number.isSafeInteger(observation.step) &&
      observation.step > 0
    ) {
      const file = `download-${observation.step}`
      include(
        file,
        isObjectLike(observation.value) ? observation.value.artifact : undefined,
        `${file}.csv`,
      )
    }
  }
}

function outputArtifacts(
  directory: string,
  relative: string,
  result: ComparisonRunResult & { artifacts?: unknown },
) {
  const found: Record<string, ArtifactReceipt> = {}
  function include(id: string, reportedPath: unknown, file: string) {
    if (reportedPath === undefined) return
    const path = `${relative}/${file}`
    check(
      typeof reportedPath === 'string' && resolve(reportedPath) === resolve(directory, path),
      'Artefato fora do diretório da execução',
    )
    found[id] = sealArtifact(directory, path)
  }
  const files = isObjectLike(result.artifacts) ? result.artifacts : {}
  const traces = isObjectLike(files.traces) ? files.traces : undefined
  include('screenshot', files.screenshot, 'screenshot.png')
  include('log', files.log, 'log.json')
  include('trace-primary', traces?.primary, 'trace.zip')
  include('trace-secondary', traces?.secondary, 'trace-secondary.zip')
  if (!files.traces && files.trace) include('trace', files.trace, 'trace.zip')
  includeDownloads(result.observations, include)
  return found
}

function beginReplay({ ctx, entry, directory }: ExecutionContext, task: ReplayTask) {
  const { side, attempt, viewport, steps, indexes, layoutStep, versionStep, version, url } = task
  const id = `R${entry.runs.length + 1}`
  const relative = id.toLowerCase()
  const outDir = join(directory, relative)
  mkdirSync(outDir)
  const started = now()
  save(join(outDir, 'plan.json'), { side, version, url, steps, indexes, layoutStep, versionStep })
  const run: SavedExecution = {
    id,
    side,
    viewport: viewport.id,
    attempt,
    steps: steps.length,
    started,
    status: 'interrupted',
    plan: sealArtifact(directory, `${relative}/plan.json`),
  }
  entry.runs.push(run)
  ctx.flush()

  return { run, relative, outDir }
}

async function runReplay(
  { runner, readers }: ExecutionContext,
  { side, url, steps }: ReplayTask,
  outDir: string,
  left: number,
): Promise<RunnerResult> {
  try {
    const output = await runner({
      url,
      steps,
      outDir,
      timeoutMs: Math.min(45000, left),
      databaseReader: readers[side],
    })
    check(isObjectLike(output) && isExecutionStatus(output.status), 'Estado inválido do executor')
    return { ...output, status: output.status }
  } catch (error) {
    return { status: 'error', error: { action: 'runner', message: getMessage(error) } }
  }
}

function recordResult(
  { ctx, directory }: ExecutionContext,
  { run, outDir, relative }: ReturnType<typeof beginReplay>,
  result: RunnerResult,
) {
  run.status = result.status
  run.finished = now()
  try {
    save(join(outDir, 'result.json'), result)
    run.result = sealArtifact(directory, `${relative}/result.json`)
    run.artifacts = outputArtifacts(directory, relative, result)
  } catch (error) {
    run.evidenceError = getMessage(error)
  }
  ctx.flush()
  if (run.result && !run.evidenceError)
    return readSealedRecord<ComparisonRunResult>(directory, run.result)
  return undefined
}

/** Flush a pending execution first so an interrupted run remains visible in history. */
export async function execute(
  context: ExecutionContext,
  task: ReplayTask,
): Promise<ComparisonExecution> {
  const { ctx } = context
  const budget = remaining(ctx)
  const left =
    Date.parse(ctx.state.opened) + (ctx.mission.budget?.maxMinutes ?? 20) * 60000 - Date.now()
  if (budget.stop || left <= 0) return { ...task, status: 'skipped' }
  const pending = beginReplay(context, task)
  const result = await runReplay(context, task, pending.outDir, left)
  const verifiedResult = recordResult(context, pending, result)
  const { run } = pending
  const { version, url, indexes, layoutStep, versionStep } = task
  return {
    ...run,
    version,
    origin: new URL(url).origin,
    indexes,
    layoutStep,
    versionStep,
    artifactsVerified: Boolean(verifiedResult),
    result: verifiedResult,
  }
}
