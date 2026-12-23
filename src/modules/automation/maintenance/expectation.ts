import type { Reading } from '../api/capture/runner/api-capture-model.js'
import type { Requirement } from './model.js'

type Expectation = Pick<Requirement, 'expected' | 'expectedFrom'>

/** Comparable form of what a requirement expects. A dynamic one never equals a literal. */
export function expectationKey({ expected, expectedFrom }: Expectation) {
  return JSON.stringify(expectedFrom ? { from: expectedFrom } : [expected])
}

/**
 * Whether a reading compared against what the requirement expects. A dynamic expectation is the
 * identity bound to the entity of this same reading, so no literal is ever stored for it. A reading
 * that observed another identity counts only when the capture itself recorded the mismatch.
 */
export function comparesExpectation(requirement: Expectation, reading: Reading) {
  if (!requirement.expectedFrom) return reading.expected === requirement.expected
  const { entity, outcome } = reading
  if (!entity || reading.expected !== entity.expected) return false
  return outcome === 'entity-mismatch' || entity.actual === entity.expected
}
