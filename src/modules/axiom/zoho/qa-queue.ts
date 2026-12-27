import type { Board, BoardReading, BoardTicket, TicketDetails } from './board-model.js'
import {
  chooseProject,
  chooseTeam,
  type Preview,
  previewColumns,
  type Setup,
  startSetup,
} from './board-setup.js'
import type { BoardStore } from './board-store.js'
import { failure, safeFailure } from './link-failure.js'
import type { ZohoLink } from './link-model.js'
import { readDetails } from './sprints-details.js'
import { readBoard } from './sprints-reader.js'

/** Age that makes the panel read the queue again on its own. */
const queueAge = 5 * 60_000
const detailAge = 10 * 60_000
/** Smallest distance between two readings asked by the person. */
const manualAge = 10_000
/** Rest after a failure, so that an open page never insists. */
const restAge = 60_000
const limitedAge = 5 * 60_000
const maxDetails = 40

interface DetailEntry {
  details?: TicketDetails
  problem?: string
  triedAt: number
  reading?: Promise<void> | undefined
}
/** How long an attempt is still good, whether it worked or not. */
function waitOf({ problem }: DetailEntry, again: boolean) {
  if (again) return manualAge
  return problem ? restAge : detailAge
}
export interface DetailView {
  details?: TicketDetails | undefined
  problem?: string | undefined
  busy: boolean
}

/**
 * Queue of one product, read from the columns that a person chose. Tickets stay in memory, and a
 * failed reading keeps the previous one together with its age.
 */
export class QaQueue {
  readonly #link: ZohoLink
  readonly #store: BoardStore
  readonly #now: () => number
  #board: Board | undefined
  #reading: Preview['reading'] | undefined
  #problem = ''
  #setup: Setup | undefined
  #busy: Promise<void> | undefined
  #triedAt = 0
  #restUntil = 0
  /** Changes whenever the data stops being valid, so that a late answer is thrown away. */
  #generation = 0
  readonly #details = new Map<string, DetailEntry>()

  constructor(link: ZohoLink, store: BoardStore, now: () => number = Date.now) {
    this.#link = link
    this.#store = store
    this.#now = now
    try {
      this.#board = store.read()
    } catch (error) {
      this.#problem = safeFailure(error).message
    }
  }

  get board(): Board | undefined {
    return this.#board
  }
  get setup(): Setup | undefined {
    return this.#setup
  }
  /** Last complete answer. Undefined is different from an empty queue. */
  get reading(): BoardReading | undefined {
    return this.#reading
  }
  /** Why the last attempt failed, or empty. */
  get problem(): string {
    return this.#problem
  }
  get busy(): boolean {
    return this.#busy !== undefined
  }
  ticket(id: string): BoardTicket | undefined {
    return this.#reading?.tickets.find((ticket) => ticket.id === id)
  }

  /** Read the queue when it is old. Called by pages, so it never waits and never insists. */
  auto(): void {
    const age = this.#now() - this.#triedAt
    if (this.#board && this.#linked() && age >= queueAge) void this.refresh()
  }

  /** Read the queue now, unless it was read a moment ago. Never rejects. */
  refresh(): Promise<void> {
    const board = this.#board
    const now = this.#now()
    if (!board || !this.#linked()) return Promise.resolve()
    if (this.#busy) return this.#busy
    if (now < this.#restUntil || now - this.#triedAt < manualAge) return Promise.resolve()
    this.#triedAt = now
    const generation = this.#generation
    const work = readBoard(this.#link, board, this.#clock)
      .then(
        (reading) => {
          if (generation === this.#generation) this.#accept(reading)
        },
        (error: unknown) => {
          if (generation === this.#generation) this.#problem = this.#rest(error)
        },
      )
      .finally(() => {
        if (this.#busy === work) this.#busy = undefined
      })
    this.#busy = work
    return work
  }

  /** What is known about one ticket, without any request. */
  detail(id: string): DetailView {
    const entry = this.#details.get(id)
    return { details: entry?.details, problem: entry?.problem, busy: Boolean(entry?.reading) }
  }

  /** Read the description, comments and subitems when they are absent or old. Never rejects. */
  open(id: string, again = false): Promise<void> {
    const board = this.#board
    const ticket = this.ticket(id)
    if (!board || !ticket || !this.#linked()) return Promise.resolve()
    const known = this.#details.get(id)
    if (known?.reading) return known.reading
    const now = this.#now()
    if (now < this.#restUntil || (known && now - known.triedAt < waitOf(known, again)))
      return Promise.resolve()
    const entry: DetailEntry = { ...known, triedAt: now }
    this.#remember(id, entry)
    const reading = this.#readTicket(board, ticket, entry).finally(() => {
      entry.reading = undefined
    })
    entry.reading = reading
    return reading
  }

  /** Begin the choice of a board. The current one keeps working until another is saved. */
  async begin(): Promise<boolean> {
    return this.#advance(() => startSetup(this.#link))
  }
  /** Each step returns false when the page that sent it is old. */
  async team(id: string): Promise<boolean> {
    return this.#advance((setup) => setup && chooseTeam(this.#link, setup, id))
  }
  async project(choice: { project: string; item: string }): Promise<boolean> {
    return this.#advance((setup) => setup && chooseProject(this.#link, setup, choice))
  }
  async preview(choice: { backlog: string; active: string; workspace: string }): Promise<boolean> {
    return this.#advance((setup) => setup && previewColumns(this.#link, setup, choice, this.#clock))
  }
  /** Keep the previewed board. Its reading becomes the queue, with no new request. */
  save(confirmation: string): boolean {
    const setup = this.#setup
    if (setup?.step !== 'columns' || !setup.preview || setup.preview.confirmation !== confirmation)
      return false
    const { board, reading } = setup.preview
    this.#store.save(board)
    this.#invalidate()
    this.#board = board
    this.#triedAt = this.#now()
    this.#accept(reading)
    return true
  }
  cancel(): void {
    this.#setup = undefined
  }

  /** The link was made again, maybe by another account. The board stays and is read from zero. */
  renew(): void {
    this.#invalidate()
    void this.refresh()
  }

  /** Forget the tickets at once and then the saved board. */
  forget(): void {
    this.#invalidate()
    this.#board = undefined
    this.#store.clear()
  }

  readonly #clock = () => new Date(this.#now()).toISOString()

  #linked() {
    const { state } = this.#link.status()
    return state === 'connected' || state === 'unverified'
  }

  #invalidate() {
    this.#generation++
    this.#reading = undefined
    this.#setup = undefined
    this.#busy = undefined
    this.#problem = ''
    this.#triedAt = this.#restUntil = 0
    this.#details.clear()
  }

  #accept(reading: Preview['reading']) {
    // A changed card supersedes cached details, even if the detail request is still in flight.
    for (const ticket of reading.tickets) {
      const cached = this.#details.get(ticket.id)
      if (!cached) continue
      const previous = cached.details ?? this.ticket(ticket.id)
      if (!previous || changedTicket(previous, ticket)) this.#details.delete(ticket.id)
    }
    this.#reading = reading
    this.#problem = ''
  }

  /** Message of a failure. A service that is refusing or away is left alone for a while. */
  #rest(error: unknown) {
    const { message, effect } = safeFailure(error)
    const limited = message === failure('limited').message
    if (effect !== 'untouched') this.#restUntil = this.#now() + (limited ? limitedAge : manualAge)
    return message
  }

  async #readTicket(board: Board, ticket: BoardTicket, entry: DetailEntry) {
    const generation = this.#generation
    const { tickets = [], people = new Map<string, string>() } = this.#reading ?? {}
    const children = tickets.filter(({ parent }) => parent === ticket.id).map((it) => it.number)
    try {
      const wanted = { ticket, children, people }
      const details = await readDetails(this.#link, board, wanted, this.#clock)
      if (generation !== this.#generation) return
      entry.details = details
      delete entry.problem
    } catch (error) {
      if (generation === this.#generation) entry.problem = this.#rest(error)
    }
  }

  #remember(id: string, entry: DetailEntry) {
    this.#details.delete(id)
    this.#details.set(id, entry)
    for (const old of [...this.#details.keys()].slice(0, -maxDetails)) this.#details.delete(old)
  }

  /** A step that fails keeps the previous one, so the person can correct the choice. */
  async #advance(work: (setup: Setup | undefined) => Promise<Setup | undefined> | undefined) {
    const before = this.#setup
    const generation = this.#generation
    const next = await work(before)
    if (generation !== this.#generation || this.#setup !== before) return false
    if (!next) return false
    this.#setup = next
    return true
  }
}

function changedTicket(previous: TicketDetails | BoardTicket, card: BoardTicket) {
  return (
    previous.title !== card.title ||
    (card.type !== '' && previous.type !== card.type) ||
    previous.status.id !== card.status.id ||
    previous.parent !== card.parent ||
    JSON.stringify(previous.owners) !== JSON.stringify(card.owners)
  )
}
