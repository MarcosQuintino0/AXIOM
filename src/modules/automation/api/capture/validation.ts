import { arrayOf, isRecord, requireThat as check } from '../../../../core/shared/assertions.js'
import type { Batch } from '../../diagnostics/types.js'
import { isAttempt, isDiagnosticBatch, isTerminal } from '../../diagnostics/validation.js'
import { strictJson } from '../../json.js'
import { exactNumbers } from '../../oracle/values.js'
import {
  captureLabel,
  type CaptureReport,
  caseIdFromTitle,
  entityId,
  type EntityReading,
  maxPacketBytes,
  maxRecords,
  type NativeAttempt,
  type Observed,
  type Packet,
  type PhaseReading,
  phases,
  phaseStatuses,
  type Reading,
  runStatuses,
  scalar,
  type Subject,
  testStatuses,
} from './runner/api-capture-model.js'

type Declaration = Pick<Batch, 'scope' | 'delivery' | 'expected'>

function exact(value: unknown, keys: string): value is Record<string, unknown> {
  if (!isRecord(value)) return false
  const names = keys.split(' ')
  return (
    Object.keys(value).length === names.length && names.every((key) => Object.hasOwn(value, key))
  )
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function choice<T extends string>(value: unknown, options: readonly T[]): value is T {
  return options.some((option) => option === value)
}

function projectName(value: unknown): value is string {
  return value === '' || captureLabel(value)
}

function caseId(value: unknown): value is string {
  return typeof value === 'string' && caseIdFromTitle('[' + value + ']') === value
}

function token(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value)
}

function observed(value: unknown): value is Observed {
  return (
    scalar(value) || (exact(value, 'kind') && choice(value.kind, ['missing', 'object', 'array']))
  )
}

function subject(value: unknown): value is Subject {
  return (
    exact(value, 'stage target field') &&
    choice(value.stage, ['request', 'api', 'persistence']) &&
    captureLabel(value.target) &&
    captureLabel(value.field)
  )
}

function entity(value: unknown): value is EntityReading {
  return (
    exact(value, 'alias field actual expected') &&
    captureLabel(value.alias) &&
    captureLabel(value.field) &&
    entityId(value.expected) &&
    observed(value.actual)
  )
}

function businessReading(value: Record<string, unknown>, withEntity: boolean) {
  const fields = 'criterion subject expected outcome actual' + (withEntity ? ' entity' : '')
  if (!observed(value.actual) || (value.outcome === 'match') !== (value.actual === value.expected))
    return false
  if (value.outcome === 'match') return exact(value, fields)
  return value.outcome === 'mismatch' && exact(value, fields + ' token') && token(value.token)
}

function reading(value: unknown): value is Reading {
  if (
    !isRecord(value) ||
    !subject(value.subject) ||
    !scalar(value.expected) ||
    !captureLabel(value.criterion)
  )
    return false
  const captured = value.entity
  if (captured === undefined) return businessReading(value, false)
  if (!entity(captured) || captured.field === value.subject.field) return false
  if (value.outcome === 'entity-mismatch')
    return (
      exact(value, 'criterion subject expected outcome entity') &&
      captured.actual !== captured.expected
    )
  return captured.actual === captured.expected && businessReading(value, true)
}

function phase(value: unknown): value is PhaseReading {
  return (
    exact(value, 'phase status') &&
    choice(value.phase, phases) &&
    choice(value.status, phaseStatuses)
  )
}

function packet(value: unknown): value is Packet {
  const fields = 'nativeId caseId retry repeat readings phases'
  return (
    (exact(value, fields) ||
      (exact(value, fields + ' nativeProject') && projectName(value.nativeProject))) &&
    captureLabel(value.nativeId) &&
    caseId(value.caseId) &&
    count(value.retry) &&
    count(value.repeat) &&
    arrayOf(value.readings, reading) &&
    value.readings.length <= maxRecords &&
    arrayOf(value.phases, phase) &&
    value.phases.length <= maxRecords
  )
}

function consistentBindings(readings: Reading[]) {
  const confirmed = new Map<string, EntityReading>()
  for (const { entity } of readings) {
    if (!entity) continue
    const prior = confirmed.get(entity.alias)
    if (prior && prior.expected !== entity.expected) return false
    confirmed.set(entity.alias, entity)
  }
  return true
}

function matchesNativeResult(packet: Packet, attempt: NativeAttempt) {
  return (
    packet.nativeId === attempt.id &&
    (packet.nativeProject ?? '') === attempt.project &&
    packet.caseId === attempt.caseId &&
    packet.retry === attempt.retry &&
    packet.repeat === attempt.repeat
  )
}

/** Decode one fixture packet and reject evidence detached from its native result. */
export function readPacket(attempt: NativeAttempt) {
  const [text, second] = attempt.packets
  if (!text || second !== undefined || Buffer.byteLength(text) > maxPacketBytes) return undefined
  try {
    const value = strictJson(text, exactNumbers)
    return packet(value) &&
      matchesNativeResult(value, attempt) &&
      consistentBindings(value.readings)
      ? value
      : undefined
  } catch {
    return undefined
  }
}

function packetText(value: unknown): value is string {
  return typeof value === 'string' && Buffer.byteLength(value) <= maxPacketBytes
}

function nativeStatus(value: Record<string, unknown>) {
  return (
    choice(value.status, testStatuses) &&
    choice(value.expectedStatus, testStatuses) &&
    count(value.errorCount) &&
    typeof value.lifecycleError === 'boolean' &&
    (value.assertionToken === null || (value.errorCount === 1 && token(value.assertionToken)))
  )
}

function nativeAttempt(value: unknown): value is NativeAttempt {
  return (
    exact(
      value,
      'id project caseId retry repeat status expectedStatus errorCount assertionToken lifecycleError packets',
    ) &&
    captureLabel(value.id) &&
    projectName(value.project) &&
    (value.caseId === null || caseId(value.caseId)) &&
    count(value.retry) &&
    count(value.repeat) &&
    arrayOf(value.packets, packetText) &&
    value.packets.length <= 2 &&
    nativeStatus(value)
  )
}

/** Read one attempt from a saved conversion, with the same rules as the native packet. */
export function captureDetails(value: unknown) {
  check(
    exact(value, 'attempt nativeId nativeProject nativeStatus terminal phases checkpoints') &&
      captureLabel(value.nativeId) &&
      projectName(value.nativeProject) &&
      choice(value.nativeStatus, testStatuses) &&
      arrayOf(value.phases, phase) &&
      arrayOf(value.checkpoints, reading) &&
      consistentBindings(value.checkpoints) &&
      isAttempt(value.attempt) &&
      isTerminal(value.terminal),
    'Invalid normalized capture attempt',
  )
  const { attempt, terminal, nativeStatus, phases: ran, checkpoints } = value
  return { attempt, terminal, nativeStatus, phases: ran, checkpoints }
}

function reportScope(scope: unknown): scope is CaptureReport['scope'] {
  return (
    isDiagnosticBatch({ scope, delivery: 'validate', expected: [], traces: [] }) &&
    isRecord(scope) &&
    scope.profile === 'api'
  )
}

function report(value: unknown): value is CaptureReport {
  return (
    exact(value, 'schema scope delivery run status globalError attempts') &&
    value.schema === 1 &&
    reportScope(value.scope) &&
    captureLabel(value.delivery) &&
    captureLabel(value.run) &&
    choice(value.status, runStatuses) &&
    typeof value.globalError === 'boolean' &&
    arrayOf(value.attempts, nativeAttempt)
  )
}

/** Read one native capture report without converting it. */
export function captureReport(value: unknown): CaptureReport {
  check(report(value), 'Invalid API capture native report')
  return value
}

function declaration(value: Record<string, unknown>): Declaration {
  const { scope, delivery, expected } = value
  const input = { scope, delivery, expected, traces: [] }
  check(
    isDiagnosticBatch(input) &&
      input.scope.profile === 'api' &&
      input.expected.length > 0 &&
      input.expected.every(({ run, caseId: id }) => captureLabel(run) && caseId(id)),
    'Invalid API capture attempt declaration',
  )
  return { scope: input.scope, delivery: input.delivery, expected: input.expected }
}

function declaredNativeProject(value: Record<string, unknown>) {
  if (!Object.hasOwn(value, 'nativeProject')) return undefined
  check(projectName(value.nativeProject), 'Invalid API capture declared nativeProject')
  return value.nativeProject
}

/** Read the report and the independently declared attempt identities from separate input fields. */
export function captureInput(input: unknown) {
  const fields = 'schema scope delivery expected report'
  check(
    (exact(input, fields) || exact(input, fields + ' nativeProject')) && input.schema === 1,
    'Expected API capture schema 1',
  )
  const approved = declaration(input)
  check(report(input.report), 'Invalid API capture native report')
  return { ...approved, nativeProject: declaredNativeProject(input), report: input.report }
}
