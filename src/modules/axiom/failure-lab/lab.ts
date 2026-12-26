import { join } from 'node:path'

import type { Browser } from 'playwright'

import { type Agent, createClaudeAgent } from '../claude-agent.js'
import type { DetailSource } from '../details.js'
import { openLaboratory } from '../missions/laboratory.js'
import { type Laboratory, Refusal } from '../missions/model.js'
import type { Pipeline } from '../sources.js'
import { investigate, Stopped } from './investigate.js'
import type {
  FailureRecord,
  FailureView,
  InvestigationView,
  PipelineRecord,
  ScreenRevision,
  TestRun,
  TestSpec,
} from './model.js'
import { completed, detailOf, logOf, pipelineOf, project, specOf, testJob } from './pipelines.js'
import {
  blockedRun,
  labVersion,
  type OpenBrowser,
  openBrowser,
  runTest,
  usualPatience,
} from './runner.js'
import { digestOf, suite } from './specs.js'
import { FailureStore } from './store.js'

export interface FailureLabOptions {
  /** Folder of Mercado Demo. This laboratory keeps its own folder inside it. */
  folder: string
  /** The operator allowed calls to the real client. */
  allowAssistant: boolean
  agent?: Agent
  browser?: OpenBrowser
  /** How long a step of a test waits for its field, in milliseconds. */
  patience?: number
  /** Automation of the next runs. A run already recorded keeps the one it used. */
  suite?: TestSpec[]
}

const over = ({ status }: Pick<InvestigationView, 'status'>) =>
  status !== 'queued' && status !== 'running'
const reasonOf = (error: unknown) =>
  error instanceof Stopped ? error.message : 'A investigação parou por um erro inesperado.'

/** Real runs of the synthetic automation and the investigations of their failures. */
export class FailureLab {
  private readonly store: FailureStore
  private readonly laboratory: Laboratory
  private readonly agent: Agent
  private readonly open: OpenBrowser
  private readonly allowed: boolean
  private readonly patience: number
  private readonly specs: TestSpec[]
  private readonly ending = new AbortController()
  private readonly running = new Map<string, AbortController>()
  /** One job at a time, because every run restores the same synthetic base. */
  private tail: Promise<void> = Promise.resolve()
  private waiting = 0
  private closing: Promise<void> | undefined

  constructor(options: FailureLabOptions) {
    const folder = join(options.folder, 'failure-lab')
    this.agent = options.agent ?? createClaudeAgent()
    this.open = options.browser ?? openBrowser
    this.allowed = options.allowAssistant
    this.patience = options.patience ?? usualPatience
    this.specs = structuredClone(options.suite ?? suite())
    // The store reserves the folder. Before that, what is running may belong to another panel.
    this.store = new FailureStore(folder)
    try {
      this.recover()
      this.laboratory = openLaboratory(folder)
    } catch (error) {
      this.store.close()
      throw error
    }
  }

  /** Jobs, tests and logs in the shape that the panel already reads. */
  readonly source: DetailSource = {
    detail: (name, id) => {
      const run = name === project ? this.store.read('pipeline', id) : undefined
      return Promise.resolve(
        run ? detailOf(run) : { jobs: [], tests: undefined, gap: 'execução desconhecida' },
      )
    },
    log: (_, job) => {
      const run = this.store.read('pipeline', Math.floor(job / 10))
      return run ? Promise.resolve(logOf(run)) : Promise.reject(new Error('Unknown job'))
    },
  }
  /** Investigations need the real client, so the screens only offer them when it is allowed. */
  get ready() {
    return this.allowed
  }

  pipelines(): Pipeline[] {
    return this.store.list('pipeline').map(pipelineOf)
  }
  /**
   * Queue a real run of the suite and return its number. The first time, the suite also runs
   * on the previous screen, so the history has a real result from before the change.
   */
  execute(): number {
    if (this.store.next('pipeline') === 1) this.schedule(41)
    return this.schedule(42)
  }

  /** Failed tests of the newest finished run. */
  failures(): FailureView[] {
    for (const run of this.store.every('pipeline'))
      if (run.status !== 'running') return this.failuresOf(run)
    return []
  }
  failure(id: string): FailureView | undefined {
    const run = this.runOf(id)
    return run && this.failuresOf(run).find((item) => item.id === id)
  }
  /** Failure behind one test of the page of a run. */
  failureOf(pipeline: number, title: string): FailureView | undefined {
    const run = this.store.read('pipeline', pipeline)
    return run && this.failuresOf(run).find((item) => item.spec.title === title)
  }

  /** Start an investigation in the background and return its identifier at once. */
  investigate(id: string): string {
    if (!this.allowed)
      throw new Refusal('A investigação usa o Claude real. Abra o painel com AXIOM_AGENTS=1.')
    const failure = this.failure(id)
    if (!failure) throw new Refusal(this.absence(id))
    const { version } = failure.run
    if (version !== labVersion)
      throw new Refusal(
        `A falha é da versão ${version} do produto, e o laboratório usa a ${labVersion}. Rode os testes de novo.`,
      )
    const current = failure.investigation
    if (current && !over(current)) return current.id
    const number = this.store.next('investigation')
    const { investigation: _, ...record } = failure
    const view = emptyView('F-' + number, record)
    this.store.save('investigation', number, view)
    const controller = new AbortController()
    this.running.set(view.id, controller)
    this.enqueue(() => this.conduct(number, view, controller))
    return view.id
  }
  cancel(id: string) {
    const controller = this.running.get(id)
    if (!controller) throw new Refusal('Esta investigação já terminou.')
    controller.abort()
  }
  /** A person read the result. Repeating it keeps the first time. */
  review(id: string) {
    const view = this.investigation(id)
    if (!view || !over(view))
      throw new Refusal('Só uma investigação encerrada pode ser marcada como revisada.')
    if (view.readAt) return
    const readAt = new Date().toISOString()
    this.store.save('investigation', Number(id.slice(2)), { ...view, readAt })
  }
  investigation(id: string): InvestigationView | undefined {
    return this.store.read('investigation', Number(/^F-(\d{1,9})$/.exec(id)?.[1] ?? 0))
  }
  /** The newest page, followed by whatever is still in progress and no longer fits in it. */
  investigations(): InvestigationView[] {
    const page = this.store.list('investigation')
    const shown = new Set(page.map((view) => view.id))
    const older = [...this.running.keys()].filter((id) => !shown.has(id)).reverse()
    return [...page, ...older.flatMap((id) => this.investigation(id) ?? [])]
  }
  /** Screenshot by its digest. A changed file is not returned. */
  evidence(id: string) {
    return this.store.evidence(id)
  }

  busy() {
    return this.waiting > 0
  }
  async idle() {
    while (this.waiting > 0) await this.tail
  }
  close(): Promise<void> {
    this.closing ??= this.shutdown()
    return this.closing
  }

  private async shutdown() {
    this.ending.abort()
    for (const controller of this.running.values()) controller.abort()
    try {
      await this.tail
    } finally {
      // The store goes last, because it holds the reservation of the folder.
      this.laboratory.close()
      this.store.close()
    }
  }
  /** Why a failure cannot be investigated. The current test never stands for the original one. */
  private absence(id: string) {
    const run = this.runOf(id)
    const lost = run?.tests.some(
      (test) => test.status === 'failed' && `${run.id}-${test.spec}` === id && !specOf(run, test),
    )
    return lost
      ? 'O teste mudou, e a especificação usada nesta execução não foi guardada. Rode os testes de novo.'
      : 'Falha não encontrada. Atualize a página.'
  }
  /** Run of a failure, by the number at the start of its identifier. */
  private runOf(id: string) {
    return this.store.read('pipeline', Number(/^(\d{1,9})-/.exec(id)?.[1] ?? 0))
  }
  /**
   * What was in progress when the panel stopped has no result, and nothing repeats it. An older
   * record gets the specifications it used while the current suite can still prove them.
   */
  private recover() {
    const ended = new Date().toISOString()
    for (const run of this.store.every('pipeline')) {
      const known = completed(run, this.specs) ?? run
      const next =
        run.status === 'running' ? { ...known, status: 'canceled' as const, ended } : known
      if (next !== run) this.store.save('pipeline', run.id, next)
    }
    for (const view of this.store.every('investigation')) {
      if (over(view)) continue
      const problem =
        'O painel foi encerrado durante a investigação. O que já foi provado continua.'
      const stopped = { ...view, status: 'interrupted' as const, problem, ended }
      this.store.save('investigation', Number(view.id.slice(2)), stopped)
    }
  }
  private enqueue(work: () => Promise<void>) {
    this.waiting++
    this.tail = this.tail.then(work).finally(() => {
      this.waiting--
    })
  }
  private schedule(screen: ScreenRevision) {
    const id = this.store.next('pipeline')
    const started = new Date().toISOString()
    const empty = { version: labVersion, ended: '', tests: [], browser: '' }
    const specs = this.specs
    const run: PipelineRecord = { id, screen, status: 'running', started, suite: specs, ...empty }
    this.store.save('pipeline', id, run)
    this.enqueue(() => this.runSuite(run, specs))
    return id
  }
  private async runSuite(run: PipelineRecord, specs: TestSpec[]) {
    run.started = new Date().toISOString()
    try {
      await this.withBrowser(this.ending.signal, async (browser) => {
        run.browser = typeof browser === 'string' ? browser : 'Chromium ' + browser.version()
        for (const spec of specs) {
          run.tests.push(await this.test(browser, { spec, screen: run.screen, round: 0 }))
          this.store.save('pipeline', run.id, run)
        }
      })
      run.status = run.tests.some((test) => test.status === 'failed') ? 'failed' : 'success'
    } catch {
      run.status = 'canceled'
    }
    run.ended = new Date().toISOString()
    this.store.save('pipeline', run.id, run)
  }
  /** A browser that does not open is a result of the environment, recorded like any other. */
  private async withBrowser(
    signal: AbortSignal,
    work: (browser: Browser | string) => Promise<void>,
  ) {
    signal.throwIfAborted()
    const browser = await this.open().catch(() => 'Nenhum navegador abriu neste computador.')
    try {
      await work(browser)
    } finally {
      if (typeof browser !== 'string') await browser.close()
    }
  }
  private test(
    browser: Browser | string,
    request: Parameters<typeof runTest>[2],
    signal = this.ending.signal,
  ): Promise<TestRun> {
    if (typeof browser === 'string') return Promise.resolve(blockedRun(request, browser))
    const keep = (mime: string, body: Buffer) => this.store.keep(mime, body)
    const { laboratory, patience } = this
    return runTest(browser, { laboratory, keep, patience, signal }, request)
  }
  private async conduct(number: number, view: InvestigationView, controller: AbortController) {
    const { signal } = controller
    const save = () => this.store.save('investigation', number, view)
    try {
      signal.throwIfAborted()
      view.status = 'running'
      save()
      await this.withBrowser(signal, (browser) =>
        investigate(view, {
          agent: this.agent,
          run: (request) => this.test(browser, request, signal),
          original: () => {
            const spec = this.failure(view.failure.id)?.spec
            return spec ? digestOf(spec) : ''
          },
          save,
          signal,
        }),
      )
      view.status = 'done'
    } catch (error) {
      const closed = this.ending.signal.aborted
      view.status = closed ? 'interrupted' : signal.aborted ? 'cancelled' : 'failed'
      if (view.status === 'failed') view.problem = reasonOf(error)
    } finally {
      this.running.delete(view.id)
      view.ended = new Date().toISOString()
      save()
    }
  }
  private failuresOf(run: PipelineRecord): FailureView[] {
    return run.tests.flatMap((test) => {
      const spec = specOf(run, test)
      if (test.status !== 'failed' || !spec) return []
      const id = `${run.id}-${test.spec}`
      const newest = this.store.investigationOf(id)
      const investigation = newest && {
        id: newest.id,
        status: newest.status,
        cause: newest.conclusion?.cause,
      }
      return [{ ...this.record(run, test), id, spec, investigation }]
    })
  }
  private record(run: PipelineRecord, test: TestRun): Omit<FailureRecord, 'id' | 'spec'> {
    // The page starts at this run, so an old failure keeps the results from before it.
    const history = this.store.list('pipeline', run.id).flatMap((item) =>
      item.tests
        // A result of another specification says nothing about this one.
        .filter((other) => other.spec === test.spec && other.digest === test.digest)
        .map(({ status, started }) => ({
          pipeline: item.id,
          screen: item.screen,
          status,
          time: started,
        })),
    )
    return { project, pipeline: run.id, job: testJob(run.id), run: test, history }
  }
}

function emptyView(id: string, failure: FailureRecord): InvestigationView {
  return {
    id,
    failure,
    status: 'queued',
    phase: 'evidence',
    created: new Date().toISOString(),
    ended: '',
    problem: '',
    answers: [],
    hypothesis: undefined,
    checks: [],
    diagnosis: undefined,
    correction: undefined,
    conclusion: undefined,
    events: [],
  }
}

/** Open the failure laboratory of Mercado Demo. Nothing runs until someone asks for it. */
export const openFailureLab = (options: FailureLabOptions) => new FailureLab(options)
