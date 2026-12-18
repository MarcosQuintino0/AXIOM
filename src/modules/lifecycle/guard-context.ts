import type { ExperimentStepInput } from '../../contracts/experiment-input.js'
import { isRecord } from '../../core/shared/assertions.js'

type Steps = readonly ExperimentStepInput[]

function changesDocument(step: ExperimentStepInput) {
  return ['reload', 'navigate', 'session'].includes(String(step.action))
}

/** A guard in the final document cannot be discharged by an earlier document. */
export function documentDistance(steps: Steps, assertion: number, central: number) {
  return steps.slice(assertion, central - 1).filter(changesDocument).length
}

function repeatable(step: ExperimentStepInput) {
  return (
    step.action === 'assert' &&
    isRecord(step.actual) &&
    typeof step.actual.target === 'string' &&
    !Object.hasOwn(step.actual, 'ref') &&
    !(isRecord(step.expected) && Object.hasOwn(step.expected, 'ref')) &&
    !Object.hasOwn(step, 'saveAs')
  )
}

/** Repeat only a reviewed, read-only DOM comparison. Never copy product data from a report. */
export function repeatComparisons(steps: Steps, positions: number[]) {
  const copies: ExperimentStepInput[] = []
  for (const position of positions) {
    const step = steps[position - 1]
    if (!step || !repeatable(step)) return steps
    copies.push(step)
  }
  return [...steps.slice(0, -1), ...copies, ...steps.slice(-1)]
}
