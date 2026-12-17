import type { DatabaseSync } from 'node:sqlite'

import type {
  DataAdapter,
  LookupResult,
  OwnedResource,
  ResourceContext,
} from '../../src/modules/automation/api/data/index.js'
import { authorizeArea, authorizeResource, fixtureId, orderReference, policy } from './config.js'
import {
  findFixture,
  inTransaction,
  isSettled,
  requireOneChange,
  withDatabase,
} from './database.js'
import { diagnose, FixtureGuardError } from './diagnostics.js'

type Fixture = ReturnType<typeof authorizeResource>

function identify(db: DatabaseSync, fixture: Fixture): LookupResult {
  const { id, reference, area, kind, parentId, owner } = fixture
  const rows = findFixture(db, id, reference)
  const row = rows[0]
  if (!row) return { state: 'absent' }
  if (
    rows.length !== 1 ||
    row.id !== id ||
    row.reference !== reference ||
    row.area !== area ||
    row.kind !== kind ||
    row.parent_id !== parentId ||
    row.reservation !== owner.reservation
  )
    return { state: 'ambiguous' }
  return { state: 'found', id, reference, area, kind }
}

function parentIsOwned(db: DatabaseSync, fixture: Fixture) {
  if (fixture.parentId === null) return true
  const reference = orderReference(fixture.owner.reservation)
  return (
    identify(db, {
      ...fixture,
      id: fixtureId(reference),
      reference,
      kind: 'order',
      parentId: null,
    }).state === 'found'
  )
}

function verifyParent(db: DatabaseSync, fixture: Fixture) {
  if (!parentIsOwned(db, fixture))
    throw new FixtureGuardError(
      'parent-ownership-changed',
      'SQLite fixture parent is missing or not owned',
    )
}

function insertFixture(db: DatabaseSync, fixture: Fixture) {
  const { id, reference, area, kind, parentId, owner } = fixture
  if (
    owner.epoch !== 1 ||
    db.prepare('SELECT 1 FROM settlements WHERE reservation = ?').get(owner.reservation) ||
    identify(db, fixture).state !== 'absent'
  )
    throw new Error('SQLite fixture cannot be written after settlement or over existing data')
  verifyParent(db, fixture)
  requireOneChange(db, () =>
    db
      .prepare(
        `INSERT INTO fixtures (id, reference, area, kind, reservation, parent_id, quantity)
       VALUES (?, ?, ?, ?, ?, ?, 2)`,
      )
      .run(id, reference, area, kind, owner.reservation, parentId),
  )
  if (identify(db, fixture).state !== 'found')
    throw new Error('SQLite fixture identity changed during creation')
  return id
}

function removeFixture(
  db: DatabaseSync,
  context: ResourceContext,
  fixture: Fixture,
  owned: OwnedResource,
) {
  const { id, reference, area, kind, parentId, owner } = fixture
  if (!isSettled(db, context))
    throw new FixtureGuardError(
      'settlement-not-current',
      'SQLite fixture removal requires current settlement and exact ownership',
    )
  if (
    owned.id !== id ||
    owned.reference !== reference ||
    owned.area !== area ||
    owned.kind !== kind
  )
    throw new FixtureGuardError(
      'ownership-changed',
      'SQLite fixture removal requires current settlement and exact ownership',
    )
  const current = identify(db, fixture)
  if (current.state === 'absent') return
  if (current.state !== 'found')
    throw new FixtureGuardError('ownership-changed', 'SQLite fixture ownership is ambiguous')
  verifyParent(db, fixture)
  if (db.prepare('SELECT 1 FROM fixtures WHERE parent_id = ? LIMIT 1').get(id))
    throw new FixtureGuardError('dependent-rows', 'SQLite fixture still has dependent rows')
  requireOneChange(db, () =>
    db
      .prepare(
        `DELETE FROM fixtures
       WHERE id = ? AND reference = ? AND area = ? AND kind = ? AND reservation = ?
         AND parent_id IS ?`,
      )
      .run(id, reference, area, kind, owner.reservation, parentId),
  )
  if (identify(db, fixture).state !== 'absent')
    throw new FixtureGuardError('fixture-remains', 'SQLite fixture still exists after removal')
}

/** Bind the reviewed create-only routines to the synthetic database initialized by the example. */
export function sqliteAdapter(path: string, directory: string): DataAdapter {
  return {
    id: policy.adapter,
    target: policy.target,
    async lookup(context) {
      const fixture = authorizeResource(context)
      return withDatabase(path, true, (db): LookupResult => {
        const result = identify(db, fixture)
        if (result.state === 'found' && !parentIsOwned(db, fixture)) return { state: 'ambiguous' }
        return result
      })
    },
    async write(context, existing) {
      const fixture = authorizeResource(context)
      if (existing) throw new Error('SQLite fixture adapter only creates new rows')
      return withDatabase(path, false, (db) =>
        inTransaction(db, 'BEGIN IMMEDIATE', () => insertFixture(db, fixture)),
      )
    },
    async settle(context) {
      authorizeArea(context)
      const { owner, plan } = context
      await diagnose(directory, owner, { phase: 'settlement' }, () =>
        withDatabase(path, false, (db) =>
          inTransaction(db, 'BEGIN IMMEDIATE', () => {
            // Every writer is synchronous. This transaction waits for earlier writes and bars new ones.
            requireOneChange(db, () =>
              db
                .prepare(
                  `INSERT INTO settlements (reservation, area, epoch, token) VALUES (?, ?, ?, ?)
                 ON CONFLICT(reservation) DO UPDATE SET epoch = excluded.epoch, token = excluded.token
                 WHERE area = excluded.area AND
                   (epoch < excluded.epoch OR (epoch = excluded.epoch AND token = excluded.token))`,
                )
                .run(owner.reservation, plan.area, owner.epoch, owner.token),
            )
          }),
        ),
      )
      return { status: 'settled', evidence: 'sqlite/settlements/' + owner.reservation }
    },
    async undo(context, owned) {
      const fixture = authorizeResource(context)
      const resource = fixture.parentId === null ? 'order' : 'item'
      await diagnose(directory, fixture.owner, { phase: 'inverse', resource }, () =>
        withDatabase(path, false, (db) =>
          inTransaction(db, 'BEGIN IMMEDIATE', () => removeFixture(db, context, fixture, owned)),
        ),
      )
    },
  }
}
