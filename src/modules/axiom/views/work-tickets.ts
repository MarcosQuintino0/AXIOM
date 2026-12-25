import type { TicketEvidence } from '../../../context/evidence-types.js'
import type { Scope } from '../config.js'
import type { Arrival } from '../inbox.js'
import type { RecordView } from '../journal.js'
import type { Workspace } from '../workspace.js'

type Run = Omit<RecordView, 'note' | 'stages'>

export interface TicketRow {
  ticket: TicketEvidence
  scope: Scope | undefined
  /** Only for simulated tickets. */
  arrival: Arrival | undefined
  /** Newest run of the ticket, even when the ticket or its scope changed afterwards. */
  latest: Run | undefined
  /** Newest run, only while it still describes the current ticket and scope. */
  run: Run | undefined
  /** Situation of `run`, or `pending` without one. */
  status: string
}

export type Group = 'new' | 'analysis' | 'decision' | 'done'

const groups: Readonly<Record<string, Group>> = {
  pending: 'new',
  cancelled: 'new',
  running: 'analysis',
  waiting: 'analysis',
  paused: 'analysis',
  passed: 'done',
}
const rank = [
  'failed',
  'error',
  'unknown',
  'interrupted',
  'waiting',
  'paused',
  'running',
  'pending',
  'cancelled',
  'passed',
]

/** A closed ticket is concluded. A situation that is not known asks for a decision. */
export function groupOf({ status, arrival }: Pick<TicketRow, 'status' | 'arrival'>): Group {
  if (arrival?.closed) return 'done'
  return (Object.hasOwn(groups, status) ? groups[status] : undefined) ?? 'decision'
}

/** Read tickets with their situation, what needs a decision first. */
export function ticketRows(space: Workspace): TicketRow[] {
  const records = space.journal.recent()
  const arrivals = new Map(space.arrivals().map((item) => [item.id, item]))
  const rows = space.snapshot.tickets.map((ticket) => {
    const latest = records.find((record) => record.item === ticket.id)
    const current = latest && space.journal.matches(latest.id, space.signature(ticket))
    const run = current ? latest : undefined
    return {
      ticket,
      scope: space.scope(ticket.id),
      arrival: arrivals.get(ticket.id),
      latest,
      run,
      status: run ? space.status(run.id, run.state) : 'pending',
    }
  })
  return rows.toSorted((a, b) => rank.indexOf(a.status) - rank.indexOf(b.status))
}
