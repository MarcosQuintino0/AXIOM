import { isRecord, requireThat } from '../../../core/shared/assertions.js'
import { attemptKey } from './identity.js'
import type { Attempt, ForensicsInput } from './types.js'
import { requireForensicsInput } from './validation.js'

export const ciLimits = { jobs: 1000, steps: 1000 } as const

const exportKeys = ['format', 'version', 'provenance', 'reference', 'scope', 'delivery']
const provenanceKeys = ['system', 'pipeline', 'file', 'sanitized']
const jobKeys = ['run', 'caseId', 'repeat', 'retry', 'status']
const statuses: unknown[] = ['success', 'failure', 'skipped', 'cancelled']

type Row = Record<string, unknown>

function exact(value: unknown, required: string[], optional: string[] = []): value is Row {
  if (!isRecord(value)) return false
  const keys = Object.keys(value)
  return (
    required.every((key) => Object.hasOwn(value, key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key))
  )
}

function label(value: unknown): string {
  requireThat(
    typeof value === 'string' && /^[\w.:@-]{1,120}$/u.test(value),
    'Invalid CI export label',
  )
  return value
}

function readProvenance(value: unknown) {
  requireThat(exact(value, provenanceKeys), 'Invalid CI export provenance')
  requireThat(value.sanitized === true, 'CI export must be declared sanitized')
  const file = value.file
  requireThat(
    typeof file === 'string' && /^(?!\/)(?!.*\.\.)[\w./-]{1,300}\.json$/u.test(file),
    'CI export file must be a local relative JSON path',
  )
  return `${label(value.system)}/${label(value.pipeline)}`
}

function readStep(value: unknown) {
  if (exact(value, ['step', 'observe', 'target', 'field', 'value']))
    return {
      kind: 'observation',
      sequence: value.step,
      subject: { stage: value.observe, target: value.target, field: value.field },
      value: value.value,
    }
  if (exact(value, ['step', 'assert', 'equals']))
    return {
      kind: 'comparison',
      sequence: value.step,
      actual: value.assert,
      expected: { kind: 'literal', value: value.equals },
    }
  requireThat(exact(value, ['step', 'assert', 'equalsStep']), 'Invalid CI export step')
  return {
    kind: 'comparison',
    sequence: value.step,
    actual: value.assert,
    expected: { kind: 'observed', sequence: value.equalsStep },
  }
}

function terminalFor(status: unknown, events: ReturnType<typeof readStep>[]) {
  switch (status) {
    case 'success':
      return { kind: 'passed' }
    case 'failure':
      return { kind: 'failed', sequence: events.at(-1)?.sequence }
    case 'skipped':
      return { kind: 'skipped', code: 'ci-skipped' }
    default:
      return { kind: 'interrupted', code: 'ci-cancelled' }
  }
}

interface CiJob {
  attempt: Attempt
  events?: ReturnType<typeof readStep>[]
  terminal?: ReturnType<typeof terminalFor>
}

function validAttempt(value: Row): value is Row & Attempt {
  return (
    typeof value.caseId === 'string' &&
    typeof value.run === 'string' &&
    typeof value.repeat === 'number' &&
    typeof value.retry === 'number'
  )
}

function readJob(value: unknown, origin: string): CiJob {
  requireThat(exact(value, jobKeys, ['steps']), 'Invalid CI export job')
  requireThat(statuses.includes(value.status), 'Invalid CI export job status')
  const attempt = {
    run: `${origin}/${label(value.run)}`,
    caseId: value.caseId,
    repeat: value.repeat,
    retry: value.retry,
  }
  requireThat(validAttempt(attempt), 'Invalid Forensics manifest')
  const steps = value.steps
  const gap =
    steps === undefined ||
    steps === null ||
    (value.status === 'failure' && Array.isArray(steps) && steps.length === 0)
  if (gap) return { attempt }
  requireThat(
    Array.isArray(steps) && steps.length <= ciLimits.steps,
    'CI export steps exceed the local limit',
  )
  const events = steps.map(readStep)
  return { attempt, events, terminal: terminalFor(value.status, events) }
}

function readJobs(value: unknown, origin: string) {
  requireThat(
    Array.isArray(value) && value.length > 0 && value.length <= ciLimits.jobs,
    'CI export jobs exceed the local limit',
  )
  return value.map((job) => readJob(job, origin))
}

/** Convert a validated, sanitized local CI export into a Forensics manifest without network access. */
export function normalizeCi(input: unknown): ForensicsInput {
  requireThat(exact(input, [...exportKeys, 'checkpoints', 'jobs']), 'Invalid CI export')
  requireThat(input.format === 'qa-ci-export' && input.version === 1, 'Unsupported CI export')
  const origin = readProvenance(input.provenance)
  const { scope, delivery } = input
  const jobs = readJobs(input.jobs, origin)
  const gaps = new Set(jobs.filter((job) => !job.events).map((job) => attemptKey(job.attempt)))
  const expected = new Map(jobs.map(({ attempt }) => [attemptKey(attempt), attempt]))
  const traces = jobs.flatMap(({ attempt, events, terminal }) =>
    events && terminal ? [{ scope, delivery, attempt, events, terminal }] : [],
  )
  const manifest = {
    schema: 1,
    reference: input.reference,
    checkpoints: input.checkpoints,
    batch: { scope, delivery, expected: Array.from(expected.values()), traces },
  }
  requireForensicsInput(manifest)
  const observed = new Set(manifest.batch.traces.map((trace) => attemptKey(trace.attempt)))
  for (const attempt of manifest.batch.expected) {
    const key = attemptKey(attempt)
    if (gaps.has(key) && observed.has(key))
      manifest.batch.traces.push({
        scope: manifest.batch.scope,
        delivery: manifest.batch.delivery,
        attempt,
        events: [],
        terminal: { kind: 'interrupted', code: 'ci-missing-observations' },
      })
  }
  requireForensicsInput(manifest)
  return manifest
}
