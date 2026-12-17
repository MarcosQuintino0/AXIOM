import type { DataJournal } from './journal.js'
import { saveSnapshot } from './journal.js'
import { undoResource } from './resources.js'
import type { Snapshot } from './snapshot.js'
import { adapterContext, cleanupReceipt } from './snapshot.js'
import type {
  CleanupReason,
  CleanupState,
  DataAdapter,
  DataObserver,
  Observation,
} from './types.js'
import { isDuration, isLabel, isRecord } from './validation.js'

function publish(
  journal: DataJournal,
  snapshot: Snapshot,
  state: CleanupState,
  reason: CleanupReason,
) {
  snapshot.state = state
  snapshot.reason = reason
  saveSnapshot(journal, snapshot, state)
  return cleanupReceipt(snapshot)
}

function block(
  journal: DataJournal,
  snapshot: Snapshot,
  state: CleanupState,
  reason: CleanupReason,
) {
  snapshot.phase = 'recovery-required'
  return publish(journal, snapshot, state, reason)
}

async function settle(adapter: DataAdapter, snapshot: Snapshot) {
  const result: unknown = await adapter.settle(adapterContext(snapshot))
  return isRecord(result) && result.status === 'settled' && isLabel(result.evidence)
    ? result.evidence
    : null
}

async function undoAll(journal: DataJournal, snapshot: Snapshot, adapter: DataAdapter) {
  for (let index = snapshot.resources.length - 1; index >= 0; index -= 1) {
    const failure = await undoResource(journal, snapshot, adapter, index)
    if (failure) return failure
  }
  return null
}

/** Reconcile all recorded mutations before releasing an attempt to an outside observer. */
export async function finishData(journal: DataJournal, snapshot: Snapshot, adapter: DataAdapter) {
  const touched = snapshot.resources.some(({ stage }) => stage !== 'planned')
  if (!touched) {
    snapshot.phase = 'closed'
    return publish(journal, snapshot, 'no-write', null)
  }
  try {
    snapshot.settlement = await settle(adapter, snapshot)
    if (!snapshot.settlement) return block(journal, snapshot, 'pending', 'settlement-pending')
    saveSnapshot(journal, snapshot, 'quiescent-before-cleanup')
    const failure = await undoAll(journal, snapshot, adapter)
    if (failure === 'ambiguous-ownership') return block(journal, snapshot, 'pending', failure)
    if (failure) return block(journal, snapshot, 'failed', failure)
  } catch {
    return block(journal, snapshot, 'failed', 'adapter-failed')
  }
  snapshot.phase = 'awaiting-observer'
  return publish(journal, snapshot, 'pending', 'observation-pending')
}

function observed(result: unknown): result is Extract<Observation, { status: 'observed' }> {
  return (
    isRecord(result) &&
    result.status === 'observed' &&
    isDuration(result.stableForMs) &&
    typeof result.quiescent === 'boolean' &&
    typeof result.baselineRestored === 'boolean' &&
    typeof result.controlsUnchanged === 'boolean' &&
    isLabel(result.evidence)
  )
}

function recordObservation(journal: DataJournal, snapshot: Snapshot, result: unknown) {
  if (!observed(result)) return publish(journal, snapshot, 'pending', 'observation-pending')
  snapshot.observation = result.evidence
  if (!result.controlsUnchanged) {
    snapshot.phase = 'isolated'
    return publish(journal, snapshot, 'failed', 'control-damage')
  }
  if (!result.baselineRestored) return block(journal, snapshot, 'failed', 'observation-mismatch')
  if (!result.quiescent || result.stableForMs < snapshot.plan.stabilizationMs)
    return publish(journal, snapshot, 'pending', 'observation-pending')
  snapshot.phase = 'closed'
  return publish(journal, snapshot, snapshot.owner.epoch > 1 ? 'recovered' : 'clean', null)
}

/** Verify restored baseline, control data and stability through a second configured reader. */
export async function finishObservation(
  journal: DataJournal,
  snapshot: Snapshot,
  observer: DataObserver,
) {
  let result: unknown
  try {
    result = await observer.verify(adapterContext(snapshot), cleanupReceipt(snapshot))
  } catch {
    return publish(journal, snapshot, 'failed', 'observer-failed')
  }
  return recordObservation(journal, snapshot, result)
}
