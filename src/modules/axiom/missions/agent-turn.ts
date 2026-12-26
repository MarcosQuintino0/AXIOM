import { AgentFailure, type AgentReply } from '../claude-agent.js'
import { readAnswer, schemaOf, type Scope } from './agent-answers.js'
import { ceilingOf } from './agent-ceiling.js'
import type { AgentAnswers, AgentTask, AgentTurn } from './agent-model.js'
import { systemOf } from './agent-prompts.js'
import { InvalidAnswer } from './agent-reader.js'
import {
  addTurn,
  closeTurn,
  committedUsd,
  type TurnEnd,
  type TurnKey,
  turnsOf,
} from './agent-store.js'
import type { Role } from './model.js'
import { Interruption } from './store.js'
import type { Attempt } from './store-attempts.js'
import { agentName } from './worker-advice.js'
import { Halt, type Job, log, now, type Ports } from './worker-context.js'

/** Most that one call may cost, in dollars. */
const CALL_USD = 1
/** Below this a call would only be cut in the middle. */
const FLOOR_USD = 0.05
/** One refused answer may be corrected once. */
const REFUSALS = 2
/** Interruptions by the person or by a restart never repeat a call without end. */
const ROUNDS = 4

/** A real agent cannot go on. Nothing takes its place. */
export class AgentStop extends Interruption {
  constructor(
    readonly reason: 'agent-failed' | 'budget',
    message: string,
  ) {
    super(message)
  }
}
/** The person stopped the call. The next safe point decides what happens. */
export class CallStopped extends Interruption {}

/** One question to one agent. */
export interface Question<Task extends AgentTask> {
  role: Role
  task: Task
  scope: Scope
  /** Sources and observations. It is sent as untrusted data. */
  context: Record<string, unknown>
}

interface Desk {
  ports: Ports
  job: Job
  attempt: Attempt
}

const earlierTurns = ({ ports, attempt }: Desk, { role, task }: Question<AgentTask>) =>
  turnsOf(ports.store, attempt.id).filter(
    (turn) =>
      turn.task === task && turn.role.kind === role.kind && turn.role.number === role.number,
  )

/** Tell why this agent may not be asked again, when that is the case. */
function refuseRepetition(earlier: AgentTurn[], who: string): void {
  const last = earlier.at(-1)
  const refusals = earlier.filter((turn) => turn.state === 'rejected').length
  if (last && (last.state === 'failed' || refusals >= REFUSALS || earlier.length >= ROUNDS))
    throw new AgentStop('agent-failed', `${who} não entregou uma resposta válida. ${last.failure}`)
}

/** Reserve the budget and record the call before anything is sent. */
function open(desk: Desk, question: Question<AgentTask>, round: number) {
  const { ports, attempt } = desk
  const { store, agents } = ports
  if (!agents) {
    const text = 'Investigações reais estão desabilitadas neste painel. Nenhuma chamada foi feita.'
    throw new AgentStop('agent-failed', text)
  }
  const key: TurnKey = { attempt: attempt.id, role: question.role, task: question.task, round }
  const budgetUsd = store.owned(attempt.id, attempt.session, () => {
    const ceiling = ceilingOf(ports, attempt, agents.limitUsd[attempt.team.effort])
    const left = ceiling.usd - committedUsd(store, attempt.id)
    const budget = Math.floor(Math.min(CALL_USD, left) * 100) / 100
    if (budget < FLOOR_USD) {
      const text = `O teto de custo desta investigação foi atingido.${ceiling.note}`
      throw new AgentStop('budget', text)
    }
    addTurn(store, key, { phase: attempt.phase, budgetUsd: budget, started: now(ports) })
    return budget
  })
  return { key, budgetUsd, ask: agents.ask }
}

function close(desk: Desk, key: TurnKey, end: Omit<TurnEnd, 'ended'>): void {
  const { ports, job, attempt } = desk
  // Closing the panel leaves the call open, and the next start records it as interrupted.
  if (job.halted()) throw new Halt()
  ports.store.owned(job.id, attempt.session, () => {
    closeTurn(ports.store, key, { ...end, ended: now(ports) })
    if (end.failure) log(ports, attempt, agentName(key.role), end.failure)
  })
}

async function call(desk: Desk, question: Question<AgentTask>, round: number, context: string) {
  const { key, budgetUsd, ask } = open(desk, question, round)
  const { role, task, scope } = question
  try {
    const request = {
      role: role.kind,
      system: systemOf(role, task),
      context,
      schema: schemaOf(task, scope),
      budgetUsd,
    }
    return { key, reply: await ask(request, desk.job.signal) }
  } catch (error) {
    const stopped = desk.job.signal.aborted
    const known = error instanceof AgentFailure
    const failure = known ? error.message : 'O agente parou por um erro inesperado.'
    const state = stopped ? 'interrupted' : 'failed'
    close(desk, key, { state, failure, costUsd: known ? error.costUsd : undefined })
    if (stopped) throw new CallStopped()
    throw new AgentStop('agent-failed', `${agentName(role)} não respondeu. ${failure}`)
  }
}

/** Accept the answer, or record why it was refused. */
function settle<Task extends AgentTask>(
  desk: Desk,
  question: Question<Task>,
  { key, reply }: { key: TurnKey; reply: AgentReply },
): AgentAnswers[Task] | undefined {
  const { costUsd } = reply
  try {
    const answer = readAnswer(question.task, reply.answer, question.scope)
    close(desk, key, { state: 'received', failure: '', costUsd, reply })
    return answer
  } catch (error) {
    if (!(error instanceof InvalidAnswer)) throw error
    const failure = `Resposta recusada: ${error.message}`
    close(desk, key, { state: 'rejected', failure, costUsd, reply })
    return undefined
  }
}

/** The same sources, with the refused answer and the reason when there is one. */
function contextOf(question: Question<AgentTask>, last: AgentTurn | undefined): string {
  if (last?.state !== 'rejected') return JSON.stringify(question.context)
  const respostaRecusada = { motivo: last.failure, resposta: last.text }
  return JSON.stringify({ ...question.context, respostaRecusada })
}

/**
 * Ask one agent and wait for a valid answer. An answer already received is reused, so a restart
 * never pays for it again. A refused one may be corrected once, by the same agent.
 */
export async function askAgent<Task extends AgentTask>(
  ports: Ports,
  job: Job,
  attempt: Attempt,
  question: Question<Task>,
): Promise<AgentAnswers[Task]> {
  const desk = { ports, job, attempt }
  const who = agentName(question.role)
  for (;;) {
    const earlier = earlierTurns(desk, question)
    const received = earlier.find((turn) => turn.state === 'received')
    if (received && !received.answer)
      throw new AgentStop('agent-failed', `A resposta gravada de ${who} mudou e não será usada.`)
    if (received) return readAnswer(question.task, JSON.parse(received.text), question.scope)
    refuseRepetition(earlier, who)
    const context = contextOf(question, earlier.at(-1))
    const answered = await call(desk, question, earlier.length + 1, context)
    const answer = settle(desk, question, answered)
    if (answer) return answer
  }
}

/** Ask several agents at the same time. Every call is recorded before the first error leaves. */
export async function askTogether<T>(calls: Promise<T>[]): Promise<T[]> {
  const settled = await Promise.allSettled(calls)
  const failed = settled.find((entry) => entry.status === 'rejected')
  if (failed) throw failed.reason
  return settled.flatMap((entry) => (entry.status === 'fulfilled' ? [entry.value] : []))
}
