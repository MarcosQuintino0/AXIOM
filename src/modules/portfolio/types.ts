import type { Observation, Operation, PropertyPath } from '../../contracts/planning.js'
import type { RunContext } from '../../core/types.js'
import type { ComparisonModels } from '../challenges.js'
import type { InteractionGroups } from '../interactions.js'
/** Reference to a numbered step in a sealed run. */
export interface StepRef {
  run: string
  step: number
}

interface OperationEvidence extends Operation {
  probes: number
  checks: number
  probe?: StepRef
  check?: StepRef & { source: number; outcome: 'passed' | 'failed' }
}

export interface OperationAudit extends OperationEvidence {
  shapes: Set<string>
  booleanResults: Set<boolean>
  groups: InteractionGroups
  models: ComparisonModels
}

/** Observed operation coverage and the evidence behind it. */
export interface OperationSummary extends OperationEvidence {
  bodyShapes: number
  onlyBoolean?: boolean | undefined
  status: 'verified' | 'probed' | 'unprobed'
}

export interface SourceValue {
  source: Observation
  path: PropertyPath
  value: unknown
}

export type PortfolioContext = Pick<RunContext, 'state' | 'mission'> & { dir?: string }
