import { arrayOf, isRecord, requireThat } from '../../../core/shared/assertions.js'
import type {
  Attempt,
  Batch,
  Checkpoint,
  DoctorInput,
  ForensicsInput,
  ObservedValue,
  Operand,
  Reference,
  Scalar,
  Scope,
  Subject,
  Terminal,
  Trace,
  TraceEvent,
} from './types.js'

function record(value: unknown, count: number): value is Record<string, unknown> {
  return isRecord(value) && Object.keys(value).length === count
}

function text(value: unknown): value is string {
  return (
    typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 500
  )
}

function scalar(value: unknown): value is Scalar {
  return (
    value === null ||
    typeof value === 'boolean' ||
    (typeof value === 'string' && value.length <= 2000) ||
    (typeof value === 'number' && Number.isFinite(value))
  )
}

function observedValue(value: unknown): value is ObservedValue {
  if (scalar(value)) return true
  if (!record(value, 1)) return false
  return (
    value.kind === 'missing' ||
    (Object.hasOwn(value, 'kind') && (value.kind === 'object' || value.kind === 'array'))
  )
}

function ordinal(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function sequence(value: unknown): value is number {
  return ordinal(value) && value > 0
}

function subject(value: unknown): value is Subject {
  return (
    record(value, 3) &&
    text(value.target) &&
    text(value.field) &&
    (value.stage === 'request' ||
      value.stage === 'api' ||
      value.stage === 'persistence' ||
      value.stage === 'ui')
  )
}

function checkpoint(value: unknown): value is Checkpoint {
  return record(value, 2) && subject(value.subject) && scalar(value.expected)
}

function reference(value: unknown): value is Reference {
  return record(value, 2) && text(value.source) && text(value.revision)
}

function scope(value: unknown): value is Scope {
  return (
    record(value, 6) &&
    text(value.organization) &&
    text(value.product) &&
    text(value.environment) &&
    text(value.project) &&
    text(value.profile) &&
    text(value.testRevision)
  )
}

/** Validate one declared attempt identity. */
export function isAttempt(value: unknown): value is Attempt {
  return (
    record(value, 4) &&
    text(value.run) &&
    text(value.caseId) &&
    ordinal(value.repeat) &&
    ordinal(value.retry)
  )
}

function operand(value: unknown): value is Operand {
  if (!isRecord(value)) return false
  switch (value.kind) {
    case 'literal':
      return record(value, 2) && scalar(value.value)
    case 'observed':
      return record(value, 2) && sequence(value.sequence)
    default:
      return false
  }
}

function event(value: unknown): value is TraceEvent {
  if (!isRecord(value) || !sequence(value.sequence)) return false
  switch (value.kind) {
    case 'observation':
      return record(value, 4) && subject(value.subject) && observedValue(value.value)
    case 'comparison':
      return record(value, 4) && sequence(value.actual) && operand(value.expected)
    default:
      return false
  }
}

/** Validate how one attempt ended. */
export function isTerminal(value: unknown): value is Terminal {
  if (!isRecord(value)) return false
  switch (value.kind) {
    case 'passed':
      return record(value, 1)
    case 'failed':
      return record(value, 2) && sequence(value.sequence)
    case 'skipped':
    case 'interrupted':
      return record(value, 2) && text(value.code)
    default:
      return false
  }
}

function trace(value: unknown): value is Trace {
  return (
    record(value, 5) &&
    scope(value.scope) &&
    text(value.delivery) &&
    isAttempt(value.attempt) &&
    isTerminal(value.terminal) &&
    arrayOf(value.events, event)
  )
}

/** Validate a standalone batch of declared attempts and runner traces. */
export function isDiagnosticBatch(value: unknown): value is Batch {
  return (
    record(value, 4) &&
    scope(value.scope) &&
    text(value.delivery) &&
    arrayOf(value.expected, isAttempt) &&
    arrayOf(value.traces, trace)
  )
}

/** Validate a decoded Doctor manifest before any evidence is evaluated. */
export function requireDoctorInput(value: unknown): asserts value is DoctorInput {
  requireThat(
    record(value, 5) &&
      value.schema === 1 &&
      reference(value.reference) &&
      checkpoint(value.effect) &&
      isDiagnosticBatch(value.baseline) &&
      isDiagnosticBatch(value.contrast),
    'Invalid Test Doctor manifest',
  )
}

/** Validate a decoded Forensics manifest before reading ordered checkpoints. */
export function requireForensicsInput(value: unknown): asserts value is ForensicsInput {
  requireThat(
    record(value, 4) &&
      value.schema === 1 &&
      reference(value.reference) &&
      arrayOf(value.checkpoints, checkpoint) &&
      value.checkpoints.length > 0 &&
      isDiagnosticBatch(value.batch),
    'Invalid Forensics manifest',
  )
}
