import type { Store } from './store.js'
import type { Attempt } from './store-attempts.js'
import { holderOf } from './store-records.js'

/** Phases that write to the base and therefore need its reservation. */
export const needsBase = (phase: Attempt['phase']) => phase === 'run' || phase === 'review'

/** Name of the reservation of the base of an attempt. */
export const resourceOf = (attempt: Attempt) => `base:${attempt.base}`

/**
 * Take the base of an attempt, which has a single writer. A newer attempt never passes an
 * older one that already waits for the same base.
 */
export function reserve(store: Store, attempt: Attempt): boolean {
  return store.transaction(() => {
    const resource = resourceOf(attempt)
    const holder = holderOf(store, resource)
    if (holder !== undefined) return holder === attempt.id
    const older = store.get(
      "SELECT 1 AS found FROM attempts WHERE base=? AND status='queued' AND seq<? AND phase IN ('run','review')",
      attempt.base,
      attempt.seq,
    )
    if (older) return false
    store.run('INSERT INTO reservations VALUES(?,?)', resource, attempt.id)
    return true
  })
}
