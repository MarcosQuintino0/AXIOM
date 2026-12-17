import { existsSync, lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

import type { Snapshot } from './snapshot.js'
import { cleanupReceipt, isReservation, parseSnapshot } from './snapshot.js'
import type { CleanupReceipt } from './types.js'

interface JournalEvent {
  event: string
  at: number
  receipt: CleanupReceipt
}

export interface DataJournal {
  directory: string
  receipt(reservation: string): CleanupReceipt | undefined
  history(reservation: string): JournalEvent[]
  pending(): CleanupReceipt[]
}

const schema = `
  CREATE TABLE IF NOT EXISTS reservations (
    id TEXT PRIMARY KEY, target TEXT NOT NULL, area TEXT NOT NULL, identity TEXT NOT NULL,
    active INTEGER NOT NULL CHECK(active IN (0, 1)), body TEXT NOT NULL,
    UNIQUE (target, identity)
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS active_area ON reservations(target, area) WHERE active = 1;
  CREATE TABLE IF NOT EXISTS events (
    sequence INTEGER PRIMARY KEY, reservation TEXT NOT NULL REFERENCES reservations(id),
    kind TEXT NOT NULL, timestamp INTEGER NOT NULL, body TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS data_event_reservation ON events(reservation);
  -- Canonical attempts identify the same execution even when a worker is replaced.
  CREATE INDEX IF NOT EXISTS canonical_attempt ON reservations(json_extract(identity, '$[1].attempt'));
  CREATE TRIGGER IF NOT EXISTS reserve_attempt_once BEFORE INSERT ON reservations
  WHEN length(json_extract(NEW.identity, '$[1].attempt')) = 72
    AND json_extract(NEW.identity, '$[1].attempt') GLOB 'attempt-*'
    AND substr(json_extract(NEW.identity, '$[1].attempt'), 9) NOT GLOB '*[^0-9a-f]*'
    AND EXISTS (
      SELECT 1 FROM reservations
      WHERE json_extract(identity, '$[1].attempt') = json_extract(NEW.identity, '$[1].attempt')
    )
  BEGIN
    SELECT RAISE(ABORT, 'Data attempt already reserved');
  END;
`

function databaseAt(directory: string, filename: string) {
  const path = join(directory, filename)
  if (existsSync(path) && !lstatSync(path).isFile())
    throw new Error('API data journal requires a regular local database file')
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  return new DatabaseSync(path)
}

function withDatabase<T>(
  journal: Pick<DataJournal, 'directory'>,
  work: (database: DatabaseSync) => T,
) {
  const database = databaseAt(journal.directory, 'journal.sqlite')
  try {
    database.exec('PRAGMA busy_timeout=2500; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON')
    return work(database)
  } finally {
    database.close()
  }
}

function inTransaction(database: DatabaseSync, work: () => void) {
  database.exec('BEGIN IMMEDIATE')
  try {
    work()
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

function requireReservation(id: string) {
  if (!isReservation(id)) throw new Error('Invalid API data reservation identifier')
}

function decodeRow(body: unknown, id: unknown) {
  if (typeof body !== 'string' || !isReservation(id))
    throw new Error('Invalid API data journal row')
  return parseSnapshot(body, id)
}

function insertEvent(database: DatabaseSync, id: string, kind: string, body: string) {
  database
    .prepare('INSERT INTO events(reservation, kind, timestamp, body) VALUES (?, ?, ?, ?)')
    .run(id, kind, Date.now(), body)
}

function readEvent(row: Record<string, unknown>, id: string): JournalEvent {
  if (typeof row.kind !== 'string' || typeof row.timestamp !== 'number')
    throw new Error('Invalid API data journal event')
  return { event: row.kind, at: row.timestamp, receipt: cleanupReceipt(decodeRow(row.body, id)) }
}

function history(journal: DataJournal, id: string) {
  requireReservation(id)
  return withDatabase(journal, (database) =>
    database
      .prepare('SELECT kind, timestamp, body FROM events WHERE reservation = ? ORDER BY sequence')
      .all(id)
      .map((row) => readEvent(row, id)),
  )
}

/** Open a journal on local supervisor-managed storage outside the executor and target. */
export function openDataJournal(directory: string): DataJournal {
  const canonical = resolve(directory)
  mkdirSync(canonical, { recursive: true })
  const root = realpathSync(canonical)
  withDatabase({ directory: root }, (database) => database.exec(schema))
  const journal: DataJournal = {
    directory: root,
    receipt(id) {
      const record = loadSnapshot(journal, id)
      return record && cleanupReceipt(record)
    },
    history: (id) => history(journal, id),
    pending: () =>
      withDatabase(journal, (database) =>
        database
          .prepare('SELECT id, body FROM reservations WHERE active = 1 ORDER BY id')
          .all()
          .map((row) => cleanupReceipt(decodeRow(row.body, row.id))),
      ),
  }
  return Object.freeze(journal)
}

/** Look up the persisted state through the validated journal schema. */
export function loadSnapshot(journal: DataJournal, id: string) {
  requireReservation(id)
  return withDatabase(journal, (database) => {
    const row = database.prepare('SELECT body FROM reservations WHERE id = ?').get(id)
    return row ? decodeRow(row.body, id) : undefined
  })
}

/** Reserve an exclusive fixture area and persist the intent before calling the target. */
export function reserveSnapshot(journal: DataJournal, snapshot: Snapshot) {
  withDatabase(journal, (database) =>
    inTransaction(database, () => {
      const { id: target, origin } = snapshot.target
      const { area, identity } = snapshot.plan
      const id = snapshot.owner.reservation
      const body = JSON.stringify(snapshot)
      try {
        database
          .prepare('INSERT INTO reservations VALUES (?, ?, ?, ?, 1, ?)')
          .run(id, origin, area, JSON.stringify([target, identity]), body)
      } catch (error) {
        throw new Error(
          'API data area is already reserved, attempt was reused, or journal is unavailable',
          { cause: error },
        )
      }
      insertEvent(database, id, 'reserved', body)
    }),
  )
}

/** Commit the current state and its audit event together before taking the next action. */
export function saveSnapshot(journal: DataJournal, snapshot: Snapshot, event: string) {
  withDatabase(journal, (database) =>
    inTransaction(database, () => {
      const id = snapshot.owner.reservation
      const body = JSON.stringify(snapshot)
      const written = database
        .prepare('UPDATE reservations SET active = ?, body = ? WHERE id = ?')
        .run(snapshot.phase === 'closed' ? 0 : 1, body, id)
      if (written.changes !== 1) throw new Error('API data reservation disappeared')
      insertEvent(database, id, event, body)
    }),
  )
}

/** Keep an OS-released SQLite lock across external operations for this reservation only. */
export async function withDataLock<T>(journal: DataJournal, id: string, work: () => Promise<T>) {
  requireReservation(id)
  if (!loadSnapshot(journal, id)) throw new Error('Unknown API data reservation')
  const database = databaseAt(journal.directory, 'lock-' + id + '.sqlite')
  try {
    try {
      database.exec('BEGIN IMMEDIATE')
    } catch (error) {
      throw new Error('API data reservation is locked or unavailable', { cause: error })
    }
    return await work()
  } finally {
    database.close()
  }
}
