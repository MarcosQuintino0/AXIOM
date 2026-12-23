import { compareText } from '../view.js'
import {
  type Bottleneck,
  type CaseChange,
  type Comparison,
  type LoadedLaboratory,
  type LoadedRun,
  type NativeResult,
  type PerformanceView,
  type Profile,
  type ProfileView,
  PROTOCOL,
  type Summary,
} from './model.js'
import { gainOf, pairRuns, type RunPair, viewPair } from './pairs.js'
import { findInfrastructure, findUnstable } from './stability.js'
import { medianInterval, round, summarize } from './statistics.js'

const BOTTLENECKS_PER_PROFILE = 5

function roundedSummary(values: number[]): Summary | null {
  const summary = summarize(values)
  if (!summary) return null
  const { samples, median, p95, min, max } = summary
  return { samples, median: round(median), p95: round(p95), min: round(min), max: round(max) }
}

/** Summary of the declared values only. Absence never counts as zero. */
function declared(runs: LoadedRun[], read: (run: LoadedRun) => number | null) {
  return roundedSummary(runs.map(read).filter((value) => value !== null))
}

function phaseSummaries(runs: LoadedRun[]): ProfileView['phases'] {
  return {
    preparation: declared(runs, ({ request }) => request.phases.preparation),
    transport: declared(runs, ({ request }) => request.phases.transport),
    readback: declared(runs, ({ request }) => request.phases.readback),
    cleanup: declared(runs, ({ request }) => request.phases.cleanup),
  }
}

function jobSummaries(runs: LoadedRun[]): ProfileView['job'] {
  return {
    setup: declared(runs, ({ request }) => request.job.setup),
    runner: declared(runs, ({ request }) => request.job.runner),
    artifacts: declared(runs, ({ request }) => request.job.artifacts),
    calls: declared(runs, ({ request }) => request.job.calls),
    cpuMs: declared(runs, ({ request }) => request.job.cpuMs),
    peakMemoryMb: declared(runs, ({ request }) => request.job.peakMemoryMb),
    tokens: declared(runs, ({ request }) => request.job.tokens),
  }
}

function utilization(runs: LoadedRun[], profile: Profile) {
  const shares = runs.flatMap(({ native }) => {
    const available = native.durationMs * (native.workers ?? profile.workers)
    if (!native.results.length || available <= 0) return []
    const busy = native.results.reduce((total, { durationMs }) => total + durationMs, 0)
    return [(100 * busy) / available]
  })
  const summary = summarize(shares)
  return summary ? round(summary.median) : null
}

function measuredRuns(laboratory: LoadedLaboratory, profile: string) {
  return laboratory.runs.filter(({ request }) => !request.warmup && request.profile === profile)
}

function viewProfile(laboratory: LoadedLaboratory, profile: Profile): ProfileView {
  const runs = measuredRuns(laboratory, profile.id)
  return {
    id: profile.id,
    workers: profile.workers,
    fullyParallel: profile.fullyParallel,
    runs: runs.length,
    duration: declared(runs, ({ native }) => native.durationMs),
    utilizationPercent: utilization(runs, profile),
    phases: phaseSummaries(runs),
    job: jobSummaries(runs),
  }
}

/** Total time per case in one run, over all attempts and repeats. Only skipped cases are absent. */
function caseTimes(results: NativeResult[]) {
  const ran = new Set(
    results.filter(({ status }) => status !== 'skipped').map(({ caseId }) => caseId),
  )
  const totals = new Map<string, number>()
  for (const { caseId, durationMs } of results)
    if (ran.has(caseId)) totals.set(caseId, (totals.get(caseId) ?? 0) + durationMs)
  return totals
}

interface Sample {
  reference: number
  candidate: number
}

function pairedSamples(pairs: RunPair[]) {
  const samples = new Map<string, Sample[]>()
  for (const { reference, candidate } of pairs) {
    const others = caseTimes(candidate.native.results)
    for (const [caseId, base] of caseTimes(reference.native.results)) {
      const other = others.get(caseId)
      if (other === undefined) continue
      const list = samples.get(caseId) ?? []
      list.push({ reference: base, candidate: other })
      samples.set(caseId, list)
    }
  }
  return samples
}

/** A change counts only when the interval excludes zero and both thresholds are reached. */
function changeState(
  differences: number[],
  deltaMs: number,
  deltaPercent: number | null,
): CaseChange['state'] {
  const interval = medianInterval(differences)
  if (!interval) return 'insufficient'
  const relevant =
    Math.abs(deltaMs) >= PROTOCOL.regressionMs &&
    (deltaPercent === null || Math.abs(deltaPercent) >= PROTOCOL.regressionPercent)
  if (relevant && interval.low > 0 && deltaMs > 0) return 'regressed'
  if (relevant && interval.high < 0 && deltaMs < 0) return 'improved'
  return 'within-noise'
}

function caseChange(caseId: string, samples: Sample[]): CaseChange[] {
  const differences = samples.map(({ reference, candidate }) => candidate - reference)
  const reference = summarize(samples.map((sample) => sample.reference))
  const candidate = summarize(samples.map((sample) => sample.candidate))
  const delta = summarize(differences)
  if (!reference || !candidate || !delta) return []
  const deltaPercent = reference.median ? (100 * delta.median) / reference.median : null
  return [
    {
      caseId,
      pairs: samples.length,
      referenceMs: round(reference.median),
      candidateMs: round(candidate.median),
      deltaMs: round(delta.median),
      deltaPercent: deltaPercent === null ? null : round(deltaPercent),
      state: changeState(differences, delta.median, deltaPercent),
    },
  ]
}

function gainSummary(pairs: RunPair[]): Comparison['gain'] {
  const gains = pairs.map(gainOf)
  const summary = roundedSummary(gains)
  if (!summary) return null
  const interval = medianInterval(gains)
  return {
    ...summary,
    // Qualification uses the bounds directly. Rounding could promote a subthreshold gain.
    interval,
  }
}

function compareProfile(laboratory: LoadedLaboratory, candidate: string): Comparison {
  const pairs = pairRuns(laboratory.runs, laboratory.request.reference, candidate)
  const cases = [...pairedSamples(pairs)]
    .flatMap(([caseId, samples]) => caseChange(caseId, samples))
    .sort((left, right) => right.deltaMs - left.deltaMs || compareText(left.caseId, right.caseId))
  return { candidate, pairs: pairs.map(viewPair), gain: gainSummary(pairs), cases }
}

/** Time of each case and its share of the run, one entry per run in which it ran. */
function caseShares(runs: LoadedRun[]) {
  const cases = new Map<string, { times: number[]; shares: number[] }>()
  for (const { native } of runs) {
    if (native.durationMs <= 0) continue
    for (const [caseId, total] of caseTimes(native.results)) {
      const entry = cases.get(caseId) ?? { times: [], shares: [] }
      entry.times.push(total)
      entry.shares.push((100 * total) / native.durationMs)
      cases.set(caseId, entry)
    }
  }
  return cases
}

function bottlenecks(laboratory: LoadedLaboratory, profile: string): Bottleneck[] {
  return [...caseShares(measuredRuns(laboratory, profile))]
    .flatMap(([caseId, { times, shares }]) => {
      const time = summarize(times)
      const share = summarize(shares)
      if (!time || !share) return []
      const medianMs = round(time.median)
      return [{ profile, caseId, medianMs, sharePercent: round(share.median) }]
    })
    .sort((left, right) => right.medianMs - left.medianMs || compareText(left.caseId, right.caseId))
    .slice(0, BOTTLENECKS_PER_PROFILE)
}

/**
 * Measure every declared profile and compare each one with the reference profile.
 * Warmup runs only appear in the infrastructure failures.
 */
export function measurePerformance(laboratory: LoadedLaboratory): PerformanceView {
  const { profiles, reference } = laboratory.request
  return {
    profiles: profiles.map((profile) => viewProfile(laboratory, profile)),
    comparisons: profiles
      .filter(({ id }) => id !== reference)
      .map(({ id }) => compareProfile(laboratory, id)),
    bottlenecks: profiles.flatMap(({ id }) => bottlenecks(laboratory, id)),
    unstable: findUnstable(laboratory),
    infrastructure: findInfrastructure(laboratory),
  }
}
