/*
 * Contracts of the failure laboratory. A declarative screen test runs in a real browser against
 * the synthetic Mercado Demo, and an investigation explains why it failed. Nothing here reads a
 * private product.
 */

/** Two versions of the synthetic screens. The second one renamed the balance field. */
export type ScreenRevision = 41 | 42

export type Step =
  | { id: string; action: 'open'; screen: 'sale' | 'orders' }
  | { id: string; action: 'click'; field: string }
  | { id: string; action: 'fill'; field: string; value: string }
  /** Compare the text of one field. It is always the last step. */
  | { id: string; action: 'expect'; field: string; expected: string }

/** A test as data. There is no code in it, so a proposal can never bring code either. */
export interface TestSpec {
  id: string
  title: string
  file: string
  rule: { id: string; text: string }
  /** What the product must answer without the screen, used to check the rule on its own. */
  truth: 'balance' | 'search' | 'note'
  steps: Step[]
  /** Without this step the test must fail. It proves that the check can still see an error. */
  trigger: string
}

/** How a run ended. Only a compared value or an absent field says something about the test. */
export type FailureKind = '' | 'missing-field' | 'different-value' | 'environment'
export interface ScreenField {
  id: string
  label: string
  text: string
}
interface StepRun {
  id: string
  text: string
  status: 'passed' | 'failed' | 'skipped'
  ms: number
}
/** The same rule checked in the records of the product, without the screen. */
export interface Truth {
  subject: string
  expected: string
  observed: string
  matches: boolean
}
/** The synthetic sale of a run, read back from the laboratory after it was created. */
export interface SaleData {
  cents: number
  installments: number
  note: string
}
/** One real execution of one test in the browser. */
export interface TestRun {
  spec: string
  /** SHA-256 of the specification that ran. */
  digest: string
  screen: ScreenRevision
  version: string
  sale: string
  /** Absent when no sale was created and in a record from before it was kept. */
  data?: SaleData
  status: 'passed' | 'failed'
  kind: FailureKind
  expected: string
  observed: string
  steps: StepRun[]
  /** Fields that the page really had when the test stopped. */
  fields: ScreenField[]
  /** Undefined when the test stopped before its comparison, because the records prove nothing. */
  truth: Truth | undefined
  /** Identifier of the screenshot, or empty. */
  screenshot: string
  started: string
  ms: number
}

export interface PipelineRecord {
  id: number
  screen: ScreenRevision
  version: string
  status: 'running' | 'success' | 'failed' | 'canceled'
  started: string
  ended: string
  tests: TestRun[]
  /**
   * Specifications of this run, kept with it because the automation changes later. Absent only in
   * a record from before they were kept, when the current suite does not have the same digests.
   */
  suite?: TestSpec[]
  /** Browser that ran the tests, or the reason why none opened. */
  browser: string
}

export type Cause = 'automation' | 'product' | 'environment' | 'inconclusive'

/** Closed list of checks. The agent picks from it and never adds another one. */
export type CheckName = 'repeat' | 'records' | 'fields' | 'previous-screen'
export interface SuggestedCase {
  title: string
  reason: string
  expected: string
  /** `none` means that the laboratory has no such check: the case stays as a suggestion. */
  check: CheckName | 'none'
}
export interface CheckResult {
  check: CheckName
  title: string
  expected: string
  observed: string
  matches: boolean
  /** Run that gave this result. */
  run: TestRun
}
export interface FieldChange {
  step: string
  from: string
  to: string
}

/** What one call to the agent returned, exactly as it came. */
export interface AgentAnswer {
  task: 'hypothesis' | 'diagnosis'
  state: 'requested' | 'received' | 'rejected' | 'failed'
  /** Full answer of the agent. It is never edited or summarised. */
  raw: string
  /** Text outside the structured answer, when there is any. */
  remark: string
  /** Why the engine refused the answer, or why the call failed. */
  problem: string
  model: string
  session: string
  ms: number
  /** Undefined means unknown, never zero. */
  costUsd: number | undefined
  started: string
}
export interface Hypothesis {
  understanding: string
  hypothesis: string
  cases: SuggestedCase[]
}
export interface Diagnosis {
  cause: Cause
  explanation: string
  evidence: string[]
  gaps: string[]
  change: FieldChange | undefined
}

/** A change tried on a disposable copy in memory. The original is never written. */
export interface Correction {
  state: 'validated' | 'rejected' | 'refused'
  /** Sentence of the engine. */
  reason: string
  change: FieldChange
  original: { before: string; after: string; lines: string[] }
  /** Undefined when the change was refused before any copy existed. */
  copy: { digest: string; lines: string[] } | undefined
  /** Runs of the copy, with new data in each one. */
  runs: TestRun[]
  /** Run of the copy without the trigger. It must fail. */
  control: TestRun | undefined
}
export interface Conclusion {
  cause: Cause
  text: string
  /** Records that support the conclusion. */
  basis: string[]
  /** Whether the agent reached the same cause. */
  agrees: boolean
}

export type InvestigationStatus =
  'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted'
export type InvestigationPhase =
  'evidence' | 'hypothesis' | 'checks' | 'diagnosis' | 'correction' | 'conclusion'

/** One failed test of one pipeline. */
export interface FailureRecord {
  /** Such as `2-saldo-apos-cancelamento`. */
  id: string
  project: string
  pipeline: number
  job: number
  spec: TestSpec
  run: TestRun
  /** Earlier results of the same test, newest first. */
  history: { pipeline: number; screen: ScreenRevision; status: TestRun['status']; time: string }[]
}
export interface InvestigationView {
  id: string
  failure: FailureRecord
  status: InvestigationStatus
  phase: InvestigationPhase
  created: string
  ended: string
  /** When a person marked the result as reviewed. Absent until then. */
  readAt?: string
  /** Why it ended without a conclusion. */
  problem: string
  answers: AgentAnswer[]
  hypothesis: Hypothesis | undefined
  checks: CheckResult[]
  diagnosis: Diagnosis | undefined
  correction: Correction | undefined
  conclusion: Conclusion | undefined
  events: { time: string; phase: InvestigationPhase; source: string; text: string }[]
}
/** A failure with its newest investigation, if there is one. */
export interface FailureView extends FailureRecord {
  investigation: { id: string; status: InvestigationStatus; cause: Cause | undefined } | undefined
}
