import { isDeepStrictEqual } from 'node:util'

import type { Evidence } from './evidence.js'
import { evaluateTrace } from './evidence.js'
import { attemptKey, scopeKey } from './identity.js'
import type { Attempt, Batch, Trace } from './types.js'

type AttemptState =
  'matched' | 'foreign' | 'historical' | 'extra' | 'duplicate' | 'conflict' | 'invalid'

interface IndexedTrace {
  trace: Trace
  traceIndex: number
}

interface MatchedTrace extends IndexedTrace {
  evidence: Evidence
}

interface InspectedTrace extends IndexedTrace {
  state: AttemptState
  evidence?: Evidence
}

function excludedState(batch: Batch, trace: Trace): 'foreign' | 'historical' | undefined {
  if (
    trace.scope.organization !== batch.scope.organization ||
    trace.scope.product !== batch.scope.product
  )
    return 'foreign'
  if (trace.delivery !== batch.delivery || scopeKey(trace.scope) !== scopeKey(batch.scope))
    return 'historical'
  return undefined
}

function duplicateState(entries: readonly IndexedTrace[]) {
  const first = entries[0]?.trace
  return entries.every((entry) => isDeepStrictEqual(entry.trace, first)) ? 'duplicate' : 'conflict'
}

function inspectTrace(
  entry: IndexedTrace,
  duplicate: 'duplicate' | 'conflict' | undefined,
  expectedCount: number,
): InspectedTrace {
  if (duplicate) return { ...entry, state: duplicate }
  if (expectedCount === 0) return { ...entry, state: 'extra' }
  if (expectedCount > 1) return { ...entry, state: 'conflict' }
  const evidence = evaluateTrace(entry.trace)
  return evidence ? { ...entry, state: 'matched', evidence } : { ...entry, state: 'invalid' }
}

function duplicateIndexes(current: ReadonlyMap<string, IndexedTrace[]>) {
  const indexes = new Map<number, 'duplicate' | 'conflict'>()
  for (const group of current.values()) {
    if (group.length < 2) continue
    const state = duplicateState(group)
    for (const entry of state === 'duplicate' ? group.slice(1) : group)
      indexes.set(entry.traceIndex, state)
  }
  return indexes
}

function inspect(batch: Batch, expected: ReadonlyMap<string, Attempt[]>) {
  const entries = batch.traces.map((trace, traceIndex) => ({ trace, traceIndex }))
  const current = new Map<string, IndexedTrace[]>()
  const excluded = new Map<number, 'foreign' | 'historical'>()
  for (const entry of entries) {
    const state = excludedState(batch, entry.trace)
    if (state) {
      excluded.set(entry.traceIndex, state)
      continue
    }
    const key = attemptKey(entry.trace.attempt)
    const group = current.get(key) ?? []
    group.push(entry)
    current.set(key, group)
  }
  const duplicates = duplicateIndexes(current)
  return entries.map((entry): InspectedTrace => {
    const state = excluded.get(entry.traceIndex)
    if (state) return { ...entry, state }
    const key = attemptKey(entry.trace.attempt)
    return inspectTrace(entry, duplicates.get(entry.traceIndex), expected.get(key)?.length ?? 0)
  })
}

function summarizeAttempts(inspected: InspectedTrace[]) {
  const groups = Map.groupBy(
    inspected.filter(({ state }) => state === 'matched'),
    ({ trace }) => trace.attempt.caseId,
  )
  const unstableCases = []
  for (const [key, entries] of groups) {
    const statuses = new Set(entries.map(({ trace }) => trace.terminal.kind))
    if (statuses.has('passed') && statuses.has('failed')) unstableCases.push(key)
  }
  return unstableCases
}

function missingAttempts(expected: Attempt[], matched: ReadonlySet<string>) {
  return expected.filter((entry) => !matched.has(attemptKey(entry)))
}

function pendingIndexes(inspected: InspectedTrace[]) {
  return inspected
    .filter(
      ({ state, trace }) =>
        state !== 'matched' ||
        trace.terminal.kind === 'skipped' ||
        trace.terminal.kind === 'interrupted',
    )
    .map(({ traceIndex }) => traceIndex)
}

/** Reconcile each reported attempt once with its independently declared execution identity. */
export function reconcile(batch: Batch) {
  const expected = Map.groupBy(batch.expected, attemptKey)
  const inspected = inspect(batch, expected)
  const matched: MatchedTrace[] = inspected.flatMap((entry) =>
    entry.evidence
      ? [{ trace: entry.trace, traceIndex: entry.traceIndex, evidence: entry.evidence }]
      : [],
  )
  const missing = missingAttempts(
    batch.expected,
    new Set(matched.map(({ trace }) => attemptKey(trace.attempt))),
  )
  const attempts = inspected.map(({ traceIndex, state, trace }) => ({
    traceIndex,
    state,
    attempt: trace.attempt,
    scope: trace.scope,
    delivery: trace.delivery,
    terminal: trace.terminal,
  }))
  const complete =
    batch.expected.length > 0 &&
    missing.length === 0 &&
    attempts.every(
      ({ state, attempt, scope }) =>
        state === 'matched' ||
        (state === 'historical' &&
          scopeKey(scope) === scopeKey(batch.scope) &&
          expected.has(attemptKey(attempt))),
    )
  const report = {
    verdict: complete ? ('complete' as const) : ('incomplete' as const),
    scope: batch.scope,
    delivery: batch.delivery,
    expectedAttempts: batch.expected.length,
    reconciledAttempts: matched.length,
    duplicateExpectations: Array.from(expected).flatMap(([key, group]) =>
      group.length > 1 ? [{ identity: key, count: group.length }] : [],
    ),
    unmatchedExpected: missing,
    unstableCases: summarizeAttempts(inspected),
    pendingTraceIndexes: pendingIndexes(inspected),
    attempts,
  }
  return { report, matched }
}
