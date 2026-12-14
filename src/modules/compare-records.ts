import type { ArtifactReceipt } from './compare-scope.js'
interface CapturedObservation {
  step: number
  action: string
  value?: unknown
  durationMs?: number | undefined
}

interface CapturedError {
  message?: string
  step?: number
  action: string
  actual?: unknown
  expected?: unknown
  operator?: string
}

/** Runner evidence consumed by the comparison, including recordings from older runs. */
export interface ComparisonRunResult {
  status: string
  observations?: readonly CapturedObservation[] | undefined
  finalSnapshot?: unknown
  durationMs?: number | undefined
  unsettledNetwork?: readonly unknown[] | undefined
  error?: CapturedError | undefined
}

/** Replay metadata used to locate observations and verify evidence. */
export interface ComparisonExecution {
  side: string
  indexes: readonly number[]
  artifactsVerified?: boolean | undefined
  result?: ComparisonRunResult | undefined
  origin?: string | undefined
  layoutStep?: number | undefined
  versionStep?: number | undefined
  version?: string | undefined
  artifacts?: Record<string, ArtifactReceipt> | undefined
  attempt?: number | undefined
  status?: string | undefined
}

export type ExecutionGroups = readonly [
  readonly ComparisonExecution[],
  readonly ComparisonExecution[],
]
