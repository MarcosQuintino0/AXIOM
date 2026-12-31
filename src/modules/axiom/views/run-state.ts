/** What the page of one run is showing: the run, what was read and what the person chose. */
import { notice } from '../design/components.js'
import type { Job, RunDetail } from '../github.js'
import type { Pipeline } from '../health.js'
import type { TestResult } from '../junit.js'
import type { Workspace } from '../workspace.js'
import { readsDetails, runHref } from './tests-parts.js'

export interface RunPage {
  space: Workspace
  params: URLSearchParams
  run: Pipeline
  /** Undefined while nothing was read. */
  detail: RunDetail | undefined
}

/** Address of this page with a new choice, keeping the earlier ones. */
export function pageHref(page: RunPage, change: Record<string, string> = {}) {
  const keys =
    change.test !== undefined || change.job !== undefined
      ? ['show']
      : ['test', 'file', 'seen', 'summary', 'show', 'job']
  const kept = keys.flatMap((name) => {
    const value = page.params.get(name)
    return value !== null ? [[name, value] as const] : []
  })
  return runHref(page.run, { ...Object.fromEntries(kept), ...change })
}

/** A legacy URL without the repository is only safe for a unique run. */
export function selectedRun(pipelines: readonly Pipeline[], params: URLSearchParams) {
  const project = params.get('project')
  const matches = pipelines.filter(
    (run) => String(run.id) === params.get('id') && (project === null || run.project === project),
  )
  return matches.length === 1 ? matches[0] : undefined
}

/** Detect stale links after a refresh or a workflow retry. */
export const snapshotOf = (run: Pipeline) =>
  JSON.stringify([run.project, run.id, run.sha, run.updated, run.attempt])

/** Link one reported case to the snapshot the operator saw. Never guess a retry number. */
export function testChoice(run: Pipeline, test: Pick<TestResult, 'name' | 'file'>) {
  return { test: test.name, file: test.file, seen: snapshotOf(run) }
}

/** Keep every candidate visible. A name-only link may refer to several files. */
export function candidates({ detail, params, run }: RunPage): TestResult[] {
  const tests = detail?.tests ?? []
  if (params.has('seen') && params.get('seen') !== snapshotOf(run)) return []
  const name = params.get('test')
  const file = params.get('file')
  if (name !== null)
    return tests.filter((item) => item.name === name && (file === null || file === item.file))
  if (params.has('summary') || params.has('job')) return []
  const key = (test: TestResult) => JSON.stringify([test.file, test.name])
  const groups = Map.groupBy(tests, key)
  const failures = tests
    .filter((item) => item.status === 'failed')
    .sort((a, b) => key(a).localeCompare(key(b)))
  const first = failures.find((item) => groups.get(key(item))?.length === 1) ?? failures[0]
  return first ? (groups.get(key(first)) ?? []) : []
}

/** Select evidence only when a single observation matches the requested case. */
export function chosenTest(page: RunPage): TestResult | undefined {
  const matches = candidates(page)
  return matches.length === 1 ? matches[0] : undefined
}

/** The job asked for in the address, otherwise the first failed one, otherwise the last. */
export function chosenJob({ detail, params }: Pick<RunPage, 'detail' | 'params'>): Job | undefined {
  const jobs = detail?.jobs ?? []
  const asked = jobs.find((job) => String(job.id) === params.get('job'))
  if (params.has('job')) return asked
  if (
    params.has('test') ||
    params.has('summary') ||
    detail?.tests?.some((test) => test.status === 'failed')
  )
    return undefined
  return jobs.find((job) => job.status === 'failed') ?? jobs.at(-1)
}

/** Fetch and show logs under the same condition, independently of test selection. */
export function showLog(params: URLSearchParams, job: Job) {
  return params.has('job') || job.status === 'failed'
}

/** Why jobs or tests are missing. A missing reading is never a success. */
export function missing(page: RunPage, what: 'jobs' | 'testes') {
  if (!readsDetails(page.space, page.run.project))
    return notice('warn', `A AXIOM ainda não lê ${what} de projetos do GitLab.`)
  if (!page.detail) return notice('run', `Lendo os ${what}.`)
  const why = page.detail.gap ? ` Motivo: ${page.detail.gap}.` : ''
  const safe = what === 'testes' ? ' Isso não quer dizer que os testes passaram.' : ''
  const lead = what === 'testes' ? 'Sem relatório de testes.' : 'Sem leitura dos jobs.'
  return notice('warn', `${why}${safe}`.trim(), { lead })
}
