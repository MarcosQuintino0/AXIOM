import { attemptKey, scopeKey } from '../../diagnostics/identity.js'
import type { Scope } from '../../diagnostics/types.js'
import type { EvidenceRun } from '../model.js'
import type { LoadedRun } from './model.js'

/** How the captured attempts of one execution depart from the attempts that it planned. */
export interface AttemptGaps {
  /** A planned attempt has no capture. */
  missing: boolean
  /** One attempt is planned or captured more than once. */
  repeated: boolean
  /** A first try was captured without being planned. */
  unplanned: boolean
  /** A retry was captured without being planned. */
  unplannedRetry: boolean
}

/** Match planned and captured attempts one to one, keeping every repetition visible. */
export function attemptGaps({ batch, attempts }: EvidenceRun): AttemptGaps {
  const planned = new Set(batch.expected.map(attemptKey))
  const captured = new Set(attempts.map(({ attempt }) => attemptKey(attempt)))
  const extra = attempts.filter(({ attempt }) => !planned.has(attemptKey(attempt)))
  return {
    missing: [...planned].some((key) => !captured.has(key)),
    repeated: planned.size !== batch.expected.length || captured.size !== attempts.length,
    unplanned: extra.some(({ attempt }) => attempt.retry === 0),
    unplannedRetry: extra.some(({ attempt }) => attempt.retry > 0),
  }
}

/** Whether two scopes agree in every dimension except the test revision, which has its own code. */
export function sameWorkspace(left: Scope, right: Scope): boolean {
  return scopeKey({ ...left, testRevision: '' }) === scopeKey({ ...right, testRevision: '' })
}

/**
 * Scope that every execution of a laboratory must share: the one of the first captured reference
 * run, or of the first captured run when the reference has no capture.
 */
export function referenceScope(
  reference: string,
  runs: readonly Pick<LoadedRun, 'request' | 'evidence'>[],
): Scope | undefined {
  const captured = runs.filter(({ evidence }) => evidence !== null)
  const first = captured.find(({ request }) => request.profile === reference) ?? captured[0]
  return first?.evidence?.batch.scope
}
