import type { Advisor } from '../advisor.js'
import type { ProofRun } from '../proofs/model.js'
import { type BeginCapture, ProofRecorder } from '../proofs/recorder.js'
import { ProofVault } from '../proofs/vault.js'
import type { MissionAgents } from './agent-model.js'
import { installFix, receiveTickets, retestAttempt, startAttempt } from './commands.js'
import {
  answerQuestion,
  cancelAttempt,
  type Desk,
  dropSession,
  guideAttempt,
  markRead,
  pauseAttempt,
  raiseEffort,
  resumeAttempt,
} from './controls.js'
import type {
  AgentClient,
  AttemptSummary,
  AttemptView,
  BaseName,
  Catalog,
  Destination,
  Installation,
  Laboratory,
  MissionReads,
  Publication,
  PublicationKind,
  Team,
  TicketView,
} from './model.js'
import {
  approvePublication,
  checkPublication,
  editPublication,
  findPublication,
} from './publications.js'
import { Queue } from './queue.js'
import { Store } from './store.js'
import {
  allAttempts,
  type Attempt,
  attemptsOf,
  findArrival,
  findAttempt,
  isLive,
  newestArrivals,
  patchAttempt,
} from './store-attempts.js'
import { interruptAdvice, recordedDigest } from './store-records.js'
import { attemptView, summaryOf, ticketSpec, ticketView } from './views.js'
import { applyWish, log, type Ports } from './worker-context.js'

export interface MissionOptions {
  /** Folder of `missions.db`. */
  folder: string
  catalog: Catalog
  laboratory: Laboratory
  destination: Destination
  allowAssistant: boolean
  /** Pause between steps, in milliseconds. */
  delay: number
  advisor?: Advisor
  /** Real agents. Without them only the simulation may be started. */
  agents?: MissionAgents
  /** Keep evidence of every execution. Absent, nothing is recorded. */
  proofs?: ProofOptions
  clock?: () => number
}

export interface ProofOptions {
  /** Product that owns the vault. */
  product: string
  /** Opens the page of the product. Undefined keeps only the steps and records. */
  capture: BeginCapture | undefined
  impactProfile?: string | undefined
}

function openProofs(ports: Ports, folder: string, options: ProofOptions): ProofRecorder {
  const { clock, laboratory, store } = ports
  const { product, capture, impactProfile } = options
  const recorded = (run: ProofRun) => recordedDigest(store, run)
  const vault = new ProofVault({ folder, product, clock, recorded })
  return new ProofRecorder({ vault, laboratory, clock, capture, impactProfile })
}

function recoverAttempt(ports: Ports, attempt: Attempt): void {
  if (!isLive(attempt.status)) return
  interruptAdvice(ports.store, attempt.id)
  const interrupted = attempt.status === 'running' || attempt.status === 'recovering'
  if (interrupted) {
    patchAttempt(ports.store, attempt.id, {
      session: attempt.session + 1,
      status: 'queued',
      waitingFor: 'slot',
    })
    const text = 'O painel foi reiniciado. A execução continua do último registro.'
    log(ports, attempt, 'Motor', text)
  }
  if (attempt.wish !== '') applyWish(ports, attempt, attempt.wish)
}

/** Nothing that was in progress when the panel stopped is taken for granted. */
function recover(ports: Ports): void {
  ports.store.transaction(() => {
    for (const attempt of allAttempts(ports.store)) recoverAttempt(ports, attempt)
    ports.store.run("UPDATE publications SET state='uncertain' WHERE state='sending'")
  })
}

/** The durable mission engine of the Mercado Demo investigation centre. */
export class Missions implements MissionReads {
  readonly catalog: Catalog
  readonly allowAssistant: boolean
  readonly realAgents?: Pick<MissionAgents, 'limitUsd'>
  private readonly ports: Ports
  private readonly queue: Queue
  private readonly desk: Desk
  private closing: Promise<void> | undefined

  constructor(options: MissionOptions) {
    this.catalog = options.catalog
    this.allowAssistant = options.allowAssistant
    const agents = options.allowAssistant ? options.agents : undefined
    if (agents) this.realAgents = { limitUsd: agents.limitUsd }
    this.ports = {
      store: new Store(options.folder),
      catalog: options.catalog,
      laboratory: options.laboratory,
      destination: options.destination,
      advisor: options.advisor,
      clock: options.clock ?? Date.now,
      delay: options.delay,
      allowAssistant: options.allowAssistant,
      agents,
    }
    this.queue = new Queue(this.ports)
    this.desk = { ports: this.ports, queue: this.queue }
    try {
      if (options.proofs) this.ports.proofs = openProofs(this.ports, options.folder, options.proofs)
      recover(this.ports)
    } catch (error) {
      this.ports.proofs?.vault.close()
      this.ports.store.close()
      throw error
    }
    this.queue.pump()
  }

  /** Evidence of the executions. Undefined when the capability is off. */
  get proofs(): ProofVault | undefined {
    return this.ports.proofs?.vault
  }

  receive(what: 'one' | 'batch'): TicketView[] {
    return receiveTickets(this.ports, what).map((arrival) => ticketView(this.ports, arrival))
  }

  start(ticketId: string, expected: number, team: Team): string {
    const id = startAttempt(this.ports, ticketId, expected, team)
    this.queue.pump()
    return id
  }

  startAll(team: Team): string[] {
    return newestArrivals(this.ports.store)
      .filter((arrival) => attemptsOf(this.ports.store, arrival.id).length === 0)
      .map((arrival) => this.start(arrival.id, 1, team))
  }

  pause(id: string): void {
    pauseAttempt(this.desk, id)
    this.queue.pump()
  }

  resume(id: string): void {
    resumeAttempt(this.desk, id)
    this.queue.pump()
  }

  cancel(id: string): void {
    cancelAttempt(this.desk, id)
    this.queue.pump()
  }

  /** Rehearse a crash of the executor. */
  drop(id: string): void {
    dropSession(this.desk, id)
  }

  guide(id: string, text: string): void {
    guideAttempt(this.desk, id, text)
  }

  answer(id: string, decision: 'keep' | 'decide'): void {
    answerQuestion(this.desk, id, decision)
  }

  raise(id: string, reviewer: AgentClient): void {
    raiseEffort(this.desk, id, reviewer)
    this.queue.pump()
  }

  /** Record that a person read the result of an attempt that ended. */
  read(id: string): void {
    markRead(this.desk, id)
  }

  edit(publication: string, text: string): Publication {
    return editPublication(this.ports, publication, text)
  }

  approve(publication: string, digest: string, loseAnswer: boolean): Publication {
    return approvePublication(this.ports, publication, digest, loseAnswer)
  }

  check(publication: string): Publication {
    return checkPublication(this.ports, publication)
  }

  install(attempt: string): Installation {
    return installFix(this.ports, attempt)
  }

  retest(attempt: string, expected: number): string {
    const id = retestAttempt(this.ports, attempt, expected)
    this.queue.pump()
    return id
  }

  tickets(): TicketView[] {
    return newestArrivals(this.ports.store).map((arrival) => ticketView(this.ports, arrival))
  }

  /** The received text only. Even legacy note links never need to load an investigation. */
  originalTicket(id: string) {
    const { store } = this.ports
    const source = store.get('SELECT ticket FROM attempts WHERE id=?', id)
    const arrival = findArrival(store, source ? String(source.ticket) : id)
    return arrival && { id: arrival.id, spec: ticketSpec(this.ports, arrival.number) }
  }

  /** Editorial work starts from the source, independently of test history. */
  originals() {
    return newestArrivals(this.ports.store).map(({ id, number }) => ({
      id,
      spec: ticketSpec(this.ports, number),
    }))
  }

  ticket(id: string): TicketView | undefined {
    const arrival = findArrival(this.ports.store, id)
    return arrival && ticketView(this.ports, arrival)
  }

  attempts(): AttemptSummary[] {
    return allAttempts(this.ports.store)
      .reverse()
      .map((attempt) => summaryOf(this.ports, attempt))
  }

  attempt(id: string): AttemptView | undefined {
    const attempt = findAttempt(this.ports.store, id)
    return attempt && attemptView(this.ports, attempt, this.queue.current(id))
  }

  publication(attempt: string, kind: PublicationKind): Publication | undefined {
    return findPublication(this.ports, attempt, kind)
  }

  installation(base: BaseName): Installation {
    return this.ports.laboratory.installation(base)
  }

  busy(): boolean {
    return allAttempts(this.ports.store).some(
      (entry) => isLive(entry.status) && entry.status !== 'paused',
    )
  }

  /** Resolve when nothing is running or queued. */
  idle(): Promise<void> {
    return this.queue.idle()
  }

  /** Stop the workers at a safe point and release the databases. Safe to call twice. */
  close(): Promise<void> {
    this.closing ??= this.shutdown()
    return this.closing
  }

  private async shutdown(): Promise<void> {
    await this.queue.close()
    this.ports.proofs?.vault.close()
    this.ports.store.close()
    this.ports.laboratory.close()
    this.ports.destination.close()
  }
}
