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
  const kept = ['test', 'file', 'seen', 'summary', 'show', 'job'].flatMap((name) => {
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

/** A legacy name-only link is valid only when it identifies exactly one row. */
export function chosenTest(page: RunPage): TestResult | undefined {
  const tests = page.detail?.tests ?? []
  const { params, run } = page
  if (params.has('seen') && params.get('seen') !== snapshotOf(run)) return undefined
  if (params.has('summary') && !params.has('test')) return undefined
  const first = tests.find((item) => item.status === 'failed')
  const name = params.get('test') ?? first?.name
  const file = params.has('test') ? params.get('file') : first?.file
  const matches = tests.filter(
    (item) => item.name === name && (file === null || file === undefined || file === item.file),
  )
  return matches.length === 1 ? matches[0] : undefined
}

/** The job asked for in the address, otherwise the first failed one, otherwise the last. */
export function chosenJob({ detail, params }: Pick<RunPage, 'detail' | 'params'>): Job | undefined {
  const jobs = detail?.jobs ?? []
  const asked = jobs.find((job) => String(job.id) === params.get('job'))
  if (params.has('job')) return asked
  return jobs.find((job) => job.status === 'failed') ?? jobs.at(-1)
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
