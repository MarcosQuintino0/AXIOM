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
  const kept = ['test', 'show', 'job'].flatMap((name) => {
    const value = page.params.get(name)
    return value ? [[name, value] as const] : []
  })
  return runHref(page.run, { ...Object.fromEntries(kept), ...change })
}

/** The test asked for in the address, otherwise the first failed one. */
export function chosenTest(page: RunPage): TestResult | undefined {
  const tests = page.detail?.tests ?? []
  const named = tests.filter((test) => test.name === page.params.get('test'))
  const failed = (list: TestResult[]) => list.find((test) => test.status === 'failed')
  return failed(named) ?? named[0] ?? failed(tests)
}

/** The job asked for in the address, otherwise the first failed one, otherwise the last. */
export function chosenJob({ detail, params }: Pick<RunPage, 'detail' | 'params'>): Job | undefined {
  const jobs = detail?.jobs ?? []
  const asked = jobs.find((job) => String(job.id) === params.get('job'))
  return asked ?? jobs.find((job) => job.status === 'failed') ?? jobs.at(-1)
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
