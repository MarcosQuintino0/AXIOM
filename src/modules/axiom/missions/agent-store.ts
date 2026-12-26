/* Durable record of the calls to real agents. Prompts are never stored, answers always are. */
import type { AgentReply } from '../claude-agent.js'
import { storedAnswer } from './agent-answers.js'
import type { AgentTask, AgentTurn } from './agent-model.js'
import { phases, type Role } from './model.js'
import { type Row, sha256, type Store } from './store.js'
import type { Attempt } from './store-attempts.js'
import { oneOf } from './store-decode.js'

const tasks: readonly AgentTask[] = ['analyze', 'plan', 'assess', 'challenge', 'judge']
const states: readonly AgentTurn['state'][] = [
  'requested',
  'received',
  'rejected',
  'failed',
  'interrupted',
]

/** Which call a row belongs to. */
export interface TurnKey {
  attempt: string
  role: Role
  task: AgentTask
  round: number
}

const idOf = ({ attempt, role, task, round }: TurnKey) =>
  `${attempt}:${task}:${role.kind}-${role.number}:${round}`

/** An answer in a format that is no longer accepted is still shown as text, but never used. */
function answerOf(task: AgentTask, text: string): AgentTurn['answer'] {
  try {
    return storedAnswer(task, text)
  } catch {
    return undefined
  }
}

function decode(row: Row): AgentTurn {
  const role: Role = {
    kind: oneOf(row.kind, ['coordinator', 'executor', 'reviewer']),
    number: Number(row.number),
    client: oneOf(row.client, ['simulated', 'claude', 'codex']),
  }
  const task = oneOf(row.task, tasks)
  const state = oneOf(row.state, states)
  const text = String(row.text)
  const digest = String(row.digest)
  // An answer changed outside of the engine is still shown, but never used.
  const intact = state === 'received' && sha256(text) === digest
  const round = Number(row.round)
  return {
    id: idOf({ attempt: String(row.attempt), role, task, round }),
    role,
    phase: oneOf(row.phase, phases),
    task,
    round,
    state,
    text,
    remark: String(row.remark),
    answer: intact ? answerOf(task, text) : undefined,
    failure: String(row.failure),
    digest,
    model: String(row.model),
    session: String(row.session),
    durationMs: Number(row.durationMs),
    costUsd: row.costUsd === null ? undefined : Number(row.costUsd),
    started: String(row.started),
    ended: String(row.ended),
  }
}

/** Calls of an attempt, oldest first. */
export const turnsOf = (store: Store, attempt: string): AgentTurn[] =>
  store.all('SELECT * FROM turns WHERE attempt=? ORDER BY seq', attempt).map(decode)

/** Record a call before it starts, with the budget that it may use. */
export function addTurn(
  store: Store,
  key: TurnKey,
  about: { phase: Attempt['phase']; budgetUsd: number; started: string },
): void {
  store.run(
    `INSERT INTO turns(attempt,kind,number,client,task,round,phase,state,text,remark,failure,
     digest,model,session,durationMs,costUsd,budgetUsd,started,ended)
     VALUES(?,?,?,?,?,?,?,'requested','','','','','','',0,NULL,?,?,'')`,
    key.attempt,
    key.role.kind,
    key.role.number,
    key.role.client,
    key.task,
    key.round,
    about.phase,
    about.budgetUsd,
    about.started,
  )
}

/** How a call ended. A reply exists even when its content was refused. */
export interface TurnEnd {
  state: Exclude<AgentTurn['state'], 'requested'>
  failure: string
  ended: string
  costUsd: number | undefined
  reply?: AgentReply
}

/** A call that ended before any answer. */
const silent = { text: '', remark: '', model: '', session: '', durationMs: 0 }

/** Close a requested call. The text of the agent is kept exactly as it arrived. */
export function closeTurn(store: Store, key: TurnKey, end: TurnEnd): void {
  const { text, remark, model, session, durationMs } = end.reply ?? silent
  store.run(
    `UPDATE turns SET state=?,failure=?,ended=?,costUsd=?,text=?,remark=?,digest=?,model=?,
     session=?,durationMs=?
     WHERE attempt=? AND task=? AND kind=? AND number=? AND round=? AND state='requested'`,
    end.state,
    end.failure,
    end.ended,
    end.costUsd ?? null,
    text,
    remark,
    text === '' ? '' : sha256(text),
    model,
    session,
    durationMs,
    key.attempt,
    key.task,
    key.role.kind,
    key.role.number,
    key.round,
  )
}

/**
 * Lowest limit that explains the calls of an attempt. Each budget was reserved over what was
 * already committed, so the limit accepted at that time was never below their sum.
 */
export const provenUsd = (store: Store, attempt: string): number =>
  Number(
    store.get(
      `SELECT MAX(budgetUsd+earlier) AS proven FROM (SELECT budgetUsd,
       COALESCE(SUM(MIN(COALESCE(costUsd,budgetUsd),budgetUsd)) OVER
       (ORDER BY seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS earlier
       FROM turns WHERE attempt=?)`,
      attempt,
    )?.proven ?? 0,
  )

/** Dollars already committed. A call without a known cost counts as its whole budget. */
export const committedUsd = (store: Store, attempt: string): number =>
  Number(
    store.get(
      'SELECT SUM(COALESCE(costUsd,budgetUsd)) AS total FROM turns WHERE attempt=?',
      attempt,
    )?.total ?? 0,
  )
