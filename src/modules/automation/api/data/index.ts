import { randomUUID } from 'node:crypto'

import { finishData, finishObservation } from './cleanup.js'
import type { DataJournal } from './journal.js'
import { loadSnapshot, reserveSnapshot, saveSnapshot, withDataLock } from './journal.js'
import { createActions } from './resources.js'
import type { Snapshot } from './snapshot.js'
import { adapterContext, cleanupReceipt, initialSnapshot, verifyScope } from './snapshot.js'
import type {
  DataActions,
  DataAdapter,
  DataObserver,
  DataPlan,
  DataPolicy,
  DataRun,
  DataSession,
  RecoveryAuthority,
} from './types.js'
import { isLabel, reviewedRoutines, validatePolicy } from './validation.js'

export { dataAttemptKey } from './attempt.js'
export type { DataJournal } from './journal.js'
export { openDataJournal } from './journal.js'
export type * from './types.js'

function scopedSnapshot(
  journal: DataJournal,
  id: string,
  policy: DataPolicy,
  adapter: DataAdapter,
) {
  validatePolicy(policy, adapter)
  const snapshot = loadSnapshot(journal, id)
  if (!snapshot) throw new Error('Unknown API data reservation')
  verifyScope(snapshot, policy)
  return snapshot
}

async function runWork<T>(
  actions: ReturnType<typeof createActions>,
  work: (tools: DataActions) => Promise<T>,
) {
  try {
    const value = await work(actions.actions)
    const completion = await actions.close()
    if (completion.failure) throw completion.failure.error
    if (completion.pending)
      throw new Error('API data session ended with a mutation still in progress')
    return { outcome: 'completed', value } as const
  } catch (error) {
    await actions.close()
    return { outcome: 'interrupted', error } as const
  }
}

async function runSession<T>(
  journal: DataJournal,
  snapshot: Snapshot,
  adapter: DataAdapter,
  work: (tools: DataActions) => Promise<T>,
): Promise<DataRun<T>> {
  snapshot.phase = 'running'
  saveSnapshot(journal, snapshot, 'run-started')
  const result = await runWork(createActions(journal, snapshot, adapter), work)
  try {
    const cleanup = await finishData(journal, snapshot, adapter)
    return { ...result, cleanup }
  } catch (error) {
    if (result.outcome === 'interrupted')
      throw new AggregateError(
        [result.error, error],
        'API data work failed and cleanup could not be journaled',
        { cause: error },
      )
    throw error
  }
}

/** Reserve an authorized isolated area before preparation; the returned session can only run once. */
export function prepareData(
  journal: DataJournal,
  policy: DataPolicy,
  plan: DataPlan,
  adapter: DataAdapter,
): DataSession {
  validatePolicy(policy, adapter)
  const initial = initialSnapshot(policy, plan, reviewedRoutines(policy, plan))
  reserveSnapshot(journal, initial)
  const id = initial.owner.reservation
  return {
    id,
    run: (work) =>
      withDataLock(journal, id, async () => {
        const snapshot = scopedSnapshot(journal, id, policy, adapter)
        if (
          snapshot.owner.token !== initial.owner.token ||
          snapshot.phase !== 'reserved' ||
          Date.now() >= snapshot.leaseUntil
        )
          throw new Error('API data session is already used, expired, or fenced')
        return runSession(journal, snapshot, adapter, work)
      }),
  }
}

async function establishRecovery(snapshot: Snapshot, authority: RecoveryAuthority | undefined) {
  if (snapshot.phase === 'recovery-required') return
  if (Date.now() < snapshot.leaseUntil || authority?.id !== snapshot.observer)
    throw new Error(
      'Recovering a running or reserved owner requires expiry and independent abandonment confirmation',
    )
  const evidence = await authority.confirmAbandoned(adapterContext(snapshot), snapshot.leaseUntil)
  if (!isLabel(evidence)) throw new Error('API data abandonment could not be confirmed')
  snapshot.abandonment = evidence
}

interface DataAccess {
  journal: DataJournal
  policy: DataPolicy
  adapter: DataAdapter
}

/** Recover a known abandoned reservation under a new fence, or replay its existing receipt. */
export async function recoverData(
  { journal, policy, adapter }: DataAccess,
  id: string,
  authority?: RecoveryAuthority,
) {
  return withDataLock(journal, id, async () => {
    const snapshot = scopedSnapshot(journal, id, policy, adapter)
    if (
      snapshot.phase === 'closed' ||
      snapshot.phase === 'awaiting-observer' ||
      snapshot.phase === 'isolated'
    )
      return cleanupReceipt(snapshot)
    await establishRecovery(snapshot, authority)
    snapshot.owner = { reservation: id, token: randomUUID(), epoch: snapshot.owner.epoch + 1 }
    snapshot.leaseUntil = Date.now() + snapshot.plan.leaseMs
    snapshot.observation = null
    snapshot.phase = 'recovering'
    saveSnapshot(journal, snapshot, 'recovery-started')
    return finishData(journal, snapshot, adapter)
  })
}

/** Complete a receipt only after independent post-cleanup evidence, then release the claimed area. */
export async function observeCleanup(
  { journal, policy, adapter }: DataAccess,
  id: string,
  observer: DataObserver,
) {
  return withDataLock(journal, id, async () => {
    const snapshot = scopedSnapshot(journal, id, policy, adapter)
    if (observer.id !== snapshot.observer)
      throw new Error('API data observer does not match the reviewed policy')
    if (snapshot.phase !== 'awaiting-observer') return cleanupReceipt(snapshot)
    return finishObservation(journal, snapshot, observer)
  })
}
