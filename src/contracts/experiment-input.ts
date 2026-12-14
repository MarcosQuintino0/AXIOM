/** A declarative step whose action-specific fields are validated during execution. */
export type ExperimentStepInput = Record<string, unknown>

/** Reads an approved database projection requested by an experiment step. */
export type DatabaseReader = (step: ExperimentStepInput) => unknown

/** Inputs to a browser experiment. Steps are validated as they run. */
export interface ExperimentOptions {
  url?: unknown
  steps?: readonly unknown[] | undefined
  outDir?: string | undefined
  timeoutMs?: number | undefined
  databaseReader?: DatabaseReader | undefined
}
