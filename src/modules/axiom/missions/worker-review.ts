import { lowerCases, unsupportedCases, unverifiedCases } from './agent-support.js'
import type { Outcome, ReviewState } from './model.js'
import { pendingFindings } from './pending-findings.js'
import { draftPublications } from './publications.js'
import { type Attempt, loadAttempt, patchAttempt } from './store-attempts.js'
import { adviceOf, type CaseRow, casesOf, saveCase } from './store-records.js'
import { consultAll } from './worker-advice.js'
import { finish, type Job, log, type Ports } from './worker-context.js'
import { execute, recordResult, specsOf } from './worker-run.js'
import { advance, type Commit } from './worker-steps.js'

/** Every failed case, or up to three critical ones when nothing failed. */
function chooseForReview(ports: Ports, attempt: Attempt, cases: CaseRow[]): CaseRow[] {
  const failed = cases.filter((row) => row.status === 'failed')
  if (failed.length > 0) return failed
  const specs = specsOf(ports, attempt)
  return cases
    .filter((row) => row.status === 'passed' && specs.get(row.caseId)?.priority === 'critical')
    .slice(0, 3)
}

/** A review with a real reviewer whose advice never arrived stays pending. */
function reviewState(ports: Ports, id: string): ReviewState {
  const cases = casesOf(ports.store, id)
  if (cases.some((row) => row.review === 3)) return 'diverged'
  const unheard = adviceOf(ports.store, id).some(
    (entry) =>
      entry.role.kind === 'reviewer' && (entry.state === 'failed' || entry.state === 'interrupted'),
  )
  const reviewed = cases.some((row) => row.review === 2)
  return reviewed && !unheard ? 'confirmed' : 'pending'
}

function closeReview(ports: Ports, attempt: Attempt): Commit {
  return () => {
    patchAttempt(ports.store, attempt.id, { review: reviewState(ports, attempt.id) })
    advance(ports, attempt.id, 'review')
  }
}

/** Run one chosen case again on new data and compare both conclusions. */
export async function reviewCase(
  ports: Ports,
  job: Job,
  attempt: Attempt,
  row: CaseRow,
): Promise<Commit> {
  const reviewer = { role: 'reviewer' as const, agent: 'Revisor', round: 1 }
  const execution = await execute(ports, job, attempt, { row, ...reviewer })
  return () => {
    const about = { caseId: row.caseId, ...reviewer }
    const status = recordResult(ports, attempt, execution, about)
    const agrees = status === row.status
    saveCase(ports.store, attempt.id, {
      ...row,
      review: agrees ? 2 : 3,
      status: agrees ? row.status : 'unknown',
      note: agrees ? row.note : 'O revisor não chegou ao mesmo resultado.',
    })
  }
}

/** One step of the phase `review`: choose the cases, then run each one again. */
export async function reviewStep(ports: Ports, job: Job, attempt: Attempt): Promise<Commit> {
  await consultAll(ports, job, attempt, 'reviewer')
  const cases = casesOf(ports.store, attempt.id)
  const waiting = cases.find((row) => row.review === 1)
  if (waiting) return reviewCase(ports, job, attempt, waiting)
  if (cases.some((row) => row.review > 1)) return closeReview(ports, attempt)
  const chosen = chooseForReview(ports, attempt, cases)
  if (chosen.length === 0) return closeReview(ports, attempt)
  return () => {
    for (const row of chosen) saveCase(ports.store, attempt.id, { ...row, review: 1 })
  }
}

function outcomeOf(cases: CaseRow[]): Outcome {
  if (cases.some((row) => row.status === 'failed')) return 'failed'
  const complete = cases.length > 0 && cases.every((row) => row.status === 'passed')
  return complete ? 'passed' : 'unknown'
}

/**
 * Whether the review lets the attempt end approved. A real reviewer has to confirm it. In the
 * simulation a review with nothing critical to repeat ends pending and blocks nothing.
 */
function allowsApproval({ team, review }: Attempt): boolean {
  if (team.mode === 'agents') return review === 'confirmed' || review === 'none'
  return review !== 'diverged'
}

/** The cases of real agents have to support the conclusion before it is recorded. */
function requireSupport(ports: Ports, attempt: Attempt): void {
  if (attempt.team.mode !== 'agents') return
  lowerCases(ports, attempt, unsupportedCases(ports, attempt))
  if (outcomeOf(casesOf(ports.store, attempt.id)) === 'passed')
    lowerCases(ports, attempt, unverifiedCases(ports, attempt))
}

/** Close the conclusion and prepare the text that the evidence supports. */
export function verdictStep(ports: Ports, attempt: Attempt): Commit {
  return () => {
    requireSupport(ports, attempt)
    const found = outcomeOf(casesOf(ports.store, attempt.id))
    const approved =
      allowsApproval(loadAttempt(ports.store, attempt.id)) &&
      pendingFindings(ports.store, attempt).length === 0
    const outcome = found === 'passed' && !approved ? 'unknown' : found
    advance(ports, attempt.id, 'verdict')
    finish(ports, loadAttempt(ports.store, attempt.id), {
      status: 'ended',
      outcome,
      reason: '',
    })
    log(ports, attempt, 'Motor', 'Parecer registrado.')
    draftPublications(ports, attempt.id)
  }
}
