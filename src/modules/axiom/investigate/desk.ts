/*
 * The investigations of one registered product: start, follow, cancel and read again. One works at
 * a time in this computer, whatever the product, because each one brings a whole system up. There
 * is no limit of time, cost or actions: it ends with the opinion or when a person cancels it.
 */
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { readProductKnowledge } from '../knowledge-link.js'
import { knowledgeFiles } from '../knowledge-text.js'
import { Refusal } from '../missions/model.js'
import type { Product } from '../products.js'
import type { Workspace } from '../workspace.js'
import { ticketText } from '../zoho/ticket-text.js'
import {
  DeskFiles,
  type DeskRecord,
  type DeskState,
  type DeskTicket,
  type TicketPicture,
} from './desk-files.js'
import { investigate, type OldTicket } from './investigate.js'
import { loadRecipe, recipeFolder } from './recipe.js'
import { pendingOf, type Report, verdictName } from './report.js'
import { pastText } from './report-text.js'

export interface DeskOptions {
  /** The real investigation by default. Tests inject one that follows a script. */
  investigate?: typeof investigate
}
export interface Order {
  request: string
  ticket?: DeskTicket | undefined
  /** Pictures of the ticket that were already read in the panel. */
  pictures?: readonly TicketPicture[]
  /** Every product of this computer. Their folders never hold the knowledge of another one. */
  products?: readonly Product[]
}
interface Job {
  record: DeskRecord
  tickets: OldTicket[]
  controller: AbortController
  done?: Promise<void>
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

let line = Promise.resolve()
/** Wait for the investigations that were asked before, of any product. */
function inLine(work: () => Promise<void>) {
  // Each job writes its own end. A disk that refuses to write must not stop the next ones.
  line = line.then(work).catch((error: unknown) => {
    console.error('AXIOM · Investigação sem registro do fim. ' + reasonOf(error))
  })
  return line
}

/** Whether another AXIOM of this computer, which is still open, asked for this one. */
function elsewhere({ owner }: DeskRecord) {
  if (owner === undefined || owner === process.pid) return false
  try {
    return process.kill(owner, 0)
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM'
  }
}

const now = () => new Date().toISOString()
const unfinished = new Set<DeskState>(['waiting', 'running', 'stopping'])

export class Investigations {
  private readonly home: string
  private readonly files: DeskFiles
  private readonly run: typeof investigate
  private readonly live = new Map<string, Job>()
  private closing = false
  private tidying = Promise.resolve()

  constructor(
    private readonly space: Workspace,
    folder: string,
    private readonly product: string,
    options: DeskOptions = {},
  ) {
    this.home = resolve(folder)
    this.files = new DeskFiles(join(this.home, 'investigacoes', product))
    this.run = options.investigate ?? investigate
  }

  /** What this product still needs, in words for a person. Empty means ready to investigate. */
  missing(): string[] {
    const allowed = this.space.options.allowAssistant
    return [
      this.recipeProblem(),
      this.sources().length
        ? ''
        : 'Falta a pasta do código. Em Repositórios, informe onde fica o código do produto neste computador.',
      allowed
        ? ''
        : 'Falta liberar a IA. Abra o painel com AXIOM_AGENTS=1 para a AXIOM usar o Claude deste computador.',
    ].filter(Boolean)
  }
  private recipeProblem() {
    try {
      if (loadRecipe(recipeFolder(this.home, this.product))) return ''
      return `Falta a receita deste produto. Ela ensina a AXIOM a subir o sistema, criar dados de teste e entrar com cada pessoa. É feita uma vez só e fica na pasta receitas/${this.product} da AXIOM.`
    } catch (error) {
      return `A receita deste produto tem um erro. ${reasonOf(error)}`
    }
  }
  /** Repositories of the product in this computer. The ones of the tests are not the product. */
  private sources() {
    const repositories = this.space.product?.repositories ?? []
    return repositories
      .filter(({ role, folder }) => role === 'product' && folder && existsSync(folder))
      .map(({ name, folder }) => ({ name, folder }))
  }
  /**
   * Tickets of the same queue that were already read, and what AXIOM proved in earlier ones. The one
   * under investigation stays out, so that an old opinion about it does not answer for the new one.
   */
  private tickets(own: string | undefined): OldTicket[] {
    const { queue } = this.space
    const read = (queue?.reading?.tickets ?? []).flatMap(({ id }) => {
      const details = id === own ? undefined : queue?.detail(id).details
      return details ? [{ code: details.code, text: ticketText(details) }] : []
    })
    const past = this.files.list().flatMap(({ id, ticket, outcome }) => {
      if (!outcome?.defects || (own && ticket?.id === own)) return []
      const report = this.files.report(id)
      const text = report && pastText(report)
      return text ? [{ code: `AXIOM-${id}`, text }] : []
    })
    return [...read, ...past]
  }

  /** Begin, or wait in line, and return the identifier. The same request twice is only one. */
  start({ request, ticket, pictures = [], products = [] }: Order): string {
    const text = request.replaceAll('\r\n', '\n').trim()
    if (!text) throw new Refusal('Escreva o que você quer investigar.')
    const [missing] = this.missing()
    if (missing) throw new Refusal(missing)
    const same = [...this.live.values()].find(
      ({ record, controller }) =>
        !controller.signal.aborted && record.request === text && record.ticket?.id === ticket?.id,
    )
    if (same) return same.record.id
    this.tidy()
    const id = this.files.create()
    const record: DeskRecord = {
      id,
      request: text,
      ...(ticket && { ticket }),
      state: 'waiting',
      askedAt: now(),
      owner: process.pid,
    }
    this.files.save(record)
    this.bringKnowledge(id, products)
    if (pictures.length) this.files.keepPictures(id, pictures)
    const controller = new AbortController()
    const job: Job = { record, tickets: this.tickets(ticket?.id), controller }
    this.live.set(id, job)
    job.done = inLine(() => this.work(job))
    return id
  }
  /** A whole copy of the product may be left behind by an AXIOM that died in the middle. */
  private tidy() {
    const left = this.files
      .list()
      .filter((it) => !this.live.has(it.id) && !elsewhere(it))
      .filter((it) => unfinished.has(it.state) || this.files.hasCopies(it.id))
    this.tidying = this.tidying.then(async () => {
      for (const record of left) await this.leave(record)
    })
  }
  /** A file that another program still holds waits for the next time. It never stops a new one. */
  private async leave(record: DeskRecord) {
    try {
      await this.files.tidy(record.id)
      if (unfinished.has(record.state)) this.files.save({ ...record, state: 'interrupted' })
    } catch (error) {
      console.error('AXIOM · Sobrou a cópia de uma investigação interrompida. ' + reasonOf(error))
    }
  }
  private bringKnowledge(id: string, products: readonly Product[]) {
    const reading = readProductKnowledge(this.space, products)
    if (reading.state === 'ready') this.files.keepKnowledge(id, knowledgeFiles(reading.model))
    if (reading.state === 'failed')
      this.files.note(id, 'O Acervo deste produto não pôde ser lido. A investigação segue sem ele.')
  }

  private change(job: Job, change: Partial<DeskRecord>) {
    job.record = { ...job.record, ...change }
    this.files.save(job.record)
  }
  private async work(job: Job) {
    const { controller, record } = job
    // Whoever cancelled it in line already wrote the end.
    if (controller.signal.aborted) return
    this.change(job, { state: 'running', startedAt: now() })
    try {
      const report = await this.run(this.orderOf(job), {
        signal: controller.signal,
        onProgress: (text) => this.files.note(record.id, text),
      })
      this.finish(job, controller.signal.aborted ? undefined : report)
    } catch (error) {
      if (controller.signal.aborted) this.finish(job, undefined)
      else this.change(job, { state: 'failed', problem: reasonOf(error), endedAt: now() })
    } finally {
      this.live.delete(record.id)
    }
  }
  private orderOf({ record, tickets }: Job) {
    const knowledge = this.files.knowledge(record.id)
    const pictures = this.files.pictures(record.id)
    return {
      product: this.product,
      request: record.request,
      kind: record.ticket ? ('chamado' as const) : undefined,
      sources: this.sources(),
      recipe: recipeFolder(this.home, this.product),
      knowledge: existsSync(knowledge) ? knowledge : undefined,
      tickets,
      pictures: existsSync(pictures) ? pictures : undefined,
      saved: join(this.home, 'testes-guardados', this.product),
      output: this.files.output(record.id),
    }
  }
  private finish(job: Job, report: Report | undefined) {
    if (!report)
      return this.change(job, {
        state: this.closing ? 'interrupted' : 'cancelled',
        endedAt: now(),
      })
    const { verdict, summary, defects } = report
    return this.change(job, {
      state: 'done',
      endedAt: now(),
      outcome: {
        verdict,
        name: verdictName(report),
        summary,
        defects: defects.length,
        cautions: pendingOf(report),
      },
    })
  }

  /** Whether this one, or any one, is working or waiting in line. */
  working(id?: string | null) {
    return id ? this.live.has(id) : this.live.size > 0
  }
  /** An unfinished record without a job belongs to an AXIOM that was closed in the middle. */
  private current(record: DeskRecord): DeskRecord {
    if (!unfinished.has(record.state)) return record
    const job = this.live.get(record.id)
    if (!job) return elsewhere(record) ? record : { ...record, state: 'interrupted' }
    return job.controller.signal.aborted ? { ...record, state: 'stopping' } : record
  }
  /** Every investigation of this product, newest first. */
  list(): DeskRecord[] {
    return this.files.list().map((record) => this.current(record))
  }
  /** One investigation with its progress and, when it ended, the opinion. */
  read(id: string) {
    const saved = this.files.read(id)
    if (!saved) return undefined
    const record = this.current(saved)
    return {
      record,
      progress: this.files.progress(id),
      report: record.state === 'done' ? this.files.report(id) : undefined,
    }
  }
  /** Picture or video of the evidence, or undefined. */
  file(id: string, path: string) {
    return this.files.media(id, path)
  }
  /** Stop one that is working or waiting. False when there is nothing to stop. */
  cancel(id: string) {
    const job = this.live.get(id)
    if (!job || job.controller.signal.aborted) return false
    job.controller.abort()
    if (job.record.state !== 'waiting') return true
    this.finish(job, undefined)
    this.live.delete(id)
    return true
  }
  /** Stop everything and wait for the product that was up to come down. */
  async close() {
    this.closing = true
    const jobs = [...this.live.entries()]
    for (const [id] of jobs) this.cancel(id)
    await Promise.all([this.tidying, ...jobs.map(([, { done }]) => done)])
  }
}
