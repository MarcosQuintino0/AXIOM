import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'

function timestamp(value: unknown) {
  if (value === null) return null
  check(typeof value === 'string' && Number.isFinite(Date.parse(value)), 'Invalid time')
  return Date.parse(value)
}

function elapsed(start: number | null, end: number | null) {
  if (start === null || end === null) return null
  check(end >= start, 'Inverted interval')
  return (end - start) / 1000
}

function stage(value: unknown) {
  check(isRecord(value) && typeof value.name === 'string', 'Invalid stage')
  const start = timestamp(value.started_at)
  const end = timestamp(value.completed_at)
  const state = value.conclusion
  check(typeof state === 'string' || state === null, 'Missing state')
  return { name: value.name, start, end, state, seconds: elapsed(start, end) }
}

function job(value: unknown) {
  const row = stage(value)
  check(isRecord(value) && Array.isArray(value.steps) && Array.isArray(value.labels), 'Invalid job')
  const created = timestamp(value.created_at)
  const steps = value.steps.map(stage)
  return {
    ...row,
    created,
    queueSeconds: elapsed(created, row.start),
    labels: value.labels.filter((label) => typeof label === 'string'),
    steps,
  }
}

function baseOf(requests: unknown) {
  const first: unknown = Array.isArray(requests) ? requests[0] : null
  if (!isRecord(first) || !isRecord(first.base)) return null
  return typeof first.base.sha === 'string' ? first.base.sha : null
}

/** Keep cancelled, incomplete and failed attempts distinct. Runner time is not an invoice. */
export function telemetry(run: unknown, page: unknown) {
  check(isRecord(run) && isRecord(page) && Array.isArray(page.jobs), 'Invalid attempt')
  check(page.jobs.length === page.total_count && page.jobs.length > 0, 'Incomplete jobs')
  check(
    typeof run.head_sha === 'string' &&
      typeof run.id === 'number' &&
      typeof run.run_attempt === 'number',
    'Missing revision',
  )
  const jobs = page.jobs.map(job)
  const created = timestamp(run.created_at)
  const started = timestamp(run.run_started_at)
  const useful = jobs
    .flatMap((row) => row.steps)
    .filter(
      (step) =>
        step.state === 'failure' ||
        (step.state === 'success' &&
          /npm run (quality|validar:skills|gates:test|coverage)/.test(step.name)),
    )
    .flatMap((step) => (step.end === null ? [] : [step.end]))
  const seconds = jobs.some((row) => row.seconds === null)
    ? null
    : jobs.reduce((sum, row) => sum + (row.seconds ?? 0), 0)
  return {
    id: run.id,
    attempt: run.run_attempt,
    head: run.head_sha,
    base: baseOf(run.pull_requests),
    created,
    started,
    state: typeof run.conclusion === 'string' ? run.conclusion : null,
    firstFeedbackSeconds: useful.length ? elapsed(started, Math.min(...useful)) : null,
    runnerSeconds: seconds,
    jobs,
  }
}
