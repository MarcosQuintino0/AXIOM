/*
 * Contracts shared by the mission engine, the synthetic laboratory and the screens. Everything
 * here describes the fictional Mercado Demo. No private product ever uses these types.
 */

import type { AgentTurn, CaseProgram } from './agent-model.js'

/** `simulated` is the free, offline and deterministic agent. The others are real clients. */
export type AgentClient = 'simulated' | 'claude' | 'codex'
export type Effort = 'light' | 'moderate' | 'high' | 'maximum'
export type RoleKind = 'coordinator' | 'executor' | 'reviewer'

/** One agent of a team. `number` tells executors apart, starting at 1. */
export interface Role {
  kind: RoleKind
  number: number
  client: AgentClient
}
export interface Team {
  effort: Effort
  roles: Role[]
  limitMinutes: number
  /** Real agents plan and review. Absent in the simulation, which uses the catalog. */
  mode?: 'agents'
}

/** Isolated databases of the laboratory. Only one mission writes to each at a time. */
export type BaseName = 'A' | 'B'
/** What is installed now. The generation changes whenever a base is installed again. */
export interface Installation {
  base: BaseName
  version: string
  generation: number
}

export interface TicketSpec {
  /** Number in the fictional Zoho Sprints, such as `4521`. */
  number: string
  title: string
  summary: string
  description: string
  area: string
  kind: string
  priority: 'high' | 'normal'
  base: BaseName
  version: string
  criteria: string[]
}

export interface Commit {
  sha: string
  repository: string
  module: string
  summary: string
  /** Behaviour that deserves a scenario of its own, such as repeating a request. */
  hazard?: 'retry'
}
/** Commits included in one version of the laboratory. */
export interface Manifest {
  version: string
  commits: Commit[]
}
export interface Rule {
  id: string
  title: string
  text: string
  /** A divergent rule never becomes an expected result. */
  state: 'approved' | 'divergent'
  source: string
}

export interface ImpactItem {
  from: string
  to: string
  reason: string
  reach: 'direct' | 'indirect' | 'outside'
}
/** Computed from the manifest and the module map. It orders tests and is not a probability. */
export interface Impact {
  items: ImpactItem[]
  factors: { label: string; points: number }[]
  /** From 0 to 10. */
  score: number
  priority: 'high' | 'normal'
}

export interface CaseSpec {
  /** Such as `CT-06`. */
  id: string
  title: string
  /** Why the scenario exists: acceptance criterion, rule or commit. */
  origin: string
  priority: 'critical' | 'high' | 'normal'
  /** Rule that gives the expected result. */
  rule: string
  /** The scenario only runs after a person decides this question. */
  question?: string
  /** Agent that proposed the case, such as `Executor 1`. Absent in the catalog. */
  author?: string
  /** Why the agent proposed it, in its own words. */
  reason?: string
  /** Actions and checks that the engine runs. Absent in the catalog. */
  program?: CaseProgram
}
export interface Plan {
  /** Starts at 1. A later version keeps the earlier one readable. */
  version: number
  reason: string
  cases: CaseSpec[]
}

/** Two sources that disagree. Only the scenario that depends on the answer waits. */
export interface QuestionSpec {
  id: string
  caseId: string
  title: string
  sources: { name: string; text: string }[]
  /** What `decide` means. The decision is valid for one mission and never changes a rule. */
  decision: string
}

/** What was compared. Every number comes from records read back from the laboratory. */
export interface Evidence {
  /** Such as `Venda V-104`. */
  subject: string
  expected: string
  observed: string
  matches: boolean
  timeline: { time: string; source: string; text: string }[]
  /** What the evidence does not prove. */
  caution?: string
  /** The rules back neither the match nor the difference. `caution` tells why. */
  unsupported?: true
  /** The laboratory could not answer, so nothing may be concluded. */
  inconclusive?: string
}

/* ---------------------------------------------------------------- laboratory */

/** The closed list of writes. Tickets, guidance and agents never add another one. */
export type LabOperation =
  | { kind: 'create-sale'; key: string; cents: number; installments: number; date: string }
  | { kind: 'cancel-sale'; key: string; sale: string }
  | { kind: 'edit-note'; key: string; sale: string; note: string }
  | { kind: 'send-receipt'; key: string; sale: string }

/** Effect recorded by the laboratory under the key of the operation. */
export interface LabReceipt {
  key: string
  /** Sale that was created or changed. */
  sale: string
  time: string
  text: string
}
export interface Sale {
  id: string
  payment: string
  cents: number
  date: string
  note: string
  state: 'paid' | 'cancelled'
  installments: { number: number; cents: number }[]
}
export interface Refund {
  id: string
  payment: string
  cents: number
  time: string
}
export interface Movement {
  id: string
  sale: string
  payment: string
  /** Positive for the payment and negative for a refund credit. */
  cents: number
  time: string
}

/** Reads never change the laboratory. */
export interface LabReader {
  sale(id: string): Sale | undefined
  /** Requests accepted by the local gateway for a payment. */
  refunds(payment: string): Refund[]
  movements(sale: string): Movement[]
  history(sale: string): { time: string; text: string }[]
  /** Sales between two dates, both included. */
  salesBetween(from: string, to: string): Sale[]
  /** Search of the product, with the behaviour of the installed version. */
  search(text: string): Sale[]
  receipts(sale: string): { id: string; time: string }[]
}
/** Synthetic laboratory. It keeps its own database, so an effect survives a crash. */
export interface Laboratory {
  installation(base: BaseName): Installation
  /** Install a version: the base is restored and gets a new generation. */
  install(base: BaseName, version: string): Installation
  reader(base: BaseName): LabReader
  /** Apply one write. The same key never produces a second effect. */
  execute(base: BaseName, operation: LabOperation): Promise<LabReceipt>
  /** Effect of an operation, or undefined when it never happened. */
  find(base: BaseName, key: string): LabReceipt | undefined
  close(): void
}

/** An operation without its key: the engine creates it from the attempt, case and round. */
type Keyless<T> = T extends unknown ? Omit<T, 'key'> : never
export type LabRequest = Keyless<LabOperation>

/** What a scenario may do. The engine records the intention before each write. */
export interface CaseTools {
  lab: LabReader
  /**
   * Apply writes as one recorded step. More than one request means they are sent at the same
   * time. `step` is unique in the scenario.
   */
  act(step: string, requests: LabRequest[]): Promise<LabReceipt[]>
}
export interface Scenario {
  spec: CaseSpec
  /** Rehearse a lost answer the first time this step runs. The effect does happen. */
  loseAnswerAt?: string
  run(tools: CaseTools): Promise<Evidence>
}

/** Synthetic sources of Mercado Demo. Pure data and deterministic functions. */
export interface Catalog {
  tickets: readonly TicketSpec[]
  /** Version that says it fixes the defect of ticket 4521. */
  fixedVersion: string
  manifest(version: string): Manifest
  rules(ticket: string): Rule[]
  question(ticket: string): QuestionSpec | undefined
  impact(ticket: string, version?: string): Impact
  /** Plan 1 comes from the ticket and rules. Plan 2 exists only when a commit asks for it. */
  plans(ticket: string): Plan[]
  scenario(ticket: string, caseId: string): Scenario | undefined
  /** Hypothesis of the simulated agent. It is always shown as a suggestion. */
  suggestion(ticket: string, role: RoleKind): string
}

/* ------------------------------------------------------------------- missions */

export type AttemptStatus =
  'queued' | 'running' | 'recovering' | 'paused' | 'ended' | 'cancelled' | 'error'
/** The result of QA is independent of how the execution ended. */
export type Outcome = 'passed' | 'failed' | 'unknown'
export type Phase = 'ticket' | 'sources' | 'impact' | 'plan' | 'run' | 'review' | 'verdict'
/** Why an attempt ended without a complete conclusion. Empty when it reached the verdict. */
type EndReason =
  | ''
  | 'environment-changed'
  | 'time-limit'
  | 'cancelled'
  | 'error'
  /** A real agent gave no usable answer. */
  | 'agent-failed'
  /** The cost limit of the investigation was reached. */
  | 'budget'

export interface CaseResult {
  caseId: string
  role: 'executor' | 'reviewer'
  /** Such as `Executor 1`. */
  agent: string
  /** 1 is the first execution. A later round uses new, restored data. */
  round: number
  status: Outcome
  evidence: Evidence
  /** SHA-256 of the evidence, checked before it supports a report. */
  digest: string
  time: string
}
export type CaseStatus =
  | 'pending'
  | 'running'
  /** Failed once and waits for the reproduction. */
  | 'analysis'
  /** Waits for a person to decide a rule. */
  | 'waiting'
  | Outcome
export interface CaseView {
  spec: CaseSpec
  status: CaseStatus
  results: CaseResult[]
  /** Reason in one sentence when there is no conclusion. */
  note: string
}
export interface MissionEvent {
  /** Grows in the whole database. */
  seq: number
  time: string
  phase: Phase
  /** Such as `Zoho simulado`, `Git`, `Laboratório A`, `Motor`. */
  source: string
  text: string
}
export interface GuidanceView {
  text: string
  sent: string
  /** Empty until a step receives it. */
  received: string
  phase: Phase | ''
}
export interface QuestionView {
  spec: QuestionSpec
  state: 'open' | 'kept' | 'decided' | 'expired'
  answered: string
}
export interface AdviceView {
  role: Role
  phase: Phase
  /** `interrupted` means that the answer was lost and the call was not repeated. */
  state: 'simulated' | 'requested' | 'received' | 'failed' | 'interrupted'
  text: string
  time: string
}
export type ReviewState = 'none' | 'pending' | 'confirmed' | 'diverged'

export interface AttemptSummary {
  id: string
  ticket: string
  number: number
  kind: 'investigation' | 'retest'
  /** Attempt whose defect is being retested. */
  origin: string
  title: string
  ticketNumber: string
  version: string
  base: BaseName
  generation: number
  team: Team
  status: AttemptStatus
  /** A pause or cancellation waits for the current step to finish. */
  wish: '' | 'pause' | 'cancel'
  phase: Phase
  /** Undefined until the attempt ends. */
  outcome: Outcome | undefined
  reason: EndReason
  /** What a queued attempt waits for. */
  waitingFor: '' | 'slot' | 'base'
  /** Active time, without pauses and queue. */
  usedMs: number
  created: string
  ended: string
  review: ReviewState
  counts: { passed: number; failed: number; unknown: number; total: number }
  /** A question that still changes the result. */
  questionOpen: boolean
  /** When a person marked the result as read. Absent until then. */
  readAt?: string
}
export interface AttemptView extends AttemptSummary {
  cases: CaseView[]
  plans: Plan[]
  events: MissionEvent[]
  guidance: GuidanceView[]
  question: QuestionView | undefined
  advice: AdviceView[]
  impact: Impact | undefined
  /** Phases already recorded, in order. */
  done: Phase[]
  /** What stays out of the conclusion. */
  limits: string[]
  /** Calls to real agents, oldest first. Absent in the simulation. */
  turns?: AgentTurn[]
  /** Cases that the real reviewer wrote and the laboratory executed. */
  reviewCases?: CaseView[]
  /** Sum of the costs that the client informed, in dollars. */
  spentUsd?: number
}

/** Where a real ticket lives. Absent in the simulation, whose tickets exist only here. */
export interface TicketSource {
  /** Address given by the source itself. It is never guessed from the number. */
  url: string
  /** Origins that the configuration allows, such as `https://sprints.zoho.com`. */
  origins: readonly string[]
}

export interface TicketView {
  /** Arrival, such as `4521-1`. Receiving the ticket again creates another one. */
  id: string
  sequence: number
  received: string
  spec: TicketSpec
  source?: TicketSource
  /** Newest first. */
  attempts: AttemptSummary[]
}

/** `note` only exists in older records. A release note now belongs to its ticket. */
export type PublicationKind = 'report' | 'note'
type PublicationState = 'draft' | 'sending' | 'uncertain' | 'confirmed'
/** Text for the fictional Zoho or for the local version portal. */
export interface Publication {
  id: string
  kind: PublicationKind
  attempt: string
  ticketNumber: string
  version: string
  target: string
  text: string
  /** Names of the evidence that goes along. */
  attachments: string[]
  /** SHA-256 of target, version, text and attachments. The approval is bound to it. */
  digest: string
  state: PublicationState
  approved: string
  /** Such as `Z-0038`. Empty until the destination confirms. */
  receipt: string
}

/** Fictional destination, with its own database. It stands for Zoho and the version portal. */
export interface Destination {
  /** The same operation never creates a second post. */
  deliver(operation: string, publication: Publication): { receipt: string; digest: string }
  find(operation: string): { receipt: string; digest: string } | undefined
  close(): void
}

/** What the screens may read. They never change anything. */
export interface MissionReads {
  tickets(): TicketView[]
  /** Newest arrival of each number, and earlier ones by their own ID. */
  ticket(id: string): TicketView | undefined
  /** Newest first, up to 100. */
  attempts(): AttemptSummary[]
  attempt(id: string): AttemptView | undefined
  /** The text prepared for an attempt. It exists only when the evidence supports it. */
  publication(attempt: string, kind: PublicationKind): Publication | undefined
  installation(base: BaseName): Installation
  /** Something is queued or running. */
  busy(): boolean
  readonly catalog: Catalog
  /** Real clients may be chosen, because the operator enabled them. */
  readonly allowAssistant: boolean
  /** Real investigations may be started. Absent when the operator did not accept the cost. */
  readonly realAgents?: { limitUsd: Readonly<Record<Effort, number>> }
}

/** A refused action, with a sentence for the person. */
export class Refusal extends Error {}

export const phases: readonly Phase[] = [
  'ticket',
  'sources',
  'impact',
  'plan',
  'run',
  'review',
  'verdict',
]
