/* Contracts of the delivery: what a person reviews, exports or proposes. Nothing is sent. */
import type { MissionReads, Outcome } from '../../missions/model.js'
import type { ProofVault } from '../vault.js'

/** What the delivery reads from the missions. `Missions` satisfies it. */
export interface DeliveryDesk extends Pick<MissionReads, 'attempt' | 'catalog'> {
  readonly proofs?:
    | Pick<ProofVault, 'of' | 'open' | 'keep' | 'recall' | 'keys' | 'area' | 'damaged' | 'orphans'>
    | undefined
}

export type DeliveryFormat = 'summary' | 'pdf' | 'word' | 'zip'
export interface DeliveryFile {
  name: string
  type: string
  body: Buffer
}

export interface DeliveryAttachment {
  id: string
  caseId: string
  label: string
  kind: 'image' | 'video' | 'trace' | 'api' | 'steps'
  bytes: number
  selected: boolean
  /** An attachment that expired or was removed can never be selected. */
  available: boolean
  /** Why it is not available. Empty otherwise. */
  note: string
}

/**
 * What a case is for the ticket: a failure of the plan, the same failure repeated by the reviewer,
 * a failure that does not answer the ticket, a success, or nothing that may be concluded.
 */
export type CaseStanding = 'failure' | 'repeated' | 'additional' | 'passed' | 'inconclusive'

export interface DeliveryCase {
  id: string
  title: string
  /** Acceptance criterion, rule or commit that asked for the case. */
  origin: string
  rule: string
  status: Outcome
  /** The status in words, such as `Falhou em 2 de 2 execuções`. */
  result: string
  subject: string
  expected: string
  observed: string
  steps: string[]
  /** What this case does not prove. */
  cautions: string[]
  /** It failed outside of what the ticket or the retest were checking. */
  additional: boolean
  standing: CaseStanding
  /** What this case proves, and what it does not. */
  proves: string
}

/** The conclusion of one agent, in its own words. It is an opinion and never a proof. */
export interface AgentReading {
  /** Who wrote it and when, such as `Executor 1, leitura dos resultados`. */
  title: string
  text: string
}

/** The source analysis of the mission, when an authorized source exists. */
export interface SourceSummary {
  /** What this source is and what it is not. */
  notice: string
  repositories: string[]
  reached: string[]
  gaps: string[]
}

/** The delivery under review.Every text is already protected. */
export interface DeliveryView {
  attempt: string
  title: string
  ticketNumber: string
  version: string
  text: string
  /** A person saved this text. */
  edited: boolean
  /** The evidence changed after the text was saved. */
  outdated: boolean
  /** Covers the text, the selection and the evidence. Every action asks for it. */
  digest: string
  /** The attempt ended with a verdict. */
  ready: boolean
  /** Why it cannot be exported. */
  blockers: string[]
  headline: string
  /** `passed` only when nothing contradicts it, such as an additional finding. */
  verdict: Outcome
  cases: DeliveryCase[]
  coverage: string[]
  /** What was not proved. It matters even when everything passed. */
  limits: string[]
  /** What the agents wrote at the end, apart from the limits of the engine. */
  readings: AgentReading[]
  sources: SourceSummary | undefined
  attachments: DeliveryAttachment[]
}

export interface RetestComparison {
  origin: string
  retest: string
  /** Versions. */
  from: string
  to: string
  /** Every case that failed was repeated with the same steps, checks and rule. */
  comparable: boolean
  summary: string
  cases: {
    /** ID in the investigation that found the failure. The retest may use it for another test. */
    caseId: string
    title: string
    /** The same test in the retest or, when it was not repeated, the original proof. */
    proof: { attempt: string; caseId: string; version: string }
    before: string
    after: string
    verdict: 'fixed' | 'still-failing' | 'regressed' | 'kept' | 'not-comparable'
    reason: string
  }[]
}

export type ProposalKind = 'regression' | 'library'
/** One execution of a regression in a laboratory of its own. */
export interface ProposalRun {
  version: string
  /** What proves the test: it fails where the defect was seen and passes where it is fixed. */
  wanted: 'passed' | 'failed'
  status: Outcome
  expected: string
  observed: string
  time: string
}
/** A suggestion that waits for a person. Accepting it never changes a suite or the library. */
export interface Proposal {
  id: string
  attempt: string
  caseId: string
  kind: ProposalKind
  title: string
  /** The part that a person may edit. */
  text: string
  /** Protected JSON of the test or of the cited rule. */
  content: string
  state: 'pending' | 'accepted' | 'rejected'
  digest: string
  created: string
  reviewed: string
  note: string
  runs: ProposalRun[]
  /** Why it cannot be accepted yet. */
  blockers: string[]
}
