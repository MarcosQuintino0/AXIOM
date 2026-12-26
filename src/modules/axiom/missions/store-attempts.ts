import { type AttemptStatus, type AttemptSummary, type Phase, phases, Refusal } from './model.js'
import type { Row, Store } from './store.js'
import { oneOf, readTeam } from './store-decode.js'

/** An attempt as stored, with the fields that only the engine reads. */
export interface Attempt extends Omit<AttemptSummary, 'title' | 'counts' | 'questionOpen'> {
  seq: number
  /** Only the worker of the current session may write. */
  session: number
  /** The lost answer was already rehearsed. */
  lost: number
  /** JSON of the impact, empty until analysed. */
  impact: string
  done: Phase[]
}

export type AttemptPatch = Partial<
  Omit<Attempt, 'seq' | 'id' | 'ticket' | 'number' | 'kind' | 'origin'>
>

const statuses: readonly AttemptStatus[] = [
  'queued',
  'running',
  'recovering',
  'paused',
  'ended',
  'cancelled',
  'error',
]

const reasons: readonly Attempt['reason'][] = [
  '',
  'environment-changed',
  'time-limit',
  'cancelled',
  'error',
  'agent-failed',
  'budget',
]

/** Whether the attempt may still change by itself or by a person. */
export const isLive = (status: AttemptStatus) =>
  status === 'queued' || status === 'running' || status === 'recovering' || status === 'paused'

function decode(row: Row): Attempt {
  const outcome = String(row.outcome)
  return {
    seq: Number(row.seq),
    id: String(row.id),
    ticket: String(row.ticket),
    number: Number(row.number),
    kind: oneOf(row.kind, ['investigation', 'retest']),
    origin: String(row.origin),
    ticketNumber: String(row.ticketNumber),
    version: String(row.version),
    base: oneOf(row.base, ['A', 'B']),
    generation: Number(row.generation),
    team: readTeam(String(row.team)),
    status: oneOf(row.status, statuses),
    wish: oneOf(row.wish, ['', 'pause', 'cancel']),
    phase: oneOf(row.phase, phases),
    outcome: outcome === '' ? undefined : oneOf(outcome, ['passed', 'failed', 'unknown'] as const),
    reason: oneOf(row.reason, reasons),
    waitingFor: oneOf(row.waiting, ['', 'slot', 'base']),
    usedMs: Number(row.usedMs),
    created: String(row.created),
    ended: String(row.ended),
    review: oneOf(row.review, ['none', 'pending', 'confirmed', 'diverged']),
    session: Number(row.session),
    lost: Number(row.lost),
    impact: String(row.impact),
    done: String(row.done)
      .split(',')
      .filter((entry) => entry !== '')
      .map((entry) => oneOf(entry, phases)),
  }
}

/** Find an attempt, or undefined when the ID is unknown. */
export function findAttempt(store: Store, id: string): Attempt | undefined {
  const row = store.get('SELECT * FROM attempts WHERE id=?', id)
  return row && decode(row)
}

/** Load an attempt that must exist. Throws `Refusal` otherwise. */
export function loadAttempt(store: Store, id: string): Attempt {
  const attempt = findAttempt(store, id)
  if (!attempt) throw new Refusal('Não encontrei essa tentativa.')
  return attempt
}

/** Every attempt, in order of creation. */
export const allAttempts = (store: Store): Attempt[] =>
  store.all('SELECT * FROM attempts ORDER BY seq').map(decode)

/** Attempts of one arrival, in order of creation. */
export const attemptsOf = (store: Store, ticket: string): Attempt[] =>
  store.all('SELECT * FROM attempts WHERE ticket=? ORDER BY number', ticket).map(decode)

const column = (name: string) => (name === 'waitingFor' ? 'waiting' : name)

function value(name: string, entry: unknown): string | number {
  if (name === 'team') return JSON.stringify(entry)
  if (name === 'done' && Array.isArray(entry)) return entry.join(',')
  if (typeof entry === 'number' || typeof entry === 'string') return entry
  return ''
}

/** Change some columns of one attempt. The names come from the type, never from input. */
export function patchAttempt(store: Store, id: string, patch: AttemptPatch): void {
  const entries = Object.entries(patch)
  const sets = entries.map(([name]) => `${column(name)}=?`).join(',')
  const values = entries.map(([name, entry]) => value(name, entry))
  store.run(`UPDATE attempts SET ${sets} WHERE id=?`, ...values, id)
}

/** Insert a queued attempt that has not started any phase. */
export function insertAttempt(
  store: Store,
  attempt: Pick<
    Attempt,
    | 'id'
    | 'ticket'
    | 'number'
    | 'kind'
    | 'origin'
    | 'ticketNumber'
    | 'version'
    | 'base'
    | 'generation'
    | 'team'
    | 'created'
    | 'review'
  >,
): void {
  store.run(
    `INSERT INTO attempts(id,ticket,number,kind,origin,ticketNumber,version,base,generation,team,
     status,wish,phase,outcome,reason,waiting,usedMs,created,ended,review,session,lost,impact,done)
     VALUES(?,?,?,?,?,?,?,?,?,?,'queued','','ticket','','','slot',0,?,'',?,1,0,'','')`,
    attempt.id,
    attempt.ticket,
    attempt.number,
    attempt.kind,
    attempt.origin,
    attempt.ticketNumber,
    attempt.version,
    attempt.base,
    attempt.generation,
    JSON.stringify(attempt.team),
    attempt.created,
    attempt.review,
  )
}

/** One arrival of a ticket. */
export interface Arrival {
  id: string
  number: string
  sequence: number
  received: string
}

const arrival = (row: Row): Arrival => ({
  id: String(row.id),
  number: String(row.number),
  sequence: Number(row.sequence),
  received: String(row.received),
})

/** The newest arrival of a ticket number. */
export function newestArrival(store: Store, number: string): Arrival | undefined {
  const row = store.get('SELECT * FROM tickets WHERE number=? ORDER BY sequence DESC', number)
  return row && arrival(row)
}

/** An arrival by its ID, or the newest one of a ticket number. */
export function findArrival(store: Store, id: string): Arrival | undefined {
  const row = store.get('SELECT * FROM tickets WHERE id=?', id)
  return row ? arrival(row) : newestArrival(store, id)
}

/** The newest arrival of every number that was received. */
export const newestArrivals = (store: Store): Arrival[] =>
  store
    .all(
      `SELECT * FROM tickets AS t WHERE sequence=
       (SELECT MAX(sequence) FROM tickets WHERE number=t.number) ORDER BY number`,
    )
    .map(arrival)

/** Record another arrival of a ticket number. */
export function addArrival(store: Store, number: string, received: string): Arrival {
  return store.transaction(() => {
    const sequence = (newestArrival(store, number)?.sequence ?? 0) + 1
    const id = `${number}-${sequence}`
    store.run('INSERT INTO tickets VALUES(?,?,?,?)', id, number, sequence, received)
    return { id, number, sequence, received }
  })
}
