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
export const newestFirst = (runs: Pipeline[]) => runs.toSorted((a, b) => b.id - a.id)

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

/** Every configured project, in the configured order. A project without a reading is kept. */
export function automations(space: Workspace): Automation[] {
  const { pipelines } = space.snapshot
  return space.profile.sources.projects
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

/** One test in every run whose report was read and lists it, newest first. */
export function testTrail(
  runs: Pipeline[],
  testsOf: (run: Pipeline) => TestResult[] | undefined,
  test: Pick<TestResult, 'name' | 'file'>,
): TrailPoint[] {
  return newestFirst(runs).flatMap((run) => {
    const found = testsOf(run)?.find((item) => item.name === test.name && item.file === test.file)
    return found ? [{ run, status: found.status }] : []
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
