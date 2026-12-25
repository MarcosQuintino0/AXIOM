import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { TicketEvidence } from '../../context/evidence-types.js'
import { isRecord } from '../../contracts/record.js'
import type { Scope } from './config.js'

/** A ticket created by the operator to rehearse the QA process. It never came from Zoho. */
export interface Arrival {
  id: string
  title: string
  description: string
  criteria: string[]
  version: string
  /** Full names of the automated tests that check it. */
  tests: string[]
  received: string
  closed: boolean
}
type Draft = Pick<Arrival, 'title' | 'description' | 'criteria' | 'version' | 'tests'>

const lines = (value: string, max: number) =>
  [...new Set(value.split(/\r?\n/).map((line) => line.trim()))]
    .filter(Boolean)
    .slice(0, max)
    .map((line) => line.slice(0, 500))

/** Read the simulation form. */
export function draftFrom(form: URLSearchParams): Draft {
  const text = (name: string, max: number) => (form.get(name) ?? '').trim().slice(0, max)
  const title = text('title', 200)
  if (!title) throw new Error('Escreva o título do chamado.')
  const tests = lines(form.getAll('test').join('\n'), 13)
  if (tests.length > 12) throw new Error('Marque no máximo 12 testes por chamado.')
  return {
    title,
    description: text('description', 4000),
    criteria: lines(form.get('criteria') ?? '', 12),
    version: text('version', 100),
    tests,
  }
}

/** The same shape that Zoho tickets have, so every screen treats both alike. */
export function ticketOf(arrival: Arrival): TicketEvidence {
  const { id, title, description, criteria } = arrival
  return { id, title, description, acceptanceCriteria: criteria }
}
/** What may be tested for this ticket: only the tests that the operator chose. */
export function scopeOf({ id, version, tests }: Arrival): Scope {
  return { id, version, changes: [], coverage: [], probes: [], tests }
}

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []

/** A damaged row keeps its place in the list, without hiding the other tickets. */
function stored(body: string): Draft {
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    data = undefined
  }
  const row = isRecord(data) ? data : {}
  const text = (name: string) => (typeof row[name] === 'string' ? row[name] : '')
  return {
    title: text('title') || 'Chamado danificado',
    description: text('description'),
    criteria: strings(row.criteria),
    version: text('version'),
    tests: strings(row.tests),
  }
}

/** Simulated tickets of one product, in the same local file as the history. */
export class Inbox {
  private readonly db: DatabaseSync
  constructor(
    folder: string,
    private readonly partition: string,
  ) {
    this.db = new DatabaseSync(join(folder, 'axiom.db'))
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS arrivals(number INTEGER, scope TEXT, body TEXT, received TEXT, closed INTEGER DEFAULT 0, PRIMARY KEY(scope,number))',
    )
  }
  add(draft: Draft) {
    const last = this.db
      .prepare('SELECT max(number) AS last FROM arrivals WHERE scope=?')
      .get(this.partition)?.last
    const number = Number(last ?? 0) + 1
    this.db
      .prepare('INSERT INTO arrivals(number,scope,body,received) VALUES(?,?,?,?)')
      .run(number, this.partition, JSON.stringify(draft), new Date().toISOString())
    return 'SIM-' + number
  }
  /** The operator finished with this ticket. The history is kept. */
  close(id: string) {
    const number = Number(/^SIM-(\d{1,9})$/.exec(id)?.[1])
    const result = this.db
      .prepare('UPDATE arrivals SET closed=1 WHERE scope=? AND number=?')
      .run(this.partition, number || 0)
    return result.changes > 0
  }
  list(): Arrival[] {
    return this.db
      .prepare('SELECT * FROM arrivals WHERE scope=? ORDER BY number DESC LIMIT 100')
      .all(this.partition)
      .map((row) => ({
        ...stored(String(row.body)),
        id: 'SIM-' + Number(row.number),
        received: String(row.received),
        closed: row.closed === 1,
      }))
  }
  dispose() {
    this.db.close()
  }
}
