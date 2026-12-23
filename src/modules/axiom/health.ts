import { type AutomationKind, automationKind } from './automation.js'
import { statusOf } from './design/components.js'
import type { Snapshot } from './lab.js'
import { validProject } from './sources.js'
import type { Workspace } from './workspace.js'

export type Pipeline = Snapshot['pipelines'][number]

export interface Automation {
  project: string
  kind: AutomationKind
  /** Newest first, exactly as read from the source. */
  runs: Pipeline[]
  latest: Pipeline | undefined
  /** The runs that passed or failed, newest first. */
  finished: Pipeline[]
  /** Latest status, or `none` when the source gave no reading. */
  status: string
  /** Consecutive failures counted from the newest run with a result. */
  failures: number
  /** The run that passed right before the current failures, when it was read. */
  lastPassed: Pipeline | undefined
}

const order = ['fail', 'warn', 'run', 'idle', 'pass']
const tone = (status: string) => statusOf('pipeline', status).tone

function describe(project: string, pipelines: Pipeline[]): Automation {
  const runs = pipelines
    .filter((run) => run.project === project)
    .toSorted((a, b) => b.updated.localeCompare(a.updated))
  // A run without a result neither confirms nor clears an earlier failure.
  const finished = runs.filter((run) => ['pass', 'fail'].includes(tone(run.status)))
  const recovered = finished.findIndex((run) => tone(run.status) !== 'fail')
  const failures = recovered === -1 ? finished.length : recovered
  const before = finished[failures]
  return {
    project,
    kind: automationKind(project),
    runs,
    finished,
    latest: runs[0],
    status: runs[0]?.status ?? 'none',
    failures,
    lastPassed: failures && before && tone(before.status) === 'pass' ? before : undefined,
  }
}

/** Every configured project, in the configured order. A project without a reading is kept. */
export function automations(space: Workspace): Automation[] {
  const { pipelines } = space.snapshot
  return space.profile.sources.projects
    .filter(validProject)
    .map((project) => describe(project, pipelines))
}

/** The same list with what needs a decision first. */
export function bySeverity(items: Automation[]): Automation[] {
  return items.toSorted((a, b) => order.indexOf(tone(a.status)) - order.indexOf(tone(b.status)))
}
