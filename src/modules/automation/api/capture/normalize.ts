import { evaluateTrace } from '../../diagnostics/evidence.js'
import type { Terminal, Trace, TraceEvent } from '../../diagnostics/types.js'
import type { CaptureReport, NativeAttempt, Packet, Reading } from './runner/api-capture-model.js'
import { readPacket } from './validation.js'

function phaseFailure(packet: Packet | undefined) {
  const unfinished = packet?.phases.filter(({ status }) => status !== 'passed') ?? []
  const failure = unfinished.find(({ phase }) => phase === 'cleanup') ?? unfinished[0]
  if (!failure) return
  const status = failure.status === 'running' ? 'interrupted' : failure.status
  return failure.phase + '-' + status
}

function missingPacket(row: NativeAttempt) {
  if (row.packets.length) return 'capture-invalid'
  return row.status === 'failed' ? 'native-failure-before-capture' : 'capture-missing'
}

function technicalStatus(row: NativeAttempt, packet: Packet | undefined, complete: boolean) {
  if (!complete) return 'api-run-incomplete'
  const phase = phaseFailure(packet)
  if (phase) return phase
  if (row.lifecycleError) return 'native-lifecycle-failure'
  if (row.expectedStatus !== 'passed') return 'native-expected-status-overridden'
  if (row.status === 'timedOut') return 'native-timeout'
  if (row.status === 'interrupted') return 'native-interrupted'
  if (!packet) return missingPacket(row)
  if (packet.readings.length === 0) return 'assertion-not-reached'
  return undefined
}

function confirmedMismatch(row: NativeAttempt, readings: Reading[]) {
  const final = readings.at(-1)
  return (
    final?.outcome === 'mismatch' &&
    !readings.slice(0, -1).some(({ outcome }) => outcome !== 'match') &&
    row.status === 'failed' &&
    row.errorCount === 1 &&
    row.assertionToken === final.token
  )
}

function terminalStatus(row: NativeAttempt, packet: Packet | undefined, complete: boolean) {
  if (row.status === 'skipped') return { kind: 'skipped' as const, code: 'native-skipped' }
  const code = technicalStatus(row, packet, complete)
  if (code) return { kind: 'interrupted' as const, code }
  const readings = packet?.readings ?? []
  if (readings.some(({ outcome }) => outcome === 'entity-mismatch'))
    return { kind: 'interrupted' as const, code: 'entity-mismatch' }
  if (confirmedMismatch(row, readings)) return { kind: 'failed' as const }
  if (readings.some(({ outcome }) => outcome === 'mismatch'))
    return { kind: 'interrupted' as const, code: 'native-comparison-unconfirmed' }
  if (row.status === 'passed' && row.errorCount === 0) return { kind: 'passed' as const }
  return { kind: 'interrupted' as const, code: 'native-test-failure' }
}

function addReading(
  events: TraceEvent[],
  reading: Exclude<Reading, { outcome: 'entity-mismatch' }>,
) {
  const { subject, entity } = reading
  if (entity)
    events.push({
      kind: 'observation',
      sequence: events.length + 1,
      subject: { ...subject, field: entity.field },
      value: entity.actual,
    })
  const actual = events.length + 1
  events.push(
    { kind: 'observation', sequence: actual, subject, value: reading.actual },
    {
      kind: 'comparison',
      sequence: actual + 1,
      actual,
      expected: { kind: 'literal', value: reading.expected },
    },
  )
}

/** Project captured readings onto trace events, stopping where the terminal state requires. */
export function projectReadings(
  readings: Reading[],
  outcome: ReturnType<typeof terminalStatus> | Terminal,
) {
  const events: TraceEvent[] = []
  if (outcome.kind === 'skipped') return { events, terminal: outcome }
  for (const reading of readings) {
    if (reading.outcome === 'entity-mismatch') break
    if (reading.outcome === 'mismatch' && outcome.kind !== 'failed') break
    addReading(events, reading)
  }
  const terminal: Terminal =
    outcome.kind === 'failed' ? { kind: 'failed', sequence: events.length } : outcome
  return { events, terminal }
}

/** Import only a native, confirmed hard mismatch as a diagnostic failure. */
export function normalizeAttempt(report: CaptureReport, row: NativeAttempt, caseId: string) {
  const packet = readPacket(row)
  const readings = packet?.readings ?? []
  const complete = !report.globalError && (report.status === 'passed' || report.status === 'failed')
  const projection = projectReadings(readings, terminalStatus(row, packet, complete))
  const attempt = { run: report.run, caseId, repeat: row.repeat, retry: row.retry }
  const trace: Trace = { scope: report.scope, delivery: report.delivery, attempt, ...projection }
  if (!evaluateTrace(trace)) {
    trace.terminal = { kind: 'interrupted', code: 'diagnostic-evidence-unrepresentable' }
    trace.events = projectReadings(readings, trace.terminal).events
  }
  return {
    trace,
    details: {
      attempt,
      nativeId: row.id,
      nativeProject: row.project,
      nativeStatus: row.status,
      terminal: trace.terminal,
      phases: packet?.phases ?? [],
      checkpoints: readings,
    },
  }
}
