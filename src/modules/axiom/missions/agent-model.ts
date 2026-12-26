/*
 * Contracts of a real investigation. The agent writes the analysis and proposes cases with a
 * closed list of actions and checks. Only the engine runs them in the laboratory.
 */
import type { Agent } from '../claude-agent.js'
import type { CaseSpec, Effort, ImpactItem, Outcome, Phase, Role } from './model.js'

/** `sale` is a name given by the agent, such as `venda1`. The laboratory creates the real one. */
export type ProgramStep =
  | { action: 'create-sale'; sale: string; cents: number; installments: number; date: string }
  /** `simultaneous` requests are sent at the same time. */
  | { action: 'cancel-sale'; sale: string; simultaneous: number }
  | { action: 'edit-note'; sale: string; note: string }
  | { action: 'send-receipt'; sale: string }

export type CountCheck =
  'refund-count' | 'refund-total' | 'credit-count' | 'balance' | 'receipt-count'

/** What the engine reads back. The expected value comes from the agent, the observed never does. */
export type ProgramCheck =
  /** `refund-total` and `balance` are in cents. */
  | { check: CountCheck; sale: string; expected: number }
  | { check: 'sale-state'; sale: string; expected: 'paid' | 'cancelled' }
  | { check: 'note'; sale: string; expected: string }
  | { check: 'installments'; sale: string; expected: number[] }
  | { check: 'history-contains'; sale: string; text: string; expected: boolean }
  | { check: 'found-by-search'; sale: string; text: string; expected: boolean }
  | { check: 'in-period'; sale: string; from: string; to: string; expected: boolean }

export interface CaseProgram {
  steps: ProgramStep[]
  checks: ProgramCheck[]
}

/** A case written by an agent, before the engine numbers it. */
export interface AgentCase extends CaseProgram {
  title: string
  reason: string
  /** Approved rule, such as `FIN-018`, or acceptance criterion, such as `aceite-1`. */
  basis: string
  priority: CaseSpec['priority']
}

export type AgentTask = 'analyze' | 'plan' | 'assess' | 'challenge' | 'judge'

export interface AgentAnswers {
  analyze: {
    task: 'analyze'
    analysis: string
    impact: ImpactItem[]
    assignments: { executor: number; focus: string }[]
  }
  plan: { task: 'plan'; summary: string; cases: AgentCase[] }
  assess: {
    task: 'assess'
    summary: string
    readings: { caseId: string; verdict: Outcome; explanation: string }[]
  }
  /** Cases of the reviewer, written without seeing any plan or result. */
  challenge: { task: 'challenge'; summary: string; cases: AgentCase[] }
  judge: {
    task: 'judge'
    opinion: string
    decisions: { caseId: string; agrees: boolean; reason: string }[]
  }
}
export type AgentAnswer = AgentAnswers[AgentTask]

/** One call to a real agent, recorded before it starts. */
export interface AgentTurn {
  id: string
  role: Role
  phase: Phase
  task: AgentTask
  /** Grows when a refused or interrupted answer is asked again. */
  round: number
  state: 'requested' | 'received' | 'rejected' | 'failed' | 'interrupted'
  /** The whole answer as the agent wrote it. */
  text: string
  /** Words outside of the structured answer. */
  remark: string
  /** The answer after validation. It exists only when it was accepted. */
  answer: AgentAnswer | undefined
  /** Why there is no usable answer, written by the engine. */
  failure: string
  /** SHA-256 of `text`. */
  digest: string
  model: string
  session: string
  durationMs: number
  /** Estimate of the client. Undefined means unknown and never zero. */
  costUsd: number | undefined
  started: string
  ended: string
}

/** Real agents, given only when the operator accepted the cost. */
export interface MissionAgents {
  ask: Agent
  /** Limit of one investigation, by effort. */
  limitUsd: Readonly<Record<Effort, number>>
}
