import type { LoadedRun, NativeReport, PairView } from './model.js'
import { round } from './statistics.js'

/** Reference and candidate runs declared with the same pair number. */
export interface RunPair {
  pair: number
  reference: LoadedRun
  candidate: LoadedRun
}

/** Measured runs of one profile by pair number. A repeated number is ambiguous and dropped. */
function byPair(runs: LoadedRun[], profile: string) {
  const found = new Map<number, LoadedRun | null>()
  for (const run of runs) {
    const { request } = run
    if (request.warmup || request.profile !== profile) continue
    found.set(request.pair, found.has(request.pair) ? null : run)
  }
  return found
}

/**
 * Match non-warmup runs of two profiles by pair number, ordered by pair.
 * Left out: unmatched numbers, numbers declared twice on one side and pairs with a zero
 * duration, which is not a measurement.
 */
export function pairRuns(runs: LoadedRun[], reference: string, candidate: string): RunPair[] {
  const candidates = byPair(runs, candidate)
  const pairs: RunPair[] = []
  for (const [pair, base] of byPair(runs, reference)) {
    const other = candidates.get(pair)
    if (base && other && base.native.durationMs > 0 && other.native.durationMs > 0)
      pairs.push({ pair, reference: base, candidate: other })
  }
  return pairs.sort((left, right) => left.pair - right.pair)
}

/** Unrounded time saved by the candidate, in percent of the reference duration. */
export function gainOf({ reference, candidate }: RunPair): number {
  const base = reference.native.durationMs
  return (100 * (base - candidate.native.durationMs)) / base
}

/** Which side started first. Runs that only touch at one end do not overlap. */
function firstSide(reference: NativeReport, candidate: NativeReport): PairView['first'] {
  const intersect =
    reference.startedAt < candidate.startedAt + candidate.durationMs &&
    candidate.startedAt < reference.startedAt + reference.durationMs
  if (intersect || reference.startedAt === candidate.startedAt) return 'overlap'
  return reference.startedAt < candidate.startedAt ? 'reference' : 'candidate'
}

/**
 * Report one pair. The order comes from the observed native times, never from the request.
 * The pair must come from `pairRuns`, which guarantees a positive reference duration.
 */
export function viewPair(pair: RunPair): PairView {
  const { reference, candidate } = pair
  return {
    pair: pair.pair,
    reference: reference.request.id,
    candidate: candidate.request.id,
    first: firstSide(reference.native, candidate.native),
    referenceMs: round(reference.native.durationMs),
    candidateMs: round(candidate.native.durationMs),
    gainPercent: round(gainOf(pair)),
  }
}
