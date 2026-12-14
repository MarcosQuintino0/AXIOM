import type { RunContext } from '../core/types.js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { now, requireThat as check, save } from '../core/store.js'
import { runExperiment, type DatabaseReader, type ExperimentOptions } from '../tools/browser.js'
import { isRecord } from '../tools/browser-values.js'
import { verified } from './investigation.js'
import { remaining } from './planning.js'
import { databaseReader } from './database.js'
import { cleanText, validateFixture } from './lifecycle-regression.js'
import {
  checkShape,
  checkText,
  comparisonDatabases,
  comparisonTargets,
  comparisonViewports,
  localDirectory,
  prepareSteps,
  readArtifact,
  sealArtifact,
  validateCompareSteps,
  validateVersionCheck,
  type ArtifactReceipt,
  type ComparisonPrecondition,
  type ComparisonTargets,
  type ComparisonViewport,
} from './compare-scope.js'
import {
  compareObservations,
  validateChecks,
  validatePreconditions,
  type ComparisonExecution,
  type ComparisonRunResult,
  type ComparisonStatus,
} from './compare-observations.js'

const comparisonId = /^C[1-9]\d*$/
const experimentId = /^E[1-9]\d*$/
const sides = ['baseline', 'candidate'] as const
const verdicts = ['unchanged', 'regression', 'expected-change', 'inconclusive'] as const
type Side = (typeof sides)[number]
type ExecutionStatus = 'passed' | 'failed' | 'error'
type ComparisonCounts = Record<ComparisonStatus, number>

/** A runner can execute locally or provide recorded evidence for the same input. */
export type ComparisonRunner = (options: ExperimentOptions) => unknown

interface ReplaySource {
  id: string
  planHash: string
  resultHash: string
}

interface ComparisonFixture {
  id: string
  setup: string
  synthetic: true
  isolated: true
  preconditions: ComparisonPrecondition[]
}

interface SavedExecution {
  id: string
  side: Side
  viewport: string
  attempt: number
  steps: number
  started: string
  status: ExecutionStatus | 'interrupted'
  plan: ArtifactReceipt
  finished?: string
  result?: ArtifactReceipt
  artifacts?: Record<string, ArtifactReceipt>
  evidenceError?: string
}

interface ComparisonEntry extends ComparisonTargets {
  id: string
  started: string
  status: 'started' | ComparisonStatus
  fixture: { id: string }
  runs: SavedExecution[]
  request: ArtifactReceipt
  finished?: string
  counts?: ComparisonCounts
  result?: ArtifactReceipt
  resultHash?: string
}

type PreparedReplay = ReturnType<typeof prepareSteps>
type ReplayTask = PreparedReplay & {
  side: Side
  attempt: number
  viewport: ComparisonViewport
  version: string
  url: string
}
type ReplayReaders = Partial<Record<Side, DatabaseReader | undefined>>
type ViewportReport = ComparisonViewport &
  ReturnType<typeof compareObservations> & { status: ComparisonStatus }

interface ComparisonRequest extends ComparisonTargets {
  schema: number
  id: string
  fixture: ComparisonFixture
  source?: string | undefined
  replay?: ReplaySource | undefined
  steps: PreparedReplay['steps']
  viewports: ComparisonViewport[]
  checks: ReturnType<typeof validateChecks>
  repeats: number
  versionCheck: ReturnType<typeof validateVersionCheck>
}

/** Result of comparing both versions across the requested viewports. */
export interface ComparisonResult extends ComparisonTargets {
  schema: number
  id: string
  fixture: ComparisonFixture
  identity: 'endpoint' | 'mission'
  started: string
  finished: string
  status: ComparisonStatus
  counts: ComparisonCounts
  replay: ReplaySource | undefined
  viewports: ViewportReport[]
  runs: SavedExecution[]
  receipt: ArtifactReceipt
}

type Detail =
  | (ComparisonResult & { request: ComparisonRequest })
  | (Omit<ComparisonEntry, 'status' | 'request'> & {
      status: 'interrupted'
      request: ComparisonRequest
    })

function getMessage(error: unknown) {
  const message = isRecord(error) ? (error.message ?? error) : error
  return cleanText(String(message)).slice(0, 400)
}

function isExecutionStatus(status: unknown): status is ExecutionStatus {
  return status === 'passed' || status === 'failed' || status === 'error'
}

function sourcePlan(
  ctx: RunContext,
  input: Record<string, unknown>,
): { steps: unknown; source?: unknown; replay?: ReplaySource } {
  if (input.replay === undefined) return { steps: input.steps }
  check(
    input.steps === undefined &&
      typeof input.replay === 'string' &&
      experimentId.test(input.replay),
    'Use steps ou o ID de um replay local',
  )
  const run = ctx.state.runs.find((row) => row.id === input.replay)
  check(
    run?.planHash && run.resultHash && ['passed', 'failed'].includes(run.status),
    'O replay exige um experimento local com plano e resultado concluídos',
  )
  const plan = verified(ctx.dir, run, 'plan')
  const result = verified(ctx.dir, run, 'result')
  check(
    result.status === run.status && Array.isArray(plan.steps) && run.steps === plan.steps.length,
    'O replay tem metadados incompatíveis com a evidência',
  )
  return {
    steps: plan.steps,
    source: plan.source,
    replay: { id: run.id, planHash: run.planHash, resultHash: run.resultHash },
  }
}

function list(history: ComparisonEntry[]) {
  return {
    comparisons: history.map(
      ({ id, baseline, candidate, started, finished, status, counts, runs }) => ({
        id,
        baseline,
        candidate,
        started,
        finished,
        status: status === 'started' ? 'interrupted' : status,
        counts,
        executions: runs.length,
      }),
    ),
  }
}

function detail(parent: string, history: ComparisonEntry[], id: unknown): Detail {
  check(typeof id === 'string' && comparisonId.test(id), 'ID de comparação inválido')
  const entry = history.find((row) => row.id === id)
  check(entry, 'Comparação desconhecida')
  const directory = join(parent, id)
  localDirectory(parent)
  localDirectory(directory)
  const request: ComparisonRequest = JSON.parse(
    readArtifact(directory, entry.request).toString('utf8'),
  )
  for (const run of entry.runs) {
    if (run.plan) readArtifact(directory, run.plan, false)
    if (run.result) readArtifact(directory, run.result, false)
    for (const receipt of Object.values(run.artifacts ?? {}))
      readArtifact(directory, receipt, false)
  }
  if (!entry.result) return { ...entry, status: 'interrupted', request }
  const result: Omit<ComparisonResult, 'receipt'> = JSON.parse(
    readArtifact(directory, entry.result).toString('utf8'),
  )
  for (const view of result.viewports) {
    for (const check of view.observations) {
      if (check.visual?.difference) readArtifact(directory, check.visual.difference, false)
    }
  }
  return { ...result, request, receipt: entry.result }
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
  const files = isRecord(result.artifacts) ? result.artifacts : {}
  const traces = isRecord(files.traces) ? files.traces : undefined
  include('screenshot', files.screenshot, 'screenshot.png')
  include('log', files.log, 'log.json')
  include('trace-primary', traces?.primary, 'trace.zip')
  include('trace-secondary', traces?.secondary, 'trace-secondary.zip')
  if (!files.traces && files.trace) include('trace', files.trace, 'trace.zip')
  for (const observation of result.observations ?? []) {
    if (
      observation.action === 'download' &&
      Number.isSafeInteger(observation.step) &&
      observation.step > 0
    ) {
      const file = `download-${observation.step}`
      include(
        file,
        isRecord(observation.value) ? observation.value.artifact : undefined,
        `${file}.csv`,
      )
    }
  }
  return found
}

async function execute(
  ctx: RunContext,
  runner: ComparisonRunner,
  entry: ComparisonEntry,
  directory: string,
  task: ReplayTask,
  readers: ReplayReaders,
): Promise<ComparisonExecution> {
  const budget = remaining(ctx)
  const left =
    Date.parse(ctx.state.opened) + (ctx.mission.budget?.maxMinutes ?? 20) * 60000 - Date.now()
  if (budget.stop || left <= 0) return { ...task, status: 'skipped' }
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

  let result: ComparisonRunResult & { status: ExecutionStatus; artifacts?: unknown }
  try {
    const output = await runner({
      url,
      steps,
      outDir,
      timeoutMs: Math.min(45000, left),
      databaseReader: readers[side],
    })
    check(isRecord(output) && isExecutionStatus(output.status), 'Estado inválido do executor')
    result = { ...output, status: output.status }
  } catch (error) {
    result = { status: 'error', error: { action: 'runner', message: getMessage(error) } }
  }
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
  let verifiedResult: ComparisonRunResult | undefined
  if (run.result && !run.evidenceError) {
    verifiedResult = JSON.parse(readArtifact(directory, run.result).toString('utf8'))
  }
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

function groupVerdict(statuses: ComparisonStatus[]): ComparisonStatus {
  if (statuses.includes('regression')) return 'regression'
  if (statuses.includes('inconclusive')) return 'inconclusive'
  if (statuses.includes('expected-change')) return 'expected-change'
  return 'unchanged'
}

/** Lists, reads, or runs a comparison against two authorized versions. */
export function compare(ctx: RunContext): Promise<ReturnType<typeof list>>
export function compare(ctx: RunContext, input: { id: string }): Promise<Detail>
export function compare(
  ctx: RunContext,
  input: { candidate: unknown } & Record<string, unknown>,
  runner?: ComparisonRunner,
): Promise<ComparisonResult>
export function compare(
  ctx: RunContext,
  input: unknown,
  runner?: ComparisonRunner,
): Promise<ReturnType<typeof list> | Detail | ComparisonResult>
export async function compare(
  ctx: RunContext,
  input: unknown = {},
  runner: ComparisonRunner = runExperiment,
) {
  const history: ComparisonEntry[] = ctx.state.comparisons ?? []
  const parent = join(ctx.dir, 'comparisons')
  checkShape(
    input,
    ['id', 'candidate', 'fixture', 'steps', 'replay', 'viewports', 'checks', 'repeats', 'source'],
    'compare',
  )
  if (!Object.keys(input).length) return list(history)
  if (Object.hasOwn(input, 'id')) {
    check(Object.keys(input).length === 1, 'Consulte o histórico somente pelo ID')
    localDirectory(ctx.dir)
    return detail(parent, history, input.id)
  }
  const budget = remaining(ctx)
  check(!budget.stop, 'Sessão fechada ou orçamento esgotado')
  validateFixture(input)
  const targets = comparisonTargets(ctx.mission, input.candidate)
  const baseline = new URL(targets.baseline.url)
  const plan = sourcePlan(ctx, input)
  const planSteps = plan.steps
  validateCompareSteps(planSteps, baseline)
  const assertionSource = input.source ?? plan.source
  if (assertionSource !== undefined) checkText(assertionSource, 'source')
  const source = typeof assertionSource === 'string' ? assertionSource : undefined
  const repeats = input.repeats ?? 2
  check(
    typeof repeats === 'number' && Number.isInteger(repeats) && repeats >= 2 && repeats <= 5,
    'Use de duas a cinco repetições por versão e viewport',
  )
  checkShape(input.fixture, ['id', 'setup', 'synthetic', 'isolated', 'preconditions'], 'fixture')
  const fixtureInput = {
    id: checkText(input.fixture.id, 'fixture.id', 180),
    setup: checkText(input.fixture.setup, 'fixture.setup'),
    synthetic: input.fixture.synthetic,
    isolated: input.fixture.isolated,
    preconditions: validatePreconditions(input.fixture.preconditions ?? [], planSteps),
  }
  check(
    fixtureInput.synthetic === true && fixtureInput.isolated === true,
    'Confirme massa sintética e isolada para as duas versões',
  )
  const fixture: ComparisonFixture = { ...fixtureInput, synthetic: true, isolated: true }
  const grant: unknown = ctx.mission.comparison
  const allowedFixtures = isRecord(grant) ? grant.fixtures : undefined
  if (allowedFixtures !== undefined)
    check(
      Array.isArray(allowedFixtures) && allowedFixtures.includes(fixture.id),
      'Massa fora do escopo da missão',
    )
  const checks = validateChecks(input.checks, planSteps, repeats)
  const viewports = comparisonViewports(input.viewports, planSteps)
  const versionCheck = validateVersionCheck(
    isRecord(grant) ? grant.versionCheck : undefined,
    baseline,
  )
  const databases = await comparisonDatabases(
    ctx,
    targets,
    planSteps.some((step) => step.action === 'database'),
  )
  const readers: ReplayReaders = {}
  for (const side of sides) {
    const path = databases[side]
    if (path)
      readers[side] = databaseReader({
        ...ctx,
        mission: { ...ctx.mission, database: { ...ctx.mission.database, path } },
      })
  }
  const tasks = viewports.map((viewport) => ({
    viewport,
    runs: Array.from({ length: repeats }, (_, i) => {
      const order = i % 2 ? [...sides].reverse() : sides
      return order.map((side) => ({
        side,
        attempt: i + 1,
        viewport,
        ...targets[side],
        ...prepareSteps(
          planSteps,
          baseline,
          targets[side],
          viewport,
          versionCheck,
          fixture.preconditions,
        ),
      }))
    }).flat(),
  }))
  const executions = tasks.flatMap((view) => view.runs)
  check(
    executions.length <= budget.runs &&
      executions.reduce((count, run) => count + run.steps.length, 0) <= budget.steps,
    'Orçamento insuficiente para comparar e repetir as duas versões',
  )

  localDirectory(ctx.dir)
  localDirectory(parent)
  mkdirSync(parent, { recursive: true })
  const id = `C${history.length + 1}`
  const directory = join(parent, id)
  mkdirSync(directory)
  const request: ComparisonRequest = {
    schema: 1,
    id,
    ...targets,
    fixture,
    source,
    replay: plan.replay,
    steps: planSteps,
    viewports,
    checks,
    repeats,
    versionCheck,
  }
  save(join(directory, 'request.json'), request)
  const entry: ComparisonEntry = {
    id,
    started: now(),
    status: 'started',
    ...targets,
    fixture: { id: fixture.id },
    runs: [],
    request: sealArtifact(directory, 'request.json'),
  }
  history.push(entry)
  ctx.state.comparisons = history
  ctx.flush()

  const views: ViewportReport[] = []
  for (const { viewport, runs } of tasks) {
    const completed: ComparisonExecution[] = []
    for (const task of runs)
      completed.push(await execute(ctx, runner, entry, directory, task, readers))
    const group = (side: Side) => completed.filter((run) => run.side === side)
    const saveDiff = (checkId: string, image: Buffer) => {
      const relative = `diff-${views.length + 1}-${checks.findIndex((item) => item.id === checkId) + 1}.png`
      writeFileSync(join(directory, relative), image, { mode: 0o600, flag: 'wx' })
      return sealArtifact(directory, relative)
    }
    const assessment = compareObservations({
      checks,
      steps: planSteps,
      assertionSource: source,
      fixture,
      versionCheck,
      groups: [group('baseline'), group('candidate')],
      directory,
      saveDiff,
    })
    const statuses = assessment.observations.map((item) => item.status)
    if (
      assessment.runProblems.length ||
      assessment.problems.length ||
      completed.some((run) => run.status !== 'passed')
    )
      statuses.push('inconclusive')
    views.push({ ...viewport, ...assessment, status: groupVerdict(statuses) })
  }
  const counts: ComparisonCounts = {
    unchanged: 0,
    regression: 0,
    'expected-change': 0,
    inconclusive: 0,
  }
  for (const status of verdicts) {
    counts[status] = views.reduce(
      (total, view) =>
        total + view.observations.filter((observation) => observation.status === status).length,
      0,
    )
  }
  const status = groupVerdict(views.map((view) => view.status))
  const finished = now()
  Object.assign(entry, { status, counts, finished })
  const result: Omit<ComparisonResult, 'receipt'> = {
    schema: 1,
    id,
    ...targets,
    fixture,
    identity: versionCheck ? 'endpoint' : 'mission',
    started: entry.started,
    finished,
    status,
    counts,
    replay: plan.replay,
    viewports: views,
    runs: entry.runs,
  }
  save(join(directory, 'comparison.json'), result)
  entry.result = sealArtifact(directory, 'comparison.json')
  entry.resultHash = entry.result.hash
  ctx.flush()
  return { ...result, receipt: entry.result }
}
