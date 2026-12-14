import type { ComparisonStatus } from '../../contracts/comparison.js'
import type { PropertyPath } from '../../contracts/planning.js'
import type { pixelDiff, ScreenshotRegion } from '../../tools/visual-diff.js'
import type { ExecutionGroups } from '../compare-records.js'
import type {
  ArtifactReceipt,
  ComparisonPrecondition,
  ComparisonStep,
  VersionCheck,
} from '../compare-scope.js'

export type ComparisonPoint = number | 'screenshot' | 'accessibility' | 'layout' | 'duration'
export type ComparisonMode = 'exact' | 'unordered'

export interface ComparisonRule {
  source: string
  expectation: 'preserve' | 'change'
  baseline?: unknown
  candidate?: unknown
}

export interface VisualOptions {
  channelTolerance: number
  maxChangedRatio: number
  maxNoiseRatio: number
  region: ScreenshotRegion | undefined
}

export interface TimingOptions {
  maxIncreaseMs: number
  maxIncreaseRatio: number
}

export interface ComparisonCheck {
  id: string
  at: ComparisonPoint
  layer: string
  path?: PropertyPath | undefined
  mode?: ComparisonMode | undefined
  rule?: ComparisonRule | undefined
  visual?: VisualOptions | undefined
  timing?: TimingOptions | undefined
}

/** Inputs required to assess a pair of groups of repeated executions. */
export interface ComparisonInput {
  checks: readonly ComparisonCheck[]
  steps: readonly ComparisonStep[]
  assertionSource?: string | undefined
  fixture: { preconditions: readonly ComparisonPrecondition[] }
  versionCheck?: VersionCheck | undefined
  groups: ExecutionGroups
  directory?: string | undefined
  saveDiff?: ((name: string, bytes: Buffer) => ArtifactReceipt) | undefined
}

export interface Verdict {
  status: ComparisonStatus
  reason: string
}

type PixelMetrics = ReturnType<typeof pixelDiff>['metrics']

export interface VisualEvidence extends PixelMetrics {
  baselineNoise: number
  candidateNoise: number
  crossPixelRatio: { min: number; max: number }
  baselineHash: string
  candidateHash: string
  difference: ArtifactReceipt | undefined
}

export interface TimingSummary {
  samples: number[]
  min: number
  median: number
  max: number
}

interface TimingMetrics {
  baseline: TimingSummary
  candidate: TimingSummary
  medianDeltaMs: number
  medianDeltaRatio: number | null
}

export type TimingReport = Verdict & Partial<TimingMetrics> & { source?: string | undefined }

/** One assessed check in a comparison report. */
export interface ComparisonObservation extends Verdict {
  id: string
  at: ComparisonPoint
  layer: string
  source?: string | undefined
  baseline?: unknown
  candidate?: unknown
  changedPaths?: PropertyPath[]
  aria?: { removed: string[]; added: string[] } | undefined
  visual?: VisualEvidence
  medianDeltaMs?: number
  medianDeltaRatio?: number | null
}

/** Keep verdicts explicit when observations are missing, unstable or unexpected. */
export function verdict(status: ComparisonStatus, reason: string): Verdict {
  return { status, reason }
}
