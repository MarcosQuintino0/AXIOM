import type { EntityId } from '../../api/capture/runner/api-capture-model.js'
import { attemptKey, subjectKey } from '../../diagnostics/identity.js'
import type { Attempt, Batch, Scalar, Trace, TraceEvent } from '../../diagnostics/types.js'
import type { EvidenceRun, Requirement } from '../model.js'

/** The batch of one case in one run, ready for the doctor. */
export interface Side {
  run: EvidenceRun
  batch: Batch
}

const SYMBOL = 'qa:bound-entity'

/** The only identity that the alias of the requirement holds in one attempt, if there is one. */
function boundId({ entity }: Requirement, run: EvidenceRun, attempt: Attempt) {
  const key = attemptKey(attempt)
  const [evidence, repeated] = run.attempts.filter((item) => attemptKey(item.attempt) === key)
  if (!evidence || repeated) return undefined
  const [id, other] = new Set(
    evidence.readings.flatMap((reading) =>
      reading.entity && reading.entity.alias === entity ? [reading.entity.expected] : [],
    ),
  )
  return other === undefined ? id : undefined
}

function scalarsOf(event: TraceEvent) {
  if (event.kind === 'observation') return [event.value]
  return event.expected.kind === 'literal' ? [event.expected.value] : []
}

/** A text that no observation or literal of either side holds, so it can stand for an identity. */
function unusedSymbol(batches: Batch[]) {
  const used = new Set(
    batches.flatMap(({ traces }) => traces.flatMap(({ events }) => events.flatMap(scalarsOf))),
  )
  let symbol = SYMBOL
  while (used.has(symbol)) symbol += '~'
  return symbol
}

/** Replace the identity by the symbol, only where the required subject is observed or expected. */
function symbolize(trace: Trace, subject: string, id: EntityId, symbol: string): Trace {
  const captured = new Set<number>()
  const events = trace.events.map((event): TraceEvent => {
    if (event.kind === 'observation') {
      if (subjectKey(event.subject) !== subject) return event
      captured.add(event.sequence)
      return event.value === id ? { ...event, value: symbol } : event
    }
    const { actual, expected } = event
    if (!captured.has(actual) || expected.kind !== 'literal' || expected.value !== id) return event
    return { ...event, expected: { kind: 'literal', value: symbol } }
  })
  return { ...trace, events }
}

function project(requirement: Requirement, { run, batch }: Side, symbol: string): Batch {
  const subject = subjectKey(requirement.subject)
  const traces = batch.traces.map((trace) => {
    const id = boundId(requirement, run, trace.attempt)
    return id === undefined ? trace : symbolize(trace, subject, id, symbol)
  })
  return { ...batch, traces }
}

/**
 * Give the doctor one literal effect for both sides. A literal requirement is passed as it is. A
 * dynamic one has another identity in each attempt, so each identity becomes the same symbol, which
 * keeps every comparison outcome. An attempt without one single identity is left untouched and
 * therefore never matches the symbol.
 */
export function comparableSides(
  requirement: Requirement,
  correct: Side,
  defective: Side,
): { expected: Scalar; baseline: Batch; contrast: Batch } {
  if (!requirement.expectedFrom)
    return { expected: requirement.expected, baseline: correct.batch, contrast: defective.batch }
  const symbol = unusedSymbol([correct.batch, defective.batch])
  return {
    expected: symbol,
    baseline: project(requirement, correct, symbol),
    contrast: project(requirement, defective, symbol),
  }
}
