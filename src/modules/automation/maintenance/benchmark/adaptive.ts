import { compareText } from '../view.js'
import { assignUnits, type DistributionUnit, prepareUnits } from './distribution.js'
import type { AdaptiveView, Capacity, LoadedLaboratory, PerformanceView, Profile } from './model.js'

/** Estimates this close to the best one count as equivalent. */
const TOLERANCE = 1.05

interface Estimate {
  workers: number
  fullyParallel: boolean
  busiestMs: number
}

function capacityLimit({ cores, maxWorkers, memoryMb, workerMemoryMb }: Capacity) {
  const memory =
    memoryMb === null || workerMemoryMb === null ? null : Math.floor(memoryMb / workerMemoryMb)
  const limits: [string, number][] = [
    ['limited-by-cores', cores],
    ['limited-by-max-workers', maxWorkers],
  ]
  if (memory !== null) limits.push(['limited-by-memory', memory])
  const lowest = Math.min(...limits.map(([, limit]) => limit))
  const ceiling = Math.max(1, lowest)
  const binding = limits.filter(([, limit]) => limit === lowest).map(([reason]) => reason)
  const notes: string[] = []
  if (memory === null) notes.push('memory-not-measured')
  if (memory === 0) notes.push('memory-below-one-worker')
  return { ceiling, binding: memory === 0 ? [] : binding, notes }
}

/** Problems of one profile that the reference does not show. */
function troubles(
  { request, runs }: LoadedLaboratory,
  performance: PerformanceView,
  profile: Profile,
) {
  const { reference } = request
  const unstable = performance.unstable.some(
    ({ sources }) => sources.includes(profile.id) && !sources.includes(reference),
  )
  const failuresOf = (id: string) => {
    const ids = new Set(
      runs.filter((run) => run.request.profile === id).map((run) => run.request.id),
    )
    return performance.infrastructure
      .filter(({ run }) => ids.has(run))
      .map(({ caseId, code }) => JSON.stringify([caseId, code]))
  }
  const known = new Set(failuresOf(reference))
  const gain = performance.comparisons.find(({ candidate }) => candidate === profile.id)?.gain
  const found: string[] = []
  if (unstable) found.push('unstable-at')
  if (failuresOf(profile.id).some((failure) => !known.has(failure))) found.push('infrastructure-at')
  if ((gain?.interval?.high ?? 0) < 0) found.push('slower-at')
  return found
}

/** Declared profiles with at least one measured run. */
function observedProfiles({ request, runs }: LoadedLaboratory) {
  const measured = new Set(
    runs.filter((run) => !run.request.warmup).map((run) => run.request.profile),
  )
  return request.profiles.filter(({ id }) => measured.has(id))
}

function observedLimit(laboratory: LoadedLaboratory, performance: PerformanceView) {
  const { profiles, reference } = laboratory.request
  const referenceWorkers = profiles.find(({ id }) => id === reference)?.workers ?? 1
  let ceiling = Infinity
  const reasons: string[] = []
  const larger = observedProfiles(laboratory)
    .filter(({ workers }) => workers > referenceWorkers)
    .sort((left, right) => left.workers - right.workers || compareText(left.id, right.id))
  for (const profile of larger)
    for (const trouble of troubles(laboratory, performance, profile)) {
      ceiling = Math.min(ceiling, Math.max(1, profile.workers - 1))
      reasons.push(`${trouble}: ${profile.workers}`)
    }
  return { ceiling, reasons: [...new Set(reasons)] }
}

const busiest = (units: DistributionUnit[], workers: number) =>
  assignUnits(units, workers).reduce((most, lane) => Math.max(most, lane.estimatedMs), 0)

/**
 * Busiest lane for each worker count, until more workers cannot improve the estimate. A lane is
 * never shorter than the total divided by the workers, so counts that cannot get within the
 * tolerance of the largest one are skipped.
 */
function estimate(units: DistributionUnit[], ceiling: number, fullyParallel: boolean) {
  const estimates: Estimate[] = []
  const largest = units[0]?.weightMs ?? 0
  const most = Math.min(ceiling, units.length)
  const total = units.reduce((sum, { weightMs }) => sum + weightMs, 0)
  const reachable = TOLERANCE * busiest(units, most)
  const fewest = reachable > 0 ? Math.max(1, Math.floor(total / reachable)) : 1
  for (let workers = fewest; workers <= most; workers += 1) {
    const busiestMs = busiest(units, workers)
    estimates.push({ workers, fullyParallel, busiestMs })
    if (busiestMs <= largest) break
  }
  return estimates
}

/** Fewest workers within the tolerance of the best estimate, without full parallelism on a tie. */
function choose(estimates: Estimate[]) {
  const best = estimates.reduce((least, item) => Math.min(least, item.busiestMs), Infinity)
  const [chosen] = estimates
    .filter(({ busiestMs }) => busiestMs <= best * TOLERANCE)
    .sort(
      (left, right) =>
        left.workers - right.workers || Number(left.fullyParallel) - Number(right.fullyParallel),
    )
  return chosen
}

/**
 * Suggest workers and parallelism from declared capacity, observed problems and recorded
 * durations. It is an estimate: nothing is executed and the suite is not changed.
 */
export function suggestProfile(
  laboratory: LoadedLaboratory,
  performance: PerformanceView,
): AdaptiveView {
  const capacity = capacityLimit(laboratory.request.capacity)
  const observed = observedLimit(laboratory, performance)
  const ceiling = Math.min(capacity.ceiling, observed.ceiling)
  const modes = new Set(observedProfiles(laboratory).map(({ fullyParallel }) => fullyParallel))
  const prepared = [...modes].map((fullyParallel) => ({
    fullyParallel,
    ...prepareUnits(laboratory, fullyParallel),
  }))
  const chosen = choose(
    prepared.flatMap(({ units, fullyParallel }) => estimate(units, ceiling, fullyParallel)),
  )
  // The cases without a duration are the same in both modes.
  const missing = (prepared[0] ?? prepareUnits(laboratory, false)).withoutHistory.length
  const reasons = [
    ...(ceiling === capacity.ceiling ? capacity.binding : []),
    ...capacity.notes,
    ...observed.reasons,
    ...(chosen ? [] : ['no-history']),
    ...(missing ? [`cases-without-history: ${missing}`] : []),
  ]
  return {
    basis: 'estimate',
    workers: chosen?.workers ?? null,
    fullyParallel: chosen?.fullyParallel ?? null,
    ceiling,
    reasons,
  }
}
