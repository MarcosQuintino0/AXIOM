import type { Requirement, RequirementProof } from './model.js'
import type { ProofView, RequirementView } from './reports.js'

/** Describe a requirement by its labels, replacing the expected value with its type. */
export function viewRequirement(item: Requirement): RequirementView {
  const { expected, subject } = item
  const type = typeof expected === 'string' ? 'text' : typeof expected
  const literal = type === 'text' || type === 'number' || type === 'boolean' ? type : 'null'
  return {
    id: item.id,
    rule: item.rule,
    revision: item.revision,
    operation: item.operation,
    family: item.family,
    kind: item.kind,
    condition: item.condition,
    step: item.step,
    stage: subject.stage,
    target: subject.target,
    field: subject.field,
    entity: item.entity ?? null,
    expectedType: item.expectedFrom ?? literal,
    times: item.times,
    mandatory: item.mandatory,
    case: item.case,
    protects: item.protects ?? null,
    ...(item.critical && { critical: item.critical }),
  }
}

/** Expose an assessed requirement without observed or expected values. */
export function viewProof({ requirement, state, reason, attempts }: RequirementProof): ProofView {
  return { requirement: viewRequirement(requirement), state, reason, attempts }
}

/** Order labels by code unit, so that the result does not depend on the machine's locale. */
export function compareText(left: string, right: string) {
  if (left === right) return 0
  return left < right ? -1 : 1
}
