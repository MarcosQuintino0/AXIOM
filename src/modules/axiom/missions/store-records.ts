import {
  type AdviceView,
  type CaseResult,
  type GuidanceView,
  type MissionEvent,
  type Outcome,
  type Phase,
  phases,
  type Plan,
  type QuestionView,
  type RoleKind,
} from './model.js'
import { type Row, sha256, type Store } from './store.js'
import { oneOf, readEvidence, readPlan } from './store-decode.js'

/** Append one event of an attempt. */
export function addEvent(
  store: Store,
  attempt: string,
  event: Omit<MissionEvent, 'seq'>,
): MissionEvent['seq'] {
  store.run(
    'INSERT INTO events(attempt,time,phase,source,text) VALUES(?,?,?,?,?)',
    attempt,
    event.time,
    event.phase,
    event.source,
    event.text,
  )
  return Number(store.get('SELECT last_insert_rowid() AS seq')?.seq)
}

/** Events of an attempt, oldest first. */
export const eventsOf = (store: Store, attempt: string): MissionEvent[] =>
  store.all('SELECT * FROM events WHERE attempt=? ORDER BY seq', attempt).map((row) => ({
    seq: Number(row.seq),
    time: String(row.time),
    phase: oneOf(row.phase, phases),
    source: String(row.source),
    text: String(row.text),
  }))

/** Keep one version of the plan. A later version never replaces an earlier one. */
export function addPlan(store: Store, attempt: string, plan: Plan): void {
  store.run('INSERT INTO plans VALUES(?,?,?)', attempt, plan.version, JSON.stringify(plan))
}

/** Plan versions of an attempt, oldest first. */
export const plansOf = (store: Store, attempt: string): Plan[] =>
  store
    .all('SELECT body FROM plans WHERE attempt=? ORDER BY version', attempt)
    .map((row) => readPlan(String(row.body)))

/** Progress of one planned case. */
export interface CaseRow {
  caseId: string
  position: number
  status: '' | 'analysis' | Outcome
  note: string
  /** Grows when a simultaneous step has to be rehearsed again with new data. */
  salt: number
  /** Case that failed in the origin of a retest. */
  target: number
  /** 0 not chosen for review, 1 waiting, 2 confirmed, 3 diverged. */
  review: number
}

/** Insert the planned cases in the order of execution. */
export function addCases(store: Store, attempt: string, ids: string[], targets: string[]): void {
  ids.forEach((caseId, position) => {
    const target = targets.includes(caseId) ? 1 : 0
    store.run("INSERT INTO cases VALUES(?,?,?,'','',0,?,0)", attempt, caseId, position, target)
  })
}

/** Planned cases of an attempt, in order. */
export const casesOf = (store: Store, attempt: string): CaseRow[] =>
  store.all('SELECT * FROM cases WHERE attempt=? ORDER BY position', attempt).map((row) => ({
    caseId: String(row.caseId),
    position: Number(row.position),
    status: oneOf(row.status, ['', 'analysis', 'passed', 'failed', 'unknown']),
    note: String(row.note),
    salt: Number(row.salt),
    target: Number(row.target),
    review: Number(row.review),
  }))

/** Change the progress of one case. */
export function saveCase(store: Store, attempt: string, row: CaseRow): void {
  store.run(
    'UPDATE cases SET status=?,note=?,salt=?,review=? WHERE attempt=? AND caseId=?',
    row.status,
    row.note,
    row.salt,
    row.review,
    attempt,
    row.caseId,
  )
}

/** Record one execution with the digest of its evidence. */
export function addResult(store: Store, attempt: string, result: Omit<CaseResult, 'digest'>): void {
  const body = JSON.stringify(result.evidence)
  store.run(
    'INSERT INTO results VALUES(?,?,?,?,?,?,?,?,?)',
    attempt,
    result.caseId,
    result.role,
    result.round,
    result.agent,
    result.status,
    body,
    sha256(body),
    result.time,
  )
}

/** Whether the stored evidence is still the one that was recorded. */
const isIntact = (row: Row) => sha256(String(row.evidence)) === String(row.digest)

const resultRows = (store: Store, attempt: string): Row[] =>
  store.all('SELECT * FROM results WHERE attempt=? ORDER BY rowid', attempt)

/** Executions of an attempt, oldest first. */
export const resultsOf = (store: Store, attempt: string): CaseResult[] =>
  resultRows(store, attempt).map((row) => ({
    caseId: String(row.caseId),
    role: oneOf(row.role, ['executor', 'reviewer']),
    agent: String(row.agent),
    round: Number(row.round),
    status: oneOf(row.status, ['passed', 'failed', 'unknown']),
    evidence: readEvidence(String(row.evidence)),
    digest: String(row.digest),
    time: String(row.time),
  }))

/**
 * Digest of the evidence recorded for one execution, or undefined when it has no result. It is
 * empty when the stored evidence was changed, so it never matches a proof.
 */
export function recordedDigest(
  store: Store,
  run: Pick<CaseResult, 'caseId' | 'role' | 'round'> & { attempt: string },
): string | undefined {
  const row = store.get(
    'SELECT * FROM results WHERE attempt=? AND caseId=? AND role=? AND round=?',
    run.attempt,
    run.caseId,
    run.role,
    run.round,
  )
  if (!row) return undefined
  return isIntact(row) ? String(row.digest) : ''
}

/** Cases whose stored evidence no longer matches its digest. */
export const tamperedCases = (store: Store, attempt: string): string[] => [
  ...new Set(
    resultRows(store, attempt)
      .filter((row) => !isIntact(row))
      .map((row) => String(row.caseId)),
  ),
]

/** State of the question of an attempt, when its sources disagree. */
export function questionState(
  store: Store,
  attempt: string,
): Pick<QuestionView, 'state' | 'answered'> | undefined {
  const row = store.get('SELECT * FROM questions WHERE attempt=?', attempt)
  return (
    row && {
      state: oneOf(row.state, ['open', 'kept', 'decided', 'expired']),
      answered: String(row.answered),
    }
  )
}

/** Create or change the state of the question of an attempt. */
export function saveQuestion(
  store: Store,
  attempt: string,
  state: QuestionView['state'],
  answered = '',
): void {
  store.run('INSERT OR REPLACE INTO questions VALUES(?,?,?)', attempt, state, answered)
}

/** Guidance sent to an attempt, oldest first. */
export const guidanceOf = (store: Store, attempt: string): GuidanceView[] =>
  store.all('SELECT * FROM guidance WHERE attempt=? ORDER BY seq', attempt).map((row) => ({
    text: String(row.text),
    sent: String(row.sent),
    received: String(row.received),
    phase: row.phase === '' ? '' : oneOf(row.phase, phases),
  }))

/** Record guidance that no step has received yet. */
export function addGuidance(store: Store, attempt: string, text: string, sent: string): void {
  store.run(
    "INSERT INTO guidance(attempt,text,sent,received,phase) VALUES(?,?,?,'','')",
    attempt,
    text,
    sent,
  )
}

/** Mark pending guidance as received in a phase. Returns how many there were. */
export const receiveGuidance = (store: Store, attempt: string, time: string, phase: Phase) =>
  store.run(
    "UPDATE guidance SET received=?, phase=? WHERE attempt=? AND received=''",
    time,
    phase,
    attempt,
  )

/** Advice asked to the agents of an attempt. */
export const adviceOf = (store: Store, attempt: string): AdviceView[] =>
  store.all('SELECT * FROM advice WHERE attempt=? ORDER BY seq', attempt).map((row) => ({
    role: {
      kind: oneOf(row.kind, ['coordinator', 'executor', 'reviewer']),
      number: Number(row.number),
      client: oneOf(row.client, ['simulated', 'claude', 'codex']),
    },
    phase: oneOf(row.phase, phases),
    state: oneOf(row.state, ['simulated', 'requested', 'received', 'failed', 'interrupted']),
    text: String(row.text),
    time: String(row.time),
  }))

/** Record advice, either final or requested. */
export function addAdvice(store: Store, attempt: string, advice: AdviceView): void {
  store.run(
    'INSERT INTO advice(attempt,kind,number,client,phase,state,text,time) VALUES(?,?,?,?,?,?,?,?)',
    attempt,
    advice.role.kind,
    advice.role.number,
    advice.role.client,
    advice.phase,
    advice.state,
    advice.text,
    advice.time,
  )
}

/** Close the requested advice of one role. */
export function closeAdvice(
  store: Store,
  attempt: string,
  role: { kind: RoleKind; number: number },
  { state, text }: Pick<AdviceView, 'state' | 'text'>,
): void {
  store.run(
    "UPDATE advice SET state=?, text=? WHERE attempt=? AND kind=? AND number=? AND state='requested'",
    state,
    text,
    attempt,
    role.kind,
    role.number,
  )
}

/** An answer that was never received is not asked again. */
export function interruptAdvice(store: Store, attempt: string): void {
  store.run(
    "UPDATE advice SET state='interrupted', text=? WHERE attempt=? AND state='requested'",
    'A resposta se perdeu e a consulta não foi repetida.',
    attempt,
  )
  store.run(
    "UPDATE turns SET state='interrupted', failure=? WHERE attempt=? AND state='requested'",
    'A execução parou antes da resposta.',
    attempt,
  )
}

/** Attempt that holds a resource. */
export function holderOf(store: Store, resource: string): string | undefined {
  const row = store.get('SELECT attempt FROM reservations WHERE resource=?', resource)
  return row && String(row.attempt)
}

/** Free everything that an attempt holds. */
export function release(store: Store, attempt: string): void {
  store.run('DELETE FROM reservations WHERE attempt=?', attempt)
}
