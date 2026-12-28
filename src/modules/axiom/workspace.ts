import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

import type { TicketEvidence } from '../../context/evidence-types.js'
import { advise } from './advisor.js'
import { type Analysis, analyze, type Stage, verdict } from './analysis.js'
import type { Agent } from './claude-agent.js'
import type { Profile, Scope } from './config.js'
import { Coverage, type CoverageOptions } from './coverage/engine.js'
import { Details, isOpen } from './details.js'
import type { FailureLab } from './failure-lab/lab.js'
import { GitHub } from './github.js'
import type { Gate, Guard } from './guard.js'
import { Inbox, scopeOf, ticketOf } from './inbox.js'
import { Journal } from './journal.js'
import { examples, exampleSource, type Snapshot } from './lab.js'
import type { Missions } from './missions/engine.js'
import { type Observation, verify } from './probes.js'
import type { Product } from './products.js'
import { ReleaseNoteStore } from './release-note-store.js'
import { fullReading, type Pipeline, syncSources } from './sources.js'
import { runSuite } from './suite.js'
import { boardStore } from './zoho/board-store.js'
import { Gallery } from './zoho/gallery.js'
import { type ZohoLink, zohoLink } from './zoho/link.js'
import { QaQueue } from './zoho/qa-queue.js'
import { zohoVault } from './zoho/vault.js'

interface Session {
  id: string
  paused: boolean
  /** The test plan waits for the operator before anything runs. */
  waiting: boolean
  controller: AbortController
}
/** One run. The optional parts belong to the checks of a real ticket of the queue. */
export interface Job {
  ticket: TicketEvidence
  scope: Scope
  client: 'local' | 'claude' | 'codex'
  /** Identifies the input, so that a later change does not inherit this result. */
  signature: string
  /** Replaces the standard reading of the lab. */
  observe?: (signal: AbortSignal) => Promise<Observation[]>
  /** The run may read only part of the catalog, so its review covers what was read. */
  sampled?: boolean
  /** Last change of a stage before it is recorded. */
  complete?: (stage: Stage, index: number) => Stage
  /** State recorded for a verdict, when it is not the verdict itself. */
  outcome?: (result: Observation['status']) => string
}
export interface Options {
  folder: string
  demo: boolean
  allowAssistant: boolean
  delay: number
  advisor?: typeof advise
  /** Agent of the investigations of real tickets. Production uses the restricted Claude Code. */
  agent?: Agent
  github?: GitHub
  /** One link per registered product. Tests inject a synthetic service. */
  linkFor?: (productId: string) => ZohoLink
  /** Only the fictional Mercado Demo has missions. The workspace closes them. */
  desk?: Missions
  /** Agents, browser and pace of the coverage map. Production uses the defaults. */
  coverage?: CoverageOptions
  /** Real runs of the synthetic automation of Mercado Demo. The workspace closes them. */
  failures?: FailureLab
}

const sameRun = (a: Pipeline) => (b: Pipeline) => a.project === b.project && a.id === b.id
/** A short reading only replaces the runs that it brought. The older ones stay known. */
const merged = (known: Pipeline[], read: Pipeline[]) => [
  ...read,
  ...known.filter((run) => !read.some(sameRun(run))),
]
/** The short reading of a project no longer touches what was known, so runs are missing. */
const skipped = (known: Pipeline[], read: Pipeline[]) =>
  [...new Set(read.map((run) => run.project))].some((project) => {
    const before = known.filter((run) => run.project === project)
    return before.length > 0 && !before.some((run) => read.some(sameRun(run)))
  })

function connection(options: Options, product?: Product) {
  if (!product || options.demo) return undefined
  if (options.linkFor) return options.linkFor(product.id)
  if (process.platform !== 'win32') return undefined
  return zohoLink(zohoVault(resolve(options.folder), product.id))
}

function annotations(index: number, data: Analysis) {
  if (index === 1 && data.advice) return ['Sugestão de IA · ' + data.advice]
  if (index === 4 && !data.version) return ['Aguardando versão. Nenhum teste foi disparado.']
  return []
}
function analysis(ticket: TicketEvidence, scope: Scope): Analysis {
  return {
    title: ticket.title,
    description: ticket.description ?? '',
    criteria: ticket.acceptanceCriteria,
    version: scope.version,
    changes: scope.changes,
    coverage: scope.coverage,
    scenarios: scope.tests ?? scope.probes.map((check) => check.name),
    advice: '',
    observations: [],
  }
}
async function checkpoint(session: Session, delay: number) {
  do {
    await wait(delay, undefined, { signal: session.controller.signal })
  } while (session.paused || session.waiting)
}
/** The queue only accepts the server's configured probes, never instructions from tickets. */
export class Workspace {
  readonly journal: Journal
  snapshot: Snapshot = { tickets: [], pipelines: [], gaps: [] }
  updated = ''
  active: Session | undefined
  private task: Promise<void> | undefined
  private syncing: Promise<void> | undefined
  /** Changes with the registration, so that a reading of the previous one is thrown away. */
  private generation = 0
  private readonly inbox: Inbox
  /** Release notes that a person asked for, one for each ticket of this product. */
  readonly notes: ReleaseNoteStore
  readonly details: Details
  private readonly github: GitHub
  readonly zoho: ZohoLink | undefined
  /** Tickets of the Zoho board chosen for this product. It exists together with the link. */
  readonly queue: QaQueue | undefined
  readonly gallery: Gallery | undefined
  /** Coverage map. Only a registered product has sources to read. */
  readonly coverage: Coverage | undefined
  /** No startup query for other registered products in single-product mode. */
  zohoPending = false
  /** When the pipelines were last read. It changes more often than `updated`. */
  readAt = 0
  private triedAt = 0
  private refreshing = false
  guards = new Map<string, Guard | string>()
  constructor(
    public profile: Profile,
    readonly options: Options,
    public product?: Product,
  ) {
    this.zoho = connection(options, product)
    if (this.zoho && product) {
      this.queue = new QaQueue(this.zoho, boardStore(resolve(options.folder), product.id))
      this.gallery = new Gallery(resolve(options.folder), product.id)
    }
    const { teamId, projectId, sprintId, host } = profile.sources.zoho
    const partition = product
      ? JSON.stringify(['product', product.id])
      : JSON.stringify([options.demo, profile.product, teamId, projectId, sprintId, host])
    this.journal = new Journal(options.folder, partition)
    this.inbox = new Inbox(options.folder, partition)
    // A Zoho item can move to a new sprint. Local SIM identifiers restart in each inbox.
    const noteScope = product
      ? partition
      : JSON.stringify([
          options.demo,
          profile.product,
          teamId,
          projectId,
          host ?? 'sprintsapi.zoho.com',
        ])
    this.notes = new ReleaseNoteStore(options.folder, noteScope, partition)
    if (product && !options.demo)
      this.coverage = new Coverage(this, resolve(options.folder), product.id, options.coverage)
    this.github = options.github ?? new GitHub()
    const example = options.demo ? exampleSource : this.github
    this.details = new Details(options.failures?.source ?? example)
  }
  /** Registered data changed. The history and the simulated tickets stay. */
  configure(product: Product, profile: Profile) {
    this.product = product
    this.profile = profile
    this.generation++
    const { projects } = profile.sources
    const pipelines = this.snapshot.pipelines.filter((run) => projects.includes(run.project))
    this.snapshot = { ...this.snapshot, pipelines }
  }
  /** Whoever asks during a reading waits for it, and always gets the current registration. */
  sync() {
    this.syncing ??= this.load().finally(() => {
      this.syncing = undefined
    })
    return this.syncing
  }
  private async load(): Promise<void> {
    const { generation } = this
    const [read] = await Promise.all([this.sources(), this.readZoho()])
    if (generation !== this.generation) return this.load()
    const arrivals = this.arrivals()
    this.snapshot = { ...read, tickets: [...arrivals.map(ticketOf), ...read.tickets] }
    this.zohoPending = false
    this.updated = new Date().toISOString()
    this.readAt = this.triedAt = Date.now()
  }
  /** The link is checked first, because the queue only reads through a valid one. */
  private async readZoho() {
    await this.zoho?.sync()
    await this.queue?.refresh()
  }
  /** The simulation has no connector. Its only pipelines are the ones that it really ran. */
  private async sources(): Promise<Snapshot> {
    const { desk, demo, failures } = this.options
    if (desk) return { tickets: [], pipelines: failures?.pipelines() ?? [], gaps: [] }
    const input = { ...this.profile.sources, limit: fullReading }
    return demo ? examples() : syncSources(input, this.github)
  }
  /** Read only the pipelines again, in the background, while someone looks at the panel. */
  refresh() {
    if (this.options.failures) return this.readFailures(this.options.failures)
    const wait = this.snapshot.pipelines.some(isOpen) ? 10_000 : 60_000
    const { github, projects } = this.profile.sources
    if (!github?.length || this.refreshing || Date.now() - this.triedAt < wait) return
    this.refreshing = true
    const { generation } = this
    this.triedAt = Date.now()
    void syncSources({ zoho: {}, ids: [], projects, github }, this.github)
      .then(({ pipelines, gaps }) => {
        if (generation !== this.generation) return
        // A failed reading keeps what was known; the age shown on screen tells the truth.
        const known = this.snapshot.pipelines
        this.snapshot = { ...this.snapshot, pipelines: merged(known, pipelines) }
        if (skipped(known, pipelines)) void this.sync()
        if (!gaps.length) this.readAt = Date.now()
      })
      .finally(() => {
        this.refreshing = false
      })
  }
  /** Local records, so every page reads them again. */
  private readFailures(failures: FailureLab) {
    this.snapshot = { ...this.snapshot, pipelines: failures.pipelines() }
    this.readAt = Date.now()
  }
  /** Current state of the lock in each local clone. A folder that cannot be read has a reason. */
  async readGuards(gate: Gate) {
    const folders = (this.product?.repositories ?? []).filter((item) => item.folder)
    this.guards = new Map(
      await Promise.all(
        folders.map(async ({ name, folder }): Promise<[string, Guard | string]> => [
          name,
          await gate.read(folder).catch((error: unknown) => String(error).replace('Error: ', '')),
        ]),
      ),
    )
  }
  /** Only the demonstration and GitHub projects have jobs and tests to read. */
  detailed(run: Pipeline) {
    return this.options.demo || !!this.profile.sources.github?.includes(run.project)
  }
  arrivals() {
    return this.inbox.list()
  }
  arrival(id: string) {
    return this.arrivals().find((item) => item.id === id)
  }
  /** Put a simulated ticket in the queue, as if it had just been received. */
  arrive(draft: Parameters<Inbox['add']>[0]) {
    const id = this.inbox.add(draft)
    const arrival = this.arrival(id)
    if (arrival)
      this.snapshot = {
        ...this.snapshot,
        tickets: [ticketOf(arrival), ...this.snapshot.tickets],
      }
    return id
  }
  finishTicket(id: string) {
    const running = this.active && this.journal.read(this.active.id)?.item
    return running !== id && this.inbox.close(id)
  }
  scope(id: string): Scope | undefined {
    const arrival = this.arrival(id)
    return arrival ? scopeOf(arrival) : this.profile.scopes.find((entry) => entry.id === id)
  }
  signature(ticket: TicketEvidence) {
    const scope = this.scope(ticket.id)
    return JSON.stringify([ticket, scope, this.options.demo ? 'demo' : this.profile.base])
  }
  status(id: string, stored: string) {
    if (this.active?.id !== id) return stored
    if (this.active.waiting) return 'waiting'
    return this.active.paused ? 'paused' : 'running'
  }
  control(id: string, op: string) {
    const session = this.active
    if (!session || session.id !== id) return false
    if (op === 'cancel') session.controller.abort()
    else if ((op === 'approve') !== session.waiting) return false
    else if (op === 'approve') session.waiting = false
    else session.paused = op === 'pause'
    return true
  }
  launch(item: string, client: string) {
    const ticket = this.snapshot.tickets.find((entry) => entry.id === item)
    const scope = this.scope(item)
    if (!ticket || !scope) return
    if (
      client !== 'local' &&
      (!this.options.allowAssistant || (client !== 'codex' && client !== 'claude'))
    )
      return
    return this.begin({ ticket, scope, client, signature: this.signature(ticket) })
  }
  /** Start one run. There is only one at a time, and never during a reading of the sources. */
  begin(job: Job) {
    if (this.active || this.syncing) return
    const { ticket, client, signature } = job
    const id = this.journal.start(ticket.id, ticket.title, client, signature)
    const session = { id, paused: false, waiting: false, controller: new AbortController() }
    this.active = session
    this.task = this.execute(session, job)
      .catch(() =>
        this.journal.finish(id, session.controller.signal.aborted ? 'cancelled' : 'error'),
      )
      .finally(() => {
        this.active = undefined
      })
    return id
  }
  private async inspect(client: 'claude' | 'codex', data: Analysis, signal: AbortSignal) {
    const { title, description, criteria, changes } = data
    return (this.options.advisor ?? advise)(
      client,
      JSON.stringify({ title, description, criteria, changes }),
      signal,
    )
  }
  private observe(scope: Scope, signal: AbortSignal) {
    const { tests } = scope
    if (!tests) return verify(this.profile.base, scope.probes, signal)
    const repository = this.product?.repositories.find(
      (item) => item.role === 'tests' && item.folder,
    )
    const folder = repository?.folder ?? ''
    return runSuite({ folder, base: this.profile.base, tests, signal })
  }
  /** The two stages that bring something from outside: the suggestion and the observations. */
  private async gather(job: Job, data: Analysis, index: number, signal: AbortSignal) {
    const { client, scope } = job
    // A job with its own reading also decides what an agent receives. Its ticket is never sent.
    if (index === 1 && client !== 'local' && !job.observe) {
      data.advice = await this.inspect(client, data, signal)
    }
    if (index === 4 && scope.version) {
      data.observations = await (job.observe?.(signal) ?? this.observe(scope, signal))
      if (job.sampled && data.observations.length)
        data.scenarios = data.observations.map(({ name }) => name)
    }
  }
  private async execute(session: Session, job: Job) {
    const { id, controller } = session
    const { signal } = controller
    const { scope } = job
    const data = analysis(job.ticket, scope)
    for (let index = 0; index < 8; index++) {
      if (index === 4 && scope.tests?.length && scope.version) session.waiting = true
      await checkpoint(session, this.options.delay)
      await this.gather(job, data, index, signal)
      signal.throwIfAborted()
      const stage = analyze(data)[index]
      if (!stage) throw new Error('Missing analysis stage')
      stage.lines.push(...annotations(index, data))
      this.journal.append(id, job.complete?.(stage, index) ?? stage, index)
    }
    const result = verdict(data)
    this.journal.finish(id, job.outcome?.(result) ?? result)
  }
  async close() {
    await this.gallery?.close()
    await this.coverage?.close()
    this.active?.controller.abort()
    await this.task
    await this.options.desk?.close()
    await this.options.failures?.close()
    this.inbox.dispose()
    this.notes.dispose()
    this.journal.close()
  }
}
