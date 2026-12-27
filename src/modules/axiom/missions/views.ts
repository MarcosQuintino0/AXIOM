import { reviewCasesOf } from './agent-cases.js'
import { spentUsdOf, turnsOf } from './agent-store.js'
import {
  type AttemptSummary,
  type AttemptView,
  type CaseStatus,
  type CaseView,
  Refusal,
  type TicketSpec,
  type TicketView,
} from './model.js'
import { type Arrival, type Attempt, attemptsOf, isLive } from './store-attempts.js'
import { readImpact } from './store-decode.js'
import {
  adviceOf,
  type CaseRow,
  casesOf,
  eventsOf,
  guidanceOf,
  plansOf,
  questionState,
  resultsOf,
} from './store-records.js'
import { limitsOf } from './views-limits.js'
import type { Ports } from './worker-context.js'

/** Ticket of the catalog. Throws `Refusal` when the number is unknown. */
export function ticketSpec(ports: Ports, number: string): TicketSpec {
  const spec = ports.catalog.tickets.find((entry) => entry.number === number)
  if (!spec) throw new Refusal('Não encontrei esse chamado.')
  return spec
}

/** The short form of an attempt, used by lists. */
export function summaryOf(ports: Ports, attempt: Attempt): AttemptSummary {
  const {
    seq: _seq,
    session: _session,
    lost: _lost,
    impact: _impact,
    done: _done,
    ...shared
  } = attempt
  const cases = casesOf(ports.store, attempt.id)
  const read = ports.store.get('SELECT time FROM readings WHERE attempt=?', attempt.id)
  const count = (status: CaseRow['status']) => cases.filter((row) => row.status === status).length
  return {
    ...shared,
    title: ticketSpec(ports, attempt.ticketNumber).title,
    counts: {
      passed: count('passed'),
      failed: count('failed'),
      unknown: count('unknown'),
      total: cases.length,
    },
    questionOpen:
      isLive(attempt.status) && questionState(ports.store, attempt.id)?.state === 'open',
    ...(read ? { readAt: String(read.time) } : {}),
  }
}

/** One arrival with its attempts, newest first. */
export function ticketView(ports: Ports, arrival: Arrival): TicketView {
  return {
    id: arrival.id,
    sequence: arrival.sequence,
    received: arrival.received,
    spec: ticketSpec(ports, arrival.number),
    attempts: attemptsOf(ports.store, arrival.id)
      .reverse()
      .map((attempt) => summaryOf(ports, attempt)),
  }
}

function caseViews(ports: Ports, attempt: Attempt, current: string): CaseView[] {
  const rows = new Map(casesOf(ports.store, attempt.id).map((row) => [row.caseId, row]))
  const results = resultsOf(ports.store, attempt.id)
  const question = ports.catalog.question(attempt.ticketNumber)
  const open = isLive(attempt.status) && questionState(ports.store, attempt.id)?.state === 'open'
  return (plansOf(ports.store, attempt.id).at(-1)?.cases ?? []).map((spec) => {
    const row = rows.get(spec.id)
    let status: CaseStatus = row?.status || 'pending'
    if (status === 'pending' && open && spec.question === question?.id) status = 'waiting'
    if (current === spec.id) status = 'running'
    return {
      spec,
      status,
      results: results.filter((result) => result.caseId === spec.id),
      note: row?.note ?? '',
    }
  })
}

/** Calls, cost and cases of the reviewer. They exist only in a real investigation. */
function agentRecords(ports: Ports, attempt: Attempt) {
  if (attempt.team.mode !== 'agents') return {}
  const turns = turnsOf(ports.store, attempt.id)
  const spentUsd = spentUsdOf(turns)
  return {
    turns,
    reviewCases: reviewCasesOf(ports.store, attempt.id),
    ...(spentUsd === undefined ? {} : { spentUsd }),
  }
}

/** Everything recorded about one attempt. `current` is the case in execution. */
export function attemptView(ports: Ports, attempt: Attempt, current: string): AttemptView {
  const spec = ports.catalog.question(attempt.ticketNumber)
  const question = questionState(ports.store, attempt.id)
  return {
    ...summaryOf(ports, attempt),
    cases: caseViews(ports, attempt, current),
    plans: plansOf(ports.store, attempt.id),
    events: eventsOf(ports.store, attempt.id),
    guidance: guidanceOf(ports.store, attempt.id),
    question: spec && question ? { spec, ...question } : undefined,
    advice: adviceOf(ports.store, attempt.id),
    impact: attempt.impact === '' ? undefined : readImpact(attempt.impact),
    done: attempt.done,
    limits: limitsOf(ports, attempt),
    ...agentRecords(ports, attempt),
  }
}
