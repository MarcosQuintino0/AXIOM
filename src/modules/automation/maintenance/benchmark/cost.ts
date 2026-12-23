import { requireThat as check } from '../../../../core/shared/assertions.js'
import { rational } from '../../oracle/values.js'
import {
  type Comparison,
  JOB_STEPS,
  type JobRecord,
  type JobStep,
  type LoadedLaboratory,
  type LoadedRun,
  PREPARATION_STEPS,
  type ProfileCost,
} from './model.js'
import type { Finding } from './quality.js'
import { round } from './statistics.js'

/** Sum that stays unknown when any part is unknown. An empty list is also unknown. */
function total(values: (number | null)[]): number | null {
  if (!values.length) return null
  let sum = 0
  for (const value of values) {
    if (value === null) return null
    sum += value
  }
  return round(sum)
}

const stepsOf = ({ steps }: JobRecord, names: readonly JobStep[]) =>
  total(names.map((name) => steps[name]))

// Compare in integer units. Both factors of a billing rule may have nine decimal places.
const SCALE = 1_000_000_000n

function units(value: number) {
  const fraction = rational(value)
  check(fraction, 'Invalid billing input')
  const scaled = fraction.n * SCALE
  check(scaled % fraction.d === 0n, 'Billing inputs support at most nine decimal places')
  return scaled / fraction.d
}

function billedUnits(job: JobRecord): bigint | null {
  if (job.billedMinutes !== null) return units(job.billedMinutes) * SCALE
  if (!job.billing) return null
  let duration = 0n
  for (const name of JOB_STEPS) {
    const step = job.steps[name]
    if (step === null) return null
    duration += units(step)
  }
  const rounding = units(job.billing.roundingMinutes)
  const blockMs = 60_000n * rounding
  const blocks = (duration + blockMs - 1n) / blockMs
  return blocks * rounding * units(job.billing.multiplier)
}

function invoice(jobs: JobRecord[]) {
  if (!jobs.length) return null
  let sum = 0n
  for (const job of jobs) {
    const cost = billedUnits(job)
    if (cost === null) return null
    sum += cost
  }
  return sum
}

function asMinutes(units: bigint | null) {
  return units === null ? null : Number(String(units) + 'e-18')
}

/** Convert the billed duration for presentation only. Qualification uses the unrounded units. */
export function billedMinutesOf(job: JobRecord): number | null {
  return asMinutes(billedUnits(job))
}

/** Elapsed time of one run: declared, or the only job of the run. */
function wallOf({ request }: LoadedRun): number | null {
  if (request.wallMs !== undefined) return request.wallMs
  const [only, ...others] = request.jobs ?? []
  return only && !others.length ? stepsOf(only, JOB_STEPS) : null
}

/** Refuse job totals that contradict the native report or each other. */
export function requireConsistentJobs({ request, native }: Omit<LoadedRun, 'issues'>) {
  const jobs = request.jobs
  if (!jobs) return
  const executed = total(jobs.map(({ steps }) => steps.executionMs))
  check(
    executed === null || executed + 1 >= native.durationMs,
    'Run ' + request.id + ': jobs execute less time than the Playwright report',
  )
  const longest = Math.max(0, ...jobs.map((job) => stepsOf(job, JOB_STEPS) ?? 0))
  check(
    request.wallMs === undefined || request.wallMs + 1 >= longest,
    'Run ' + request.id + ': wallMs is shorter than its longest job',
  )
}

/** True when the laboratory asks for job cost to be judged. */
export const usesCost = ({ request, runs }: LoadedLaboratory) =>
  request.runner !== undefined || runs.some((run) => run.request.jobs !== undefined)

function profileCost(profile: string, runs: LoadedRun[]): ProfileCost {
  const jobs = runs.flatMap((run) => run.request.jobs ?? [])
  const without = runs.filter((run) => !run.request.jobs).length
  const complete = (read: (job: JobRecord) => number | null) =>
    without ? null : total(jobs.map(read))
  return {
    profile,
    runs: runs.length,
    runsWithoutJobs: without,
    jobs: jobs.length,
    failedJobs: jobs.filter(({ status }) => status === 'failed').length,
    cancelledJobs: jobs.filter(({ status }) => status === 'cancelled').length,
    repeatedJobs: jobs.filter(({ repetition }) => repetition > 0).length,
    preparationMs: complete((job) => stepsOf(job, PREPARATION_STEPS)),
    executionMs: complete((job) => job.steps.executionMs),
    teardownMs: complete((job) => job.steps.teardownMs),
    machineMs: complete((job) => stepsOf(job, JOB_STEPS)),
    wallMs: total(runs.map(wallOf)),
    billedMinutes: without ? null : asMinutes(invoice(jobs)),
  }
}

/** Totals of every run of each profile, warmups included. */
export function measureCost({ request, runs }: LoadedLaboratory): ProfileCost[] {
  return request.profiles.map(({ id }) =>
    profileCost(
      id,
      runs.filter((run) => run.request.profile === id),
    ),
  )
}

/** Paired runs and warmups of one side. */
function sideRuns({ runs }: LoadedLaboratory, profile: string, paired: ReadonlySet<string>) {
  return runs.filter(
    ({ request }) => request.profile === profile && (request.warmup || paired.has(request.id)),
  )
}

function runGaps({ request }: LoadedRun): Finding[] {
  const pending = (reason: string): Finding => ({
    verdict: 'pending',
    reason: reason + ': ' + request.id,
  })
  const jobs = request.jobs
  if (!jobs) return [pending('job-cost-missing')]
  const found: Finding[] = []
  if (jobs.some((job) => stepsOf(job, JOB_STEPS) === null)) found.push(pending('job-phase-missing'))
  if (jobs.some((job) => billedMinutesOf(job) === null))
    found.push(pending('billed-minutes-missing'))
  return found
}

/** The candidate must not be billed more than the reference, however fast it is. */
export function costFindings(laboratory: LoadedLaboratory, comparison: Comparison): Finding[] {
  if (!comparison.pairs.length) return [{ verdict: 'pending', reason: 'no-pairs' }]
  const paired = new Set(comparison.pairs.flatMap((pair) => [pair.reference, pair.candidate]))
  const reference = sideRuns(laboratory, laboratory.request.reference, paired)
  const candidate = sideRuns(laboratory, comparison.candidate, paired)
  const gaps = [...reference, ...candidate].flatMap(runGaps)
  if (gaps.length) return gaps
  const billed = (runs: LoadedRun[]) => invoice(runs.flatMap((run) => run.request.jobs ?? []))
  const before = billed(reference)
  const after = billed(candidate)
  if (before === null || after === null)
    return [{ verdict: 'pending', reason: 'billed-minutes-missing' }]
  return after > before ? [{ verdict: 'not-met', reason: 'billed-minutes-increased' }] : []
}
