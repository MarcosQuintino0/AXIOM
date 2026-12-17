import type { DatabaseSync } from 'node:sqlite'

/** Legacy knowledge stores do not contain a routing index. */
export function hasRouteTable(db: DatabaseSync) {
  return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='routes'").get()
}

/** Invalidate all product deliveries inside the knowledge revocation transaction. */
export function purgeRoutes(db: DatabaseSync) {
  if (hasRouteTable(db)) db.exec('DELETE FROM routes')
}
