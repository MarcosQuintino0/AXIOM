/* Contracts of the autonomous investigation. A check is known by its index in the input, from zero. */
import type { Observation } from '../probes.js'

export type Verdict = Observation['status']

/** What the operator authorized. Neither the ticket nor the agent can add a check or raise the limit. */
export interface InvestigationInput {
  request: string
  criteria: string[]
  checks: { name: string; expected: string }[]
  /** Checks that may be read in total, from 1 to the number of checks and never above 12. */
  limit: number
}

/** Verdict on the request within what was read. It never approves the ticket as a whole. */
export interface InvestigationReport {
  /** Checks with an observation, in the same order as `observations`. */
  selected: number[]
  observations: Observation[]
  verdict: Verdict
  summary: string
  limitations: string[]
}

/** Part of the request without proof. A critical one prevents a pass. */
export interface Gap {
  text: string
  critical: boolean
}

export interface Plan {
  goal: string
  /** An essential check must be confirmed before a pass. It is declared before any result is known. */
  selected: { id: number; essential: boolean; reason: string }[]
  /** Gaps declared before the last reading, including those of a judgement that asked for more. */
  gaps: Gap[]
}

export type Relation = 'decides' | 'related' | 'unrelated'

export interface Judgement {
  verdict: Verdict
  /** Criteria that support the verdict, by index. */
  basis: number[]
  explanation: string
  readings: { id: number; relation: Relation }[]
  gaps: Gap[]
  /** Other checks to read before the verdict counts. */
  more: number[]
}

export interface Reading {
  id: number
  observation: Observation
  /** Result supported by the recorded values, which may be weaker than the recorded status. */
  outcome: Verdict
}

/** Everything known about one investigation. */
export interface CaseFile {
  input: InvestigationInput
  plan: Plan
  readings: Reading[]
}
