import { normalizeAttempt } from '../api/capture/normalize.js'
import type { Reading } from '../api/capture/runner/api-capture-model.js'
import { scopeKey } from '../diagnostics/identity.js'
import { type Constraint, satisfies } from './constraint.js'
import type { Assertion } from './documents.js'
import type { Evidence } from './evidence.js'
import type { Execution } from './execution.js'
import { sameRun } from './file-links.js'
import type { ComparisonPin } from './pins.js'
import { presenceOf, proofFields } from './presence.js'
import { type Code, type Finding, finding } from './reasons.js'

export interface PinnedComparison {
  pin: ComparisonPin
  assertion: Assertion
  /** Project and test revision that the sealed review names. */
  execution: { project: string; testRevision: string }
}

type Matched = Extract<Reading, { outcome: 'match' }>

function reportRun(execution: Execution, { report }: Evidence['captures'][number]) {
  const { scope, delivery, run } = report
  const { project, testRevision } = scope
  return (
    execution.scope !== undefined &&
    scopeKey(execution.scope) === scopeKey(scope) &&
    sameRun(execution, { project, testRevision, delivery, run })
  )
}

/** Comparisons of the single captured attempt, or the reason why it cannot prove anything. */
function readingsOf(execution: Execution, captures: Evidence['captures']) {
  const { caseId, attempt } = execution
  const [only, second] = captures
    .filter((item) => reportRun(execution, item))
    .flatMap(({ report }) =>
      report.attempts
        .filter((row) => row.caseId === caseId && row.repeat === attempt?.repeat)
        .filter((row) => row.retry === attempt?.retry)
        .map((row) => ({ report, row })),
    )
  if (!only) return { problem: 'capture-missing' as const }
  if (second) return { problem: 'capture-duplicated' as const }
  const { details } = normalizeAttempt(only.report, only.row, caseId)
  if (details.terminal.kind !== 'passed') return { problem: 'capture-not-passed' as const }
  return { readings: details.checkpoints }
}

function weakened(constraint: Constraint, matcher: ComparisonPin['matcher']) {
  if (constraint.kind === 'presence') return constraint.presence !== matcher
  return matcher !== 'equals'
}

function valueCode(constraint: Constraint, reading: Matched): Code | undefined {
  if (!satisfies(constraint, reading.expected)) return 'comparison-weakened'
  const { actual } = reading
  const scalar = typeof actual === 'object' && actual !== null ? undefined : actual
  return satisfies(constraint, scalar) ? undefined : 'comparison-failed'
}

function readingCode({ pin, assertion }: PinnedComparison, reading: Reading): Code | undefined {
  if (reading.outcome !== 'match') return 'comparison-failed'
  const { constraint } = assertion
  if (weakened(constraint, pin.matcher)) return 'comparison-weakened'
  if (pin.matcher === 'equals') return valueCode(constraint, reading)
  const proof = presenceOf(reading.subject.field, pin.subject.field, reading.actual)
  return proof === pin.matcher ? undefined : 'comparison-weakened'
}

/** Find the one reading of the pinned step and field. Another step or field never substitutes. */
function comparisonCode(item: PinnedComparison, readings: readonly Reading[]): Code | undefined {
  const { subject, matcher } = item.pin
  const names = proofFields(subject.field, matcher)
  const sameField = readings.filter((reading) => names.includes(reading.subject.field))
  const [reading, second] = sameField.filter(
    ({ subject: read }) => read.stage === subject.stage && read.target === subject.target,
  )
  if (second) return 'comparison-duplicated'
  if (reading) return readingCode(item, reading)
  return sameField.length ? 'comparison-moved' : 'comparison-omitted'
}

function applies({ assertion, execution }: PinnedComparison, run: Execution) {
  return (
    assertion.case === run.caseId &&
    execution.project === run.project &&
    execution.testRevision === run.testRevision
  )
}

function runFindings(run: Execution, pinned: PinnedComparison[], captures: Evidence['captures']) {
  const due = pinned.filter((item) => applies(item, run))
  if (!due.length) return []
  const at = { run: run.run, case: run.caseId }
  const captured = readingsOf(run, captures)
  if (!captured.readings) return [finding(captured.problem, at)]
  return due.flatMap((item) => {
    const code = comparisonCode(item, captured.readings)
    const { field } = item.pin.subject
    return code ? [finding(code, { ...at, assertion: item.assertion.id, field })] : []
  })
}

/** Every pinned comparison must be proven by the capture of every mandatory run of its case. */
export function comparisonFindings(
  executions: readonly Execution[],
  pinned: PinnedComparison[],
  captures: Evidence['captures'],
) {
  const findings: Finding[] = executions.flatMap((run) => runFindings(run, pinned, captures))
  for (const item of pinned) {
    if (executions.some((run) => applies(item, run))) continue
    const { field } = item.pin.subject
    findings.push(finding('comparison-omitted', { assertion: item.assertion.id, field }))
  }
  for (const capture of captures)
    if (!executions.some((run) => reportRun(run, capture)))
      findings.push(finding('evidence-foreign', { file: capture.path }))
  return findings
}
