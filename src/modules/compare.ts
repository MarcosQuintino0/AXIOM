import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { ComparisonEntry, SavedExecution } from '../contracts/comparison.js'
import { save } from '../core/persistence/json.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { now } from '../core/shared/clock.js'
import type { RunContext } from '../core/types.js'
import { runExperiment } from '../tools/browser.js'
import {
  compareObservations,
  type ComparisonExecution,
  type ComparisonStatus,
} from './compare-observations.js'
import {
  type ArtifactReceipt,
  checkShape,
  type ComparisonTargets,
  type ComparisonViewport,
} from './compare-scope.js'
import {
  localDirectory,
  readArtifact,
  readSealedRecord,
  sealArtifact,
} from './comparison/artifacts.js'
import {
  type ComparisonRequest,
  prepareComparison,
  type PreparedComparison,
} from './comparison/plan.js'
import { type ComparisonRunner, execute } from './comparison/replay.js'

export type { ComparisonRunner } from './comparison/replay.js'

const comparisonId = /^C[1-9]\d*$/
const verdicts = ['unchanged', 'regression', 'expected-change', 'inconclusive'] as const
type ComparisonCounts = Record<ComparisonStatus, number>

type ViewportReport = ComparisonViewport &
  ReturnType<typeof compareObservations> & { status: ComparisonStatus }

/** Result of comparing both versions across the requested viewports. */
export interface ComparisonResult extends ComparisonTargets {
  schema: number
  id: string
  fixture: ComparisonRequest['fixture']
  identity: 'endpoint' | 'mission'
  started: string
  finished: string
  status: ComparisonStatus
  counts: ComparisonCounts
  replay: ComparisonRequest['replay']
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

function verifyRuns(directory: string, runs: SavedExecution[]) {
  for (const run of runs) {
    if (run.plan) readArtifact(directory, run.plan, false)
    if (run.result) readArtifact(directory, run.result, false)
    for (const receipt of Object.values(run.artifacts ?? {}))
      readArtifact(directory, receipt, false)
  }
}

function detail(parent: string, history: ComparisonEntry[], id: unknown): Detail {
  check(typeof id === 'string' && comparisonId.test(id), 'ID de comparação inválido')
  const entry = history.find((row) => row.id === id)
  check(entry, 'Comparação desconhecida')
  const directory = join(parent, id)
  localDirectory(parent)
  localDirectory(directory)
  const request = readSealedRecord<ComparisonRequest>(directory, entry.request)
  verifyRuns(directory, entry.runs)
  if (!entry.result) return { ...entry, status: 'interrupted', request }
  const result = readSealedRecord<Omit<ComparisonResult, 'receipt'>>(directory, entry.result)
  for (const view of result.viewports) {
    for (const check of view.observations) {
      if (check.visual?.difference) readArtifact(directory, check.visual.difference, false)
    }
  }
  return { ...result, request, receipt: entry.result }
}

function groupVerdict(statuses: ComparisonStatus[]): ComparisonStatus {
  if (statuses.includes('regression')) return 'regression'
  if (statuses.includes('inconclusive')) return 'inconclusive'
  if (statuses.includes('expected-change')) return 'expected-change'
  return 'unchanged'
}

function startComparison(
  ctx: RunContext,
  parent: string,
  history: ComparisonEntry[],
  request: ComparisonRequest,
) {
  const { id, baseline, candidate, fixture } = request
  localDirectory(ctx.dir)
  localDirectory(parent)
  mkdirSync(parent, { recursive: true })
  const directory = join(parent, id)
  mkdirSync(directory)
  save(join(directory, 'request.json'), request)
  const entry: ComparisonEntry = {
    id,
    started: now(),
    status: 'started',
    baseline,
    candidate,
    fixture: { id: fixture.id },
    runs: [],
    request: sealArtifact(directory, 'request.json'),
  }
  history.push(entry)
  ctx.state.comparisons = history
  ctx.flush()

  return { entry, directory }
}

function reviewViewport(
  request: ComparisonRequest,
  { directory, index }: { directory: string; index: number },
  viewport: ComparisonViewport,
  completed: ComparisonExecution[],
): ViewportReport {
  const { checks, steps: planSteps, source, fixture, versionCheck } = request
  const group = (side: SavedExecution['side']) => completed.filter((run) => run.side === side)
  const saveDiff = (checkId: string, image: Buffer) => {
    const relative = `diff-${index + 1}-${checks.findIndex((item) => item.id === checkId) + 1}.png`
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
  return { ...viewport, ...assessment, status: groupVerdict(statuses) }
}

async function runViewports(
  ctx: RunContext,
  runner: ComparisonRunner,
  { entry, directory }: ReturnType<typeof startComparison>,
  { request, tasks, readers }: PreparedComparison,
) {
  const context = { ctx, runner, entry, directory, readers }
  const views: ViewportReport[] = []
  for (const { viewport, runs } of tasks) {
    const completed: ComparisonExecution[] = []
    for (const task of runs) completed.push(await execute(context, task))
    views.push(reviewViewport(request, { directory, index: views.length }, viewport, completed))
  }
  return views
}

function observationCounts(views: ViewportReport[]): ComparisonCounts {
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
  return counts
}

function finishComparison(
  ctx: RunContext,
  { entry, directory }: ReturnType<typeof startComparison>,
  request: ComparisonRequest,
  views: ViewportReport[],
): ComparisonResult {
  const { id, baseline, candidate, fixture, versionCheck, replay } = request
  const counts = observationCounts(views)
  const status = groupVerdict(views.map((view) => view.status))
  const finished = now()
  Object.assign(entry, { status, counts, finished })
  const result: Omit<ComparisonResult, 'receipt'> = {
    schema: 1,
    id,
    baseline,
    candidate,
    fixture,
    identity: versionCheck ? 'endpoint' : 'mission',
    started: entry.started,
    finished,
    status,
    counts,
    replay,
    viewports: views,
    runs: entry.runs,
  }
  save(join(directory, 'comparison.json'), result)
  entry.result = sealArtifact(directory, 'comparison.json')
  entry.resultHash = entry.result.hash
  ctx.flush()
  return { ...result, receipt: entry.result }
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
  const prepared = await prepareComparison(ctx, 'C' + (history.length + 1), input)
  const started = startComparison(ctx, parent, history, prepared.request)
  const views = await runViewports(ctx, runner, started, prepared)
  return finishComparison(ctx, started, prepared.request, views)
}
