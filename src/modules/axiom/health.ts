import { type AutomationKind, automationKind } from './automation.js'
import { statusOf } from './design/components.js'
import type { TestResult } from './junit.js'
import type { Snapshot } from './lab.js'
import { validProject } from './sources.js'
import type { Workspace } from './workspace.js'

export type Pipeline = Snapshot['pipelines'][number]

export interface Automation {
  project: string
  kind: AutomationKind
  /** Newest first. The id gives the order, because retrying an old run changes its date. */
  runs: Pipeline[]
  latest: Pipeline | undefined
  /** Latest status, or `none` when the source gave no reading. */
  status: string
  /** The branch whose newest result is a failure; the most recent one when there are several. */
  branch: string | undefined
  /** Other branches whose newest result is also a failure. */
  alsoFailing: string[]
  /** Runs of that branch that passed or failed, newest first. */
  finished: Pipeline[]
  /** Consecutive failures of that branch counted from its newest result. */
  failures: number
  /** The run of that branch that passed right before the failures, when it was read. */
  lastPassed: Pipeline | undefined
}

const order = ['fail', 'warn', 'run', 'idle', 'pass']
const tone = (status: string) => statusOf('pipeline', status).tone

/** The number the service shows. GitLab uses the id. */
export const runNumber = (run: Pipeline) => run.number ?? run.id

/** When the run happened. Only GitHub tells when it started. */
export const runDate = (run: Pipeline) => run.started ?? run.updated

/** The newest run that ended as passed or failed. */
export const lastResult = (runs: Pipeline[]) =>
  newestFirst(runs).find((run) => ['pass', 'fail'].includes(tone(run.status)))

/** Runs in the order in which they were created, newest first. */
const newestFirst = (runs: Pipeline[]) => runs.toSorted((a, b) => b.id - a.id)

const windowSize = 10
/** The newest runs of each project. Only these have their jobs and tests read for a list. */
export function recentRuns(runs: Pipeline[]) {
  const counted = new Map<string, number>()
  return newestFirst(runs).filter((run) => {
    const count = (counted.get(run.project) ?? 0) + 1
    counted.set(run.project, count)
    return count <= windowSize
  })
}
/** Up to ten runs of the same branch around one run, ending in it when there are older ones. */
export function branchWindow(runs: Pipeline[], run: Pipeline) {
  const branch = newestFirst(
    runs.filter((item) => item.project === run.project && item.ref === run.ref),
  )
  const position = branch.findIndex((item) => item.id === run.id)
  const start = Math.max(0, Math.min(position, branch.length - windowSize))
  return branch.slice(start, start + windowSize)
}

/** A run without a result neither confirms nor clears an earlier failure. */
function breakage(runs: Pipeline[]) {
  const results = runs.filter((run) => ['pass', 'fail'].includes(tone(run.status)))
  const branches = [...new Set(results.map((run) => run.ref))]
  const lists = branches.map((branch) => results.filter((run) => run.ref === branch))
  const broken = lists.filter(([newest]) => newest && tone(newest.status) === 'fail')
  const [finished = [], ...others] = broken
  const recovered = finished.findIndex((run) => tone(run.status) === 'pass')
  const failures = recovered === -1 ? finished.length : recovered
  return {
    branch: finished[0]?.ref,
    alsoFailing: others.flatMap(([newest]) => newest?.ref ?? []),
    finished,
    failures,
    lastPassed: finished[failures],
  }
}

function describe(project: string, pipelines: Pipeline[]): Automation {
  const runs = newestFirst(pipelines.filter((run) => run.project === project))
  return {
    project,
    kind: automationKind(project),
    runs,
    latest: runs[0],
    status: runs[0]?.status ?? 'none',
    ...breakage(runs),
  }
}

/**
 * Every configured project, in the configured order. A project without a reading is kept. The
 * laboratory of the fictional product configures none: its project comes with its first run.
 */
export function automations(space: Workspace): Automation[] {
  const { pipelines } = space.snapshot
  const seen = pipelines.map((run) => run.project)
  return [...new Set([...space.profile.sources.projects, ...seen])]
    .filter(validProject)
    .map((project) => describe(project, pipelines))
}

/** Whether a sentence about the failures has to say that it covers one branch only. */
export const severalBranches = (item: Automation) =>
  item.runs.some((run) => run.ref !== item.branch)

const severity = (item: Automation) => (item.failures ? 0 : order.indexOf(tone(item.status)))

/** The same list with what needs a decision first. */
export function bySeverity(items: Automation[]): Automation[] {
  return items.toSorted((a, b) => severity(a) - severity(b))
}

export interface TrailPoint {
  run: Pipeline
  status: TestResult['status']
}

/** A summary may flag a failure, but never attributes its details to a specific retry. */
export function summaryStatus(results: readonly TestResult[]): TestResult['status'] {
  if (results.some((item) => item.status === 'failed')) return 'failed'
  return results.some((item) => item.status === 'skipped') ? 'skipped' : 'passed'
}

/** One test in every run whose report was read and lists it, newest first. */
export function testTrail(
  runs: Pipeline[],
  testsOf: (run: Pipeline) => TestResult[] | undefined,
  test: Pick<TestResult, 'name' | 'file'>,
): TrailPoint[] {
  return newestFirst(runs).flatMap((run) => {
    const found = testsOf(run)?.filter((item) => item.name === test.name && item.file === test.file)
    return found?.length ? [{ run, status: summaryStatus(found) }] : []
  })
}

/** Consecutive failures ending at a run. A skipped test neither confirms nor clears them. */
export function streakAt(points: TrailPoint[], at: Pipeline) {
  const results = points.filter((point) => point.run.id <= at.id && point.status !== 'skipped')
  const passed = results.findIndex((point) => point.status === 'passed')
  const failures = passed === -1 ? results.length : passed
  return {
    failures,
    first: failures ? results[failures - 1]?.run : undefined,
    lastPassed: failures ? results[failures]?.run : undefined,
  }
}
