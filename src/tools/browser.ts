import { stripVTControlCharacters } from 'node:util'

import { AssertionFailure } from './browser-assertion.js'
import { snapshot } from './browser-dom.js'
import { ExperimentEvidence } from './browser-evidence.js'
import { errorMessage, isSessionName, requiredString, withinTime } from './browser-operation.js'
import { localUrl } from './browser-origin.js'
import { BrowserRuntime } from './browser-session.js'
import { canSaveObservation, runStep } from './browser-steps.js'
import type {
  BrowserSnapshot,
  ExperimentError,
  ExperimentObservation,
  ExperimentOptions,
  ExperimentResult,
  ExperimentStage,
  ExperimentStep,
  StepContext,
} from './browser-types.js'
import { isObjectLike } from './browser-values.js'

export { inspectPending, interruptedChecks } from './browser-diagnostics.js'
export type {
  DatabaseReader,
  ExperimentOptions,
  ExperimentResult,
  ExperimentStep,
} from './browser-types.js'

interface ExperimentProgress {
  stage: ExperimentStage
  stageStarted: number
  observations: ExperimentObservation[]
  saved: Map<string, unknown>
}

type ActionScope = Pick<StepContext, 'base' | 'directory' | 'databaseReader'>

function validatePlan(timeoutMs: number, steps: readonly unknown[]): void {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000)
    throw new Error('timeoutMs must be between 1 and 120000')
  if (!Array.isArray(steps) || steps.length > 100)
    throw new Error('steps must be an array with at most 100 entries')
}

function beginsWithPrimarySession(first: unknown): boolean {
  return isObjectLike(first) && first.action === 'session' && first.name === 'primary'
}

function observationName(
  step: ExperimentStep,
  action: string,
  saved: ReadonlyMap<string, unknown>,
) {
  if (step.saveAs === undefined) return undefined
  const name = requiredString(step.saveAs, 'saveAs')
  if (saved.has(name)) throw new Error(`Observation already saved: ${name}`)
  if (!canSaveObservation(action, step)) throw new Error('This action produces no value to save')
  return name
}

interface ActiveExperiment {
  runtime: BrowserRuntime
  progress: ExperimentProgress
  scope: ActionScope
}

async function executeStep(
  { runtime, progress, scope }: ActiveExperiment,
  input: unknown,
  index: number,
): Promise<void> {
  const step: ExperimentStep = isObjectLike(input) ? input : {}
  const action = typeof step.action === 'string' ? step.action : '(missing)'
  const name = action === 'session' ? step.name : runtime.active?.name
  const stage: ExperimentStage = { step: index, action }
  if (action === 'session' || runtime.sessions.size > 1)
    stage.session = isSessionName(name) ? name : undefined
  progress.stage = stage
  progress.stageStarted = performance.now()

  const { saved, observations } = progress
  const saveAs = observationName(step, action, saved)
  const timeout = runtime.stepTimeout()
  let value: unknown
  if (action === 'session') {
    await runtime.selectSession(name, step, timeout)
  } else {
    const session = runtime.currentSession()
    value = await withinTime(
      runStep(step, { ...session, ...scope, index, timeout, saved }),
      timeout,
    )
  }
  if (saveAs !== undefined) saved.set(saveAs, value)
  observations.push({
    ...stage,
    durationMs: Math.round(performance.now() - progress.stageStarted),
    value,
    saveAs,
  })
  localUrl(runtime.currentSession().page.url(), scope.base)
}

async function executePlan(
  experiment: ActiveExperiment,
  steps: readonly unknown[],
): Promise<BrowserSnapshot> {
  const { runtime, progress, scope } = experiment
  if (!beginsWithPrimarySession(steps[0])) {
    progress.stage = { step: 0, action: 'open' }
    progress.stageStarted = performance.now()
    await runtime.selectSession('primary', {}, runtime.stepTimeout())
  }
  for (const [offset, input] of steps.entries()) {
    await executeStep(experiment, input, offset + 1)
  }
  progress.stage = { step: steps.length + 1, action: 'final-snapshot' }
  const { page } = runtime.currentSession()
  if (runtime.sessions.size > 1) progress.stage.session = runtime.active?.name
  progress.stageStarted = performance.now()
  runtime.verifyNetwork()
  const timeout = runtime.stepTimeout()
  return withinTime(snapshot(page, scope.base, timeout), timeout)
}

function describeFailure(progress: ExperimentProgress, cause: unknown): ExperimentError {
  return {
    ...progress.stage,
    durationMs: Math.round(performance.now() - progress.stageStarted),
    message: stripVTControlCharacters(errorMessage(cause)).slice(0, 2000),
    ...(cause instanceof AssertionFailure ? cause.details : {}),
  }
}

/** Runs a serializable, declarative experiment against one loopback origin. */
export async function runExperiment({
  url,
  steps = [],
  outDir,
  timeoutMs = 30_000,
  databaseReader,
}: ExperimentOptions = {}): Promise<ExperimentResult> {
  const started = performance.now()
  const evidence = new ExperimentEvidence()
  const runtime = new BrowserRuntime(started, timeoutMs, evidence.log)
  const progress: ExperimentProgress = {
    stage: { step: 0, action: 'setup' },
    stageStarted: started,
    observations: [],
    saved: new Map(),
  }
  let finalSnapshot: BrowserSnapshot | undefined
  let error: ExperimentError | undefined
  let unsettledNetwork: ExperimentResult['unsettledNetwork']
  let status: ExperimentResult['status'] = 'passed'
  try {
    validatePlan(timeoutMs, steps)
    const scope = await runtime.start(url, outDir)
    finalSnapshot = await executePlan(
      { runtime, progress, scope: { ...scope, databaseReader } },
      steps,
    )
  } catch (cause) {
    status = cause instanceof AssertionFailure ? 'failed' : 'error'
    if (status === 'failed') unsettledNetwork = runtime.pendingNetwork()
    error = describeFailure(progress, cause)
  } finally {
    finalSnapshot = await evidence.collect(runtime, finalSnapshot)
  }
  const { artifacts, logs, droppedLogs } = evidence
  return {
    status,
    observations: progress.observations,
    finalSnapshot,
    error,
    unsettledNetwork,
    artifacts,
    logs,
    droppedLogs,
    durationMs: Math.round(performance.now() - started),
  }
}
