import { subjectKey } from './identity.js'
import type { Comparison, Observation, ObservedValue, Scalar, Subject, Trace } from './types.js'

export interface EvaluatedComparison {
  comparison: Comparison
  actual: Observation
  expected: ObservedValue
  outcome: 'match' | 'mismatch'
}

export interface Evidence {
  observations: ReadonlyMap<string, readonly Observation[]>
  comparisons: readonly EvaluatedComparison[]
}

function sameValue(left: ObservedValue, right: ObservedValue) {
  if (left !== null && typeof left === 'object')
    return (
      left.kind === 'missing' &&
      right !== null &&
      typeof right === 'object' &&
      right.kind === 'missing'
    )
  return left === right
}

function validObservation(
  trace: Trace,
  observation: Observation,
  captures: ReadonlyMap<number, Observation>,
) {
  const { value, subject } = observation
  if (value === null || typeof value !== 'object' || value.kind === 'missing') return true
  const comparison = trace.events.at(-1)
  if (
    (subject.stage !== 'api' && subject.stage !== 'persistence') ||
    trace.events.at(-2) !== observation ||
    comparison?.kind !== 'comparison' ||
    comparison.actual !== observation.sequence ||
    comparison.expected.kind !== 'literal'
  )
    return false
  const key = subjectKey(subject)
  return !Array.from(captures.values()).some((capture) => subjectKey(capture.subject) === key)
}

function evaluate(event: Comparison, captures: ReadonlyMap<number, Observation>) {
  const actual = captures.get(event.actual)
  if (!actual) return
  const operand = event.expected
  const expected =
    operand.kind === 'observed' ? captures.get(operand.sequence)?.value : operand.value
  if (expected === undefined) return
  const result: EvaluatedComparison = {
    comparison: event,
    actual,
    expected,
    outcome: sameValue(actual.value, expected) ? 'match' : 'mismatch',
  }
  return result
}

function terminalMatches(trace: Trace, failure: number | undefined) {
  const { terminal, events } = trace
  switch (terminal.kind) {
    case 'passed':
    case 'interrupted':
      return failure === undefined
    case 'failed':
      return terminal.sequence === failure && events.at(-1)?.sequence === failure
    case 'skipped':
      return events.length === 0
  }
}

function readEvents(trace: Trace) {
  const captures = new Map<number, Observation>()
  const comparisons: EvaluatedComparison[] = []
  let previous = 0
  let failure: number | undefined
  for (const event of trace.events) {
    if (event.sequence <= previous || failure !== undefined) return
    previous = event.sequence
    if (event.kind === 'observation') {
      if (!validObservation(trace, event, captures)) return
      captures.set(event.sequence, event)
      continue
    }
    const comparison = evaluate(event, captures)
    if (!comparison) return
    comparisons.push(comparison)
    if (comparison.outcome === 'mismatch') failure = event.sequence
  }
  return { captures, comparisons, failure }
}

/** Recompute hard comparisons from prior observations and verify the runner stopped at a failure. */
export function evaluateTrace(trace: Trace): Evidence | undefined {
  const events = readEvents(trace)
  if (!events || !terminalMatches(trace, events.failure)) return
  return {
    observations: Map.groupBy(events.captures.values(), (observation) =>
      subjectKey(observation.subject),
    ),
    comparisons: events.comparisons,
  }
}

/** Attribute a value only when the identified subject has one observation in the attempt. */
export function observationsFor(evidence: Evidence, subject: Subject) {
  return evidence.observations.get(subjectKey(subject)) ?? []
}

/** The initial value must be observed once in this attempt, before the final observation. */
export function confirmsInitialState(evidence: Evidence, subject: Subject, initial: Scalar) {
  const [after, duplicate] = observationsFor(evidence, subject)
  const [before, extra] = observationsFor(evidence, {
    stage: 'api',
    target: subject.target,
    field: subject.field,
  })
  return (
    !!before &&
    !!after &&
    !extra &&
    !duplicate &&
    before.sequence < after.sequence &&
    before.value === initial
  )
}

export interface Entity {
  field: string
  value: string | number
}

/** Require the identity from each response before its business field in the same attempt. */
export function confirmsEntity(evidence: Evidence, subject: Subject, entity: Entity | undefined) {
  if (!entity) return true
  const id = { ...subject, field: entity.field }
  const [actual, extra] = observationsFor(evidence, subject)
  const [observed, duplicate] = observationsFor(evidence, id)
  if (
    !actual ||
    extra ||
    !observed ||
    duplicate ||
    observed.value !== entity.value ||
    observed.sequence >= actual.sequence
  )
    return false
  if (subject.stage !== 'persistence') return true
  return confirmsOriginalEntity(evidence, subject, id, {
    value: entity.value,
    sequence: observed.sequence,
  })
}

function confirmsOriginalEntity(
  evidence: Evidence,
  subject: Subject,
  id: Subject,
  final: { value: Entity['value']; sequence: number },
) {
  const [initial, extra] = observationsFor(evidence, { ...subject, stage: 'api' })
  const [original] = observationsFor(evidence, { ...id, stage: 'api' })
  return (
    !!initial &&
    !extra &&
    !!original &&
    original.sequence < initial.sequence &&
    initial.sequence < final.sequence &&
    confirmsInitialState(evidence, id, final.value)
  )
}
