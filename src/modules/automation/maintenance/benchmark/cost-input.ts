import { requireThat as check } from '../../../../core/shared/assertions.js'
import { fields, list, oneOf, text } from '../../input-fields.js'
import {
  type CohortRequest,
  JOB_STATUSES,
  JOB_STEPS,
  type JobRecord,
  type JobStep,
  LIMITS,
  type RunnerIdentity,
} from './model.js'

const MAX_JOBS = 50
/** One week. Longer values are a unit mistake, and sums stay safe integers. */
const MAX_STEP_MS = 604_800_000
const MAX_MINUTES = 10_000_000
const MAX_ROUNDING = 1440
const MAX_MULTIPLIER = 1000
const MAX_WORKERS = 1024

function bounded(value: unknown, where: string, max: number) {
  check(
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max,
    where + ' must be a finite number from 0 to ' + max,
  )
  return value
}

function positive(value: unknown, where: string, max: number) {
  const found = bounded(value, where, max)
  check(found > 0, where + ' must be greater than 0')
  return found
}

function whole(value: unknown, where: string, min: number, max: number) {
  const found = bounded(value, where, max)
  check(
    Number.isSafeInteger(found) && found >= min,
    where + ' must be an integer of at least ' + min,
  )
  return found
}

/** Identity of one runner. Every field is required once the runner is declared. */
export function parseRunner(value: unknown, where: string): RunnerIdentity {
  const data = fields(value, where, ['tool', 'version', 'os', 'machine'])
  return {
    tool: text(data.tool, where + '.tool', 120),
    version: text(data.version, where + '.version', 120),
    os: text(data.os, where + '.os', 120),
    machine: text(data.machine, where + '.machine', 120),
  }
}

/** Stable key of a runner, used to compare identities. */
export const runnerKey = ({ tool, version, os, machine }: RunnerIdentity) =>
  JSON.stringify([tool, version, os, machine])

/** Stable key of a cohort: product, runner and workers. */
export const cohortKey = ({ product, runner, workers }: CohortRequest) =>
  JSON.stringify([product, runnerKey(runner), workers])

function billingRule(value: unknown, where: string): JobRecord['billing'] {
  if (value === undefined) return null
  const data = fields(value, where, ['roundingMinutes', 'multiplier'])
  return {
    roundingMinutes: positive(data.roundingMinutes, where + '.roundingMinutes', MAX_ROUNDING),
    multiplier: positive(data.multiplier, where + '.multiplier', MAX_MULTIPLIER),
  }
}

function job(value: unknown, where: string): JobRecord {
  const optional = ['repetition', ...JOB_STEPS, 'billedMinutes', 'billing']
  const data = fields(value, where, ['id', 'status'], optional)
  check(
    data.billedMinutes === undefined || data.billing === undefined,
    where + ' cannot declare both billedMinutes and billing',
  )
  const step = (name: JobStep) =>
    data[name] === undefined ? null : bounded(data[name], where + '.' + name, MAX_STEP_MS)
  const minutes = data.billedMinutes
  return {
    id: text(data.id, where + '.id', 120),
    status: oneOf(data.status, where + '.status', JOB_STATUSES),
    repetition:
      data.repetition === undefined
        ? 0
        : whole(data.repetition, where + '.repetition', 0, LIMITS.runs),
    steps: {
      checkoutMs: step('checkoutMs'),
      installMs: step('installMs'),
      browserMs: step('browserMs'),
      setupMs: step('setupMs'),
      executionMs: step('executionMs'),
      teardownMs: step('teardownMs'),
    },
    billedMinutes:
      minutes === undefined ? null : bounded(minutes, where + '.billedMinutes', MAX_MINUTES),
    billing: billingRule(data.billing, where + '.billing'),
  }
}

/** Optional runner, jobs and wall time of one run. Absent fields stay absent. */
export function parseRunCost(data: Record<string, unknown>, where: string) {
  const found: { runner?: RunnerIdentity; jobs?: JobRecord[]; wallMs?: number } = {}
  if (data.runner !== undefined) found.runner = parseRunner(data.runner, where + '.runner')
  if (data.jobs !== undefined) {
    const jobs = list(data.jobs, where + '.jobs', MAX_JOBS)
    check(jobs.length > 0, where + '.jobs must not be empty')
    found.jobs = jobs.map((item, index) => job(item, where + '.jobs[' + index + ']'))
  }
  if (data.wallMs !== undefined) {
    check(found.jobs, where + '.wallMs requires jobs')
    found.wallMs = bounded(data.wallMs, where + '.wallMs', MAX_STEP_MS)
  }
  return found
}

/** Expected cohorts. A repeated product, runner and workers is refused. */
export function parseCohorts(value: unknown): CohortRequest[] {
  const cohorts = list(value, 'cohorts', LIMITS.laboratories).map((item, index) => {
    const where = 'cohorts[' + index + ']'
    const data = fields(item, where, ['product', 'runner', 'workers'])
    return {
      product: text(data.product, where + '.product', 500),
      runner: parseRunner(data.runner, where + '.runner'),
      workers: whole(data.workers, where + '.workers', 1, MAX_WORKERS),
    }
  })
  check(new Set(cohorts.map(cohortKey)).size === cohorts.length, 'cohorts repeats an entry')
  return cohorts
}
