import { reconcile } from './attempts.js'
import type { Evidence } from './evidence.js'
import { observationsFor } from './evidence.js'
import { attemptKey } from './identity.js'
import type { Checkpoint, ForensicsInput, Observation } from './types.js'

function locate(checkpoints: Checkpoint[], evidence: Evidence) {
  const verified: Observation[] = []
  let previous = 0
  for (const checkpoint of checkpoints) {
    const matches = observationsFor(evidence, checkpoint.subject)
    const [observed] = matches
    if (!observed)
      return {
        verdict: 'inconclusive' as const,
        reason: 'checkpoint-missing',
        checkpoint,
        verified,
      }
    if (matches.length > 1 && !matches.every((entry) => entry.value === checkpoint.expected))
      return {
        verdict: 'inconclusive' as const,
        reason: 'checkpoint-ambiguous',
        checkpoint,
        verified,
      }
    if (observed.sequence <= previous)
      return {
        verdict: 'inconclusive' as const,
        reason: 'checkpoint-out-of-order',
        checkpoint,
        verified,
      }
    if (observed.value !== checkpoint.expected)
      return { verdict: 'divergence' as const, checkpoint, observed, verified }
    verified.push(observed)
    previous = matches.at(-1)?.sequence ?? observed.sequence
  }
  return { verdict: 'no-observed-divergence' as const, verified }
}

/** Locate the earliest compared checkpoint that differs in each attributable attempt. */
export function diagnoseForensics({ reference, checkpoints, batch }: ForensicsInput) {
  const { report, matched } = reconcile(batch)
  const conflicts = new Set(
    report.attempts
      .filter((entry) => entry.state === 'conflict')
      .map((entry) => attemptKey(entry.attempt)),
  )
  return {
    reference,
    unresolved: Array.from(
      new Map(report.unmatchedExpected.map((attempt) => [attemptKey(attempt), attempt])).values(),
      (attempt) => ({
        attempt,
        verdict: 'inconclusive' as const,
        reason: conflicts.has(attemptKey(attempt)) ? 'conflicting-traces' : 'missing-valid-trace',
        checkpoint: checkpoints[0],
      }),
    ),
    reconciliation: report,
    attempts: matched.map(({ traceIndex, trace, evidence }) => ({
      traceIndex,
      attempt: trace.attempt,
      ...locate(checkpoints, evidence),
    })),
  }
}
