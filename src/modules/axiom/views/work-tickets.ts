import type { TicketEvidence } from '../../../context/evidence-types.js'
import type { Scope } from '../config.js'
import type { RecordView } from '../journal.js'
import type { Workspace } from '../workspace.js'

type Run = Omit<RecordView, 'note' | 'stages'>

export interface TicketRow {
  ticket: TicketEvidence
  scope: Scope | undefined
  /** Newest run of the ticket, even when the ticket or its scope changed afterwards. */
  latest: Run | undefined
  /** Newest run, only while it still describes the current ticket and scope. */
  run: Run | undefined
  /** Situation of `run`, or `pending` without one. */
  status: string
}

export type Group = 'decision' | 'queue' | 'done'

const queued = new Set(['pending', 'running', 'paused', 'cancelled'])
const rank = [
  'failed',
  'error',
  'unknown',
  'interrupted',
  'paused',
  'running',
  'pending',
  'cancelled',
  'passed',
]

/** A situation that is not known to be waiting or approved asks for a decision. */
export function groupOf(status: string): Group {
  if (status === 'passed') return 'done'
  return queued.has(status) ? 'queue' : 'decision'
}

/** Read tickets with their situation, what needs a decision first. */
export function ticketRows(space: Workspace): TicketRow[] {
  const records = space.journal.recent()
  const rows = space.snapshot.tickets.map((ticket) => {
    const latest = records.find((record) => record.item === ticket.id)
    const current = latest && space.journal.matches(latest.id, space.signature(ticket))
    const run = current ? latest : undefined
    return {
      ticket,
      scope: space.profile.scopes.find((scope) => scope.id === ticket.id),
      latest,
      run,
      status: run ? space.status(run.id, run.state) : 'pending',
    }
  })
  return rows.toSorted((a, b) => rank.indexOf(a.status) - rank.indexOf(b.status))
}
