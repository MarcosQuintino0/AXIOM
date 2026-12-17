import type { StatementResultingChanges } from 'node:sqlite'
import { DatabaseSync } from 'node:sqlite'

import type { AdapterContext } from '../../src/modules/automation/api/data/index.js'

export const controlId = 'neighbor-order'
const controlReference = 'neighbor-control'
const rowColumns = 'id, reference, area, kind, reservation, parent_id, quantity'

export function withDatabase<T>(
  path: string,
  readOnly: boolean,
  work: (database: DatabaseSync) => T,
): T {
  const database = new DatabaseSync(path, { readOnly, enableForeignKeyConstraints: true })
  try {
    database.exec('PRAGMA busy_timeout = 500')
    return work(database)
  } finally {
    database.close()
  }
}

export function createFixtureSchema(path: string) {
  withDatabase(path, false, (db) => {
    db.exec(`
      CREATE TABLE fixtures (
        id TEXT PRIMARY KEY,
        reference TEXT NOT NULL,
        area TEXT NOT NULL,
        kind TEXT NOT NULL,
        reservation TEXT NOT NULL,
        parent_id TEXT REFERENCES fixtures(id) ON DELETE RESTRICT,
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        CHECK (
          (kind = 'order' AND parent_id IS NULL) OR
          (kind = 'item' AND parent_id IS NOT NULL)
        )
      ) STRICT;
      CREATE INDEX fixtures_reference ON fixtures(reference);
      CREATE INDEX fixtures_area ON fixtures(area);
      CREATE INDEX fixtures_reservation ON fixtures(reservation);
      CREATE INDEX fixtures_parent ON fixtures(parent_id);
      CREATE TABLE settlements (
        reservation TEXT PRIMARY KEY,
        area TEXT NOT NULL,
        epoch INTEGER NOT NULL CHECK(epoch > 0),
        token TEXT NOT NULL
      ) STRICT;
    `)
    db.prepare(
      `INSERT INTO fixtures (id, reference, area, kind, reservation, parent_id, quantity)
       VALUES (?, ?, ?, 'order', 'control', NULL, 3)`,
    ).run(controlId, controlReference, 'neighbor-lane')
  })
}

export function inTransaction<T>(
  db: DatabaseSync,
  begin: 'BEGIN' | 'BEGIN IMMEDIATE',
  work: () => T,
) {
  db.exec(begin)
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

function totalChanges(db: DatabaseSync) {
  const count = db.prepare('SELECT total_changes() AS count').get()?.count
  if (typeof count !== 'number' || !Number.isSafeInteger(count))
    throw new Error('SQLite fixture mutation count is unavailable')
  return count
}

export class MutationCountError extends Error {
  constructor(readonly count: 'direct' | 'total') {
    super('SQLite fixture mutation changed an unexpected number of rows')
  }
}

export function requireOneChange(db: DatabaseSync, mutate: () => StatementResultingChanges) {
  const before = totalChanges(db)
  if (mutate().changes !== 1) throw new MutationCountError('direct')
  if (totalChanges(db) !== before + 1) throw new MutationCountError('total')
}

export function findFixture(db: DatabaseSync, id: string, reference: string) {
  return db
    .prepare(`SELECT ${rowColumns} FROM fixtures WHERE reference = ? OR id = ? LIMIT 2`)
    .all(reference, id)
}

export function readControl(db: DatabaseSync) {
  return db
    .prepare(`SELECT ${rowColumns} FROM fixtures WHERE reference = ? OR id = ? ORDER BY id LIMIT 2`)
    .all(controlReference, controlId)
}

export function isSettled(db: DatabaseSync, { owner, plan }: AdapterContext) {
  return (
    db
      .prepare(
        'SELECT 1 FROM settlements WHERE reservation = ? AND area = ? AND epoch = ? AND token = ?',
      )
      .get(owner.reservation, plan.area, owner.epoch, owner.token) !== undefined
  )
}
