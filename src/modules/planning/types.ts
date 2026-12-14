import type { RunContext } from '../../core/types.js'

export type PlanningContext = Pick<RunContext, 'state' | 'mission'> & { dir?: string }
export interface RiskInput {
  title?: unknown
  reason?: unknown
  priority?: unknown
  area?: unknown
  source?: unknown
  after?: string[]
  origin?: string
  flow?: unknown
}

export interface PlanningInput {
  auto?: boolean
  risks?: RiskInput[]
  operations?: unknown
}
