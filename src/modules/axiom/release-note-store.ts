import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'

/** The closed list of release note types. The text model of each one does not exist yet. */
export const noteKinds = ['bug', 'improvement', 'legal'] as const
export type NoteKind = (typeof noteKinds)[number]

/** The intention of a person to have a release note. It is never a written text. */
export interface NoteRequest {
  ticket: string
  kind: NoteKind
  created: string
  /** Equal to `created` until the type changes. */
  changed: string
}

/** Read a type sent by a form or kept in the file. Anything else is not a type. */
export const readNoteKind = (value: unknown): NoteKind | undefined =>
  noteKinds.find((kind) => kind === value)

const words = (type: string) =>
  type
    .normalize('NFD')
    .replaceAll(/\p{Mn}/gu, '')
    .toLowerCase()

/** Type suggested by the kind of the original ticket. Anything unclear stays for the person. */
export function suggestNoteKind(type: string): NoteKind | undefined {
  const name = words(type)
  if (/\b(?:bug|erro|defeito|falha)\b/.test(name)) return 'bug'
  return /\b(?:legal|lei|legislacao)\b/.test(name) ? 'legal' : undefined
}

function decode(row: Record<string, SQLOutputValue>): NoteRequest[] {
  const kind = readNoteKind(row.kind)
  if (!kind) return []
  const { ticket, created, changed } = row
  return [{ ticket: String(ticket), kind, created: String(created), changed: String(changed) }]
}

/** Release note requests of one product, in the same local file as its history. */
export class ReleaseNoteStore {
  private readonly db: DatabaseSync

  constructor(
    folder: string,
    private readonly partition: string,
    private readonly local = partition,
  ) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(folder, 'axiom.db'))
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS release_requests(scope TEXT, ticket TEXT, kind TEXT, created TEXT, changed TEXT, PRIMARY KEY(scope,ticket))',
    )
  }

  private scope(ticket: string) {
    return ticket.startsWith('SIM-') ? this.local : this.partition
  }

  /** Newest first. */
  list(): NoteRequest[] {
    return this.db
      .prepare('SELECT * FROM release_requests WHERE scope IN (?,?) ORDER BY created DESC, ticket')
      .all(this.partition, this.local)
      .flatMap(decode)
  }

  find(ticket: string): NoteRequest | undefined {
    return this.db
      .prepare('SELECT * FROM release_requests WHERE scope=? AND ticket=?')
      .all(this.scope(ticket), ticket)
      .flatMap(decode)[0]
  }

  /** One request for each ticket. Repeating the same type changes nothing. */
  save(ticket: string, kind: NoteKind): void {
    const time = new Date().toISOString()
    this.db
      .prepare(
        `INSERT INTO release_requests(scope,ticket,kind,created,changed) VALUES(?,?,?,?,?)
         ON CONFLICT(scope,ticket) DO UPDATE SET kind=excluded.kind, changed=excluded.changed
         WHERE kind<>excluded.kind`,
      )
      .run(this.scope(ticket), ticket, kind, time, time)
  }

  /** Forget the request. Repeating it is harmless. */
  remove(ticket: string): void {
    this.db
      .prepare('DELETE FROM release_requests WHERE scope=? AND ticket=?')
      .run(this.scope(ticket), ticket)
  }

  dispose(): void {
    this.db.close()
  }
}
