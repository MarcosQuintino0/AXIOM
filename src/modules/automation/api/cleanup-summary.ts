import { isDeepStrictEqual } from 'node:util'

import type { DataJournal } from './data/journal.js'
import { isReservation } from './data/snapshot.js'
import { isDuration, isRecord } from './data/validation.js'
import { verifyReceipt } from './receipts.js'

/** Count-only disclosure of a completed cleanup proof, without evidence or identifiers. */
export type CleanupSummary =
  | { schema: 1; status: 'unavailable' }
  | { schema: 1; status: 'available'; state: 'clean' | 'recovered'; resources: number }

type SummaryJournal = Pick<DataJournal, 'history' | 'receipt'>
type JournalEvent = ReturnType<DataJournal['history']>[number]

function unavailable(): CleanupSummary {
  return { schema: 1, status: 'unavailable' }
}

function isMaxAge(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isFresh(at: unknown, now: number, maxAgeMs: number) {
  return isDuration(at) && isDuration(now) && at <= now && now - at < maxAgeMs
}

function latestEvent(events: readonly JournalEvent[]): JournalEvent | undefined {
  const last = events.at(-1)
  return isRecord(last) && isRecord(last.receipt) ? last : undefined
}

function summarize(journal: SummaryJournal, reservation: string, maxAgeMs: number): CleanupSummary {
  const current = journal.receipt(reservation)
  const events = journal.history(reservation)
  if (!Array.isArray(events)) return unavailable()
  const latest = latestEvent(events)
  const now = Date.now()
  if (!isRecord(current) || !latest) return unavailable()
  if (
    latest.event !== current.state ||
    !isDeepStrictEqual(latest.receipt, current) ||
    current.reservation !== reservation ||
    !isFresh(latest.at, now, maxAgeMs)
  )
    return unavailable()
  verifyReceipt(current)
  const state = current.state === 'recovered' ? 'recovered' : 'clean'
  return {
    schema: 1,
    status: 'available',
    state,
    resources: current.resources.filter((resource) => resource.stage === 'undone').length,
  }
}

/**
 * Disclose whether the most recent journal event proves a finished cleanup for a reservation.
 *
 * Reads only the supervisor-opened journal. The proof must be the latest event, match the
 * current receipt, carry settlement and independent observation, and be younger than
 * `maxAgeMs` (a positive safe integer chosen by the supervisor disclosure policy) at the
 * current clock. Any absent, invalid, inconsistent, future, expired, unfinished or unreadable
 * proof yields `unavailable`; errors are never propagated or described.
 */
export function summarizeCleanup(
  journal: SummaryJournal,
  reservation: string,
  maxAgeMs: number,
): CleanupSummary {
  if (!isReservation(reservation) || !isMaxAge(maxAgeMs)) return unavailable()
  try {
    return summarize(journal, reservation, maxAgeMs)
  } catch {
    return unavailable()
  }
}
