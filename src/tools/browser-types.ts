import type { BrowserContext, Page } from 'playwright'

import type { DatabaseReader } from '../contracts/experiment-input.js'
import type { createNetworkControls } from './network-controls.js'

export type {
  DatabaseReader,
  ExperimentOptions,
  ExperimentStepInput as ExperimentStep,
} from '../contracts/experiment-input.js'

/** The supported independent browser sessions in one experiment. */
export type SessionName = 'primary' | 'secondary'

/** Identifies the setup, action, or snapshot associated with a result. */
export interface ExperimentStage {
  step: number
  action: string
  session?: SessionName | undefined
}

/** Output from a completed step, including its optional saved value. */
export interface ExperimentObservation extends ExperimentStage {
  durationMs: number
  value: unknown
  saveAs: string | undefined
}

/** The observed operands of a comparison. */
export interface AssertionDetails {
  operator: string
  actual: unknown
  expected: unknown
}

/** Details of the failed assertion or execution stage. */
export interface ExperimentError extends ExperimentStage, Partial<AssertionDetails> {
  durationMs: number
  message: string
}

/** Paths to the evidence files written during an experiment. */
export interface ExperimentArtifacts {
  screenshot?: string
  trace?: string
  traces?: Partial<Record<SessionName, string>>
  log?: string
}

/** A browser, proxy, or evidence collection event. */
export interface ExperimentLog {
  type: string
  message: string
}

/** The page identity and bounded accessibility tree collected as evidence. */
export interface BrowserSnapshot {
  url: string
  title: string
  aria: string
  truncated: boolean
}

/** Evidence and outcome for a single experiment run. */
export interface ExperimentResult {
  status: 'passed' | 'failed' | 'error'
  observations: ExperimentObservation[]
  finalSnapshot: BrowserSnapshot | undefined
  error: ExperimentError | undefined
  unsettledNetwork: { session: SessionName; message: string }[] | undefined
  artifacts: ExperimentArtifacts
  logs: ExperimentLog[]
  droppedLogs: number
  durationMs: number
}

/** Records diagnostic events from the browser, proxy, and cleanup. */
export type BrowserLog = (type: string, message: unknown) => void

/** Playwright resources required by an action in an open session. */
export interface OpenSession {
  page: Page
  context: BrowserContext
  network: ReturnType<typeof createNetworkControls>
}

/** Inputs shared by declarative actions within one running step. */
export interface StepContext extends OpenSession {
  base: URL
  saved: ReadonlyMap<string, unknown>
  directory: string
  index: number
  timeout: number
  databaseReader: DatabaseReader | undefined
}
