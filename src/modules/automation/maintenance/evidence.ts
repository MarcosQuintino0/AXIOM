import { isDeepStrictEqual } from 'node:util'

import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { readMapJson } from '../../product-map/files.js'
import { convertApiCapture } from '../api/capture/index.js'
import { projectReadings } from '../api/capture/normalize.js'
import { captureLabel, testStatuses } from '../api/capture/runner/api-capture-model.js'
import { captureDetails } from '../api/capture/validation.js'
import { attemptKey, scopeKey } from '../diagnostics/identity.js'
import type { Batch } from '../diagnostics/types.js'
import { isAttempt, isDiagnosticBatch } from '../diagnostics/validation.js'
import { fields, list, text } from '../input-fields.js'
import { exactJson } from './exact.js'
import type { AttemptEvidence, EvidenceRun, EvidenceSource, MaintenanceRequest } from './model.js'

type Converted = Omit<EvidenceRun, 'id' | 'freshness'>

const MAX_ATTEMPTS = 50000

function fromCapture(plan: unknown, report: unknown): Converted {
  const declaration = fields(
    plan,
    'capture plan',
    ['schema', 'scope', 'delivery', 'expected'],
    ['nativeProject'],
  )
  const { batch, attempts, foreignAttempts, nativeProject } = convertApiCapture({
    ...declaration,
    report,
  })
  return {
    batch,
    nativeProject,
    foreignAttempts: foreignAttempts.length,
    attempts: attempts.map(({ attempt, terminal, nativeStatus, phases, checkpoints }) => ({
      attempt,
      terminal,
      nativeStatus,
      phases,
      readings: checkpoints,
    })),
  }
}

// The saved conversion is edited more easily than the native report, so its two halves must agree.
function requireSameEvidence({ batch, attempts }: Converted) {
  check(batch.traces.length === attempts.length, 'Normalized capture attempts differ from traces')
  for (const [index, { attempt, terminal, readings }] of attempts.entries()) {
    const trace = batch.traces[index]
    const projection = projectReadings(readings, terminal)
    check(
      trace &&
        attemptKey(trace.attempt) === attemptKey(attempt) &&
        isDeepStrictEqual(trace.terminal, terminal) &&
        isDeepStrictEqual(trace.events, projection.events) &&
        isDeepStrictEqual(projection.terminal, terminal),
      'Normalized capture checkpoints differ from the diagnostic trace',
    )
  }
}

function projectName(value: unknown): value is string {
  return value === '' || captureLabel(value)
}

// Same rules that the native conversion applies to its declaration, plus one identity per trace.
function declaredRun({ scope, delivery, expected, traces }: Batch) {
  const run = expected[0]?.run
  check(run !== undefined, 'Normalized capture declares no expected attempt')
  check(
    new Set(expected.map(attemptKey)).size === expected.length,
    'Normalized capture repeats an expected attempt',
  )
  check(
    expected.every((attempt) => attempt.run === run),
    'Normalized capture expected attempts mix runs',
  )
  const key = scopeKey(scope)
  for (const trace of traces) {
    check(trace.delivery === delivery, 'Normalized capture trace delivery differs from the batch')
    check(scopeKey(trace.scope) === key, 'Normalized capture trace scope differs from the batch')
    check(trace.attempt.run === run, 'Normalized capture trace belongs to another run')
  }
  return run
}

function selectedAttempt(item: unknown, project: string): AttemptEvidence {
  const { attempt, terminal, nativeStatus, phases, checkpoints } = captureDetails(item)
  check(
    isRecord(item) && item.nativeProject === project,
    'Normalized capture attempt is of another nativeProject',
  )
  return { attempt, terminal, nativeStatus, phases, readings: checkpoints }
}

function requireForeign(item: unknown, run: string, project: string) {
  const names = ['attempt', 'nativeId', 'nativeProject', 'nativeStatus']
  check(
    isRecord(item) &&
      Object.keys(item).length === names.length &&
      isAttempt(item.attempt) &&
      item.attempt.run === run &&
      captureLabel(item.nativeId) &&
      projectName(item.nativeProject) &&
      item.nativeProject !== project &&
      testStatuses.some((status) => status === item.nativeStatus),
    'Invalid normalized capture foreign attempt',
  )
}

/** Whether the native conversion can end an attempt this way. Interruption has many causes. */
function possibleResult({ terminal, nativeStatus, phases, readings }: AttemptEvidence) {
  if (terminal.kind === 'skipped' || nativeStatus === 'skipped')
    return terminal.kind === 'skipped' && nativeStatus === 'skipped'
  if (terminal.kind === 'interrupted') return true
  const last = terminal.kind === 'passed' ? 'match' : 'mismatch'
  return (
    nativeStatus === terminal.kind &&
    readings.at(-1)?.outcome === last &&
    readings.slice(0, -1).every(({ outcome }) => outcome === 'match') &&
    phases.every(({ status }) => status === 'passed')
  )
}

function fromNormalized(value: unknown): Converted {
  const names = ['batch', 'attempts', 'foreignAttempts', 'nativeProject', 'promotion']
  const data = fields(value, 'normalized capture', names)
  const { batch, nativeProject, promotion } = data
  check(
    isDiagnosticBatch(batch) && batch.scope.profile === 'api',
    'Invalid normalized capture batch',
  )
  check(promotion === 'manual-review', 'Normalized capture promotion must be manual-review')
  check(projectName(nativeProject), 'Invalid normalized capture nativeProject')
  const run = declaredRun(batch)
  const attempts = list(data.attempts, 'attempts', MAX_ATTEMPTS).map((item) =>
    selectedAttempt(item, nativeProject),
  )
  const foreign = list(data.foreignAttempts, 'foreignAttempts', MAX_ATTEMPTS)
  for (const item of foreign) requireForeign(item, run, nativeProject)
  const converted = { batch, attempts, nativeProject, foreignAttempts: foreign.length }
  requireSameEvidence(converted)
  check(attempts.every(possibleResult), 'Normalized capture terminal contradicts its native result')
  return converted
}

function freshness({ batch }: Converted, under: MaintenanceRequest['under']) {
  if (!under) return 'not-declared'
  const same = batch.delivery === under.delivery && batch.scope.testRevision === under.testRevision
  return same ? 'current' : 'other-revision'
}

/** Read one execution from the frozen plan and native report, or from a saved conversion. */
export async function loadEvidence(
  root: string,
  source: EvidenceSource,
  under: MaintenanceRequest['under'],
): Promise<EvidenceRun> {
  const read = (path: string) => readMapJson(root, path, exactJson)
  const converted =
    'normalized' in source
      ? fromNormalized(await read(source.normalized))
      : fromCapture(await read(source.plan), await read(source.report))
  return { id: source.id, ...converted, freshness: freshness(converted, under) }
}

/** Validate where one execution comes from: a native report with its plan, or a conversion. */
export function parseEvidenceSource(
  value: unknown,
  where: string,
  path: (value: unknown, where: string) => string,
): EvidenceSource {
  const data = fields(value, where, ['id'], ['plan', 'report', 'normalized'])
  const id = text(data.id, where + '.id', 120)
  const native = data.plan !== undefined && data.report !== undefined
  check(
    native !== (data.normalized !== undefined) &&
      (native || (data.plan === undefined && data.report === undefined)),
    where + ' requires plan with report, or normalized',
  )
  return native
    ? { id, plan: path(data.plan, where + '.plan'), report: path(data.report, where + '.report') }
    : { id, normalized: path(data.normalized, where + '.normalized') }
}
