import type { ExperimentPlan } from '../../contracts/planning.js'
import { isRecord, requireThat } from '../../core/shared/assertions.js'

/**
 * Check only the container shared by direct plans and matrix expansion.
 * Planning checks links and budgets before reservation. The runner checks each
 * action as it is reached, preserving evidence from earlier steps on rejection.
 */
export function planEnvelope(value: unknown, message: string): ExperimentPlan {
  requireThat(isRecord(value) && Array.isArray(value.steps), message)
  // type rationale: ExperimentPlan is the staged runner input. Checking action-specific fields here would erase failed attempts from the session.
  return value as ExperimentPlan
}
