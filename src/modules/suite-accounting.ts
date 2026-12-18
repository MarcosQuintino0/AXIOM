import { requireThat as check } from '../core/shared/assertions.js'
import { findingId } from './lifecycle/evidence.js'

/**
 * Interpretation of one executed regression. No outcome confirms a product regression:
 * a central mismatch only signals a divergence that still needs independent confirmation.
 */
export type SuiteOutcome =
  'passed' | 'central-mismatch' | 'failed-before-central' | 'technical-error' | 'unclassified'

/** Lifecycle of a suite record. `selected` means nothing was executed. */
export type SuiteState = 'selected' | 'running' | 'completed' | 'interrupted'

/** Overall reading of a suite. It never states that a product regression was confirmed. */
type SuiteConclusion =
  'not-run' | 'incomplete' | 'needs-confirmation' | 'inconclusive' | 'no-divergence-observed'

/** Why a run stopped before executing every selected regression. */
export interface SuiteInterruption {
  /** Regression being executed, absent when the failure happened outside any regression. */
  finding?: string
  reason: 'technical-error' | 'unclassified' | 'exception'
}

type StopReason = Exclude<SuiteInterruption['reason'], 'exception'>

/** Which sealed findings were inventoried and which ones the operator asked for. */
export interface SuiteScope {
  scope: 'all' | 'explicit'
  /** Well-formed finding IDs from the sealed report, in report order. */
  inventory: string[]
  /** Sealed entries whose ID is not a valid finding ID. Only counted, never listed. */
  malformed: number
  /** Inventoried findings left out of an explicit request. Their artifacts are never read. */
  notRequested: string[]
  requested: string[]
  /** Requested IDs that are absent from the sealed inventory. */
  unknown: string[]
}

/** One persisted regression result. `status` keeps the raw runner status for compatibility. */
export interface SuiteEntry {
  finding: string
  status: string
  step: number | undefined
  outcome: SuiteOutcome
}

/** Number of findings per accounting list and per outcome. */
interface SuiteCounts extends Record<SuiteOutcome, number> {
  inventory: number
  malformed: number
  notRequested: number
  requested: number
  unknown: number
  ineligible: number
  selected: number
  executed: number
  remaining: number
}

/** Counts and IDs persisted on every save so a partial record remains interpretable. */
export interface SuiteAccounting {
  state: SuiteState
  scope: SuiteScope['scope']
  conclusion: SuiteConclusion
  /** Always false: a suite run alone never confirms a product regression. */
  regressionConfirmed: false
  inventory: string[]
  notRequested: string[]
  requested: string[]
  unknown: string[]
  /** Requested and inventoried findings without a current, validated regression. */
  ineligible: string[]
  selected: string[]
  /** Findings with a recorded result, in execution order. */
  executed: string[]
  /** Selected findings without a recorded result. */
  remaining: string[]
  outcomes: Record<SuiteOutcome, string[]>
  counts: SuiteCounts
  interruption?: SuiteInterruption
}

/** Minimal runner result read by the classifier. Messages and observations are ignored. */
export interface RegressionRun {
  readonly status: string
  readonly error?: { readonly step?: unknown; readonly action?: unknown } | undefined
}

/** A selected regression. Its last step is the central comparison. */
export interface SuiteCase {
  readonly id: string
  readonly steps: readonly unknown[]
}

/** Snapshot handed to the caller before start, after each result and at the end. */
export interface SuiteSnapshot {
  results: SuiteEntry[]
  accounting: SuiteAccounting
  /** Defined only once the run stops. */
  passed?: boolean
}

/** Split the sealed inventory from the request without consulting any finding artifact. */
export function scopeFindings(
  inventory: readonly string[],
  requested?: readonly string[],
): SuiteScope {
  const wellFormed = inventory.filter((id) => findingId.test(id))
  const valid = [...new Set(wellFormed)]
  const malformed = inventory.length - wellFormed.length
  if (!requested) {
    return {
      scope: 'all',
      inventory: valid,
      malformed,
      notRequested: [],
      requested: [...valid],
      unknown: [],
    }
  }
  const asked = new Set(requested)
  check(asked.size === requested.length, 'Duplicate requested finding')
  return {
    scope: 'explicit',
    inventory: valid,
    malformed,
    notRequested: valid.filter((id) => !asked.has(id)),
    requested: [...requested],
    unknown: requested.filter((id) => !valid.includes(id)),
  }
}

/**
 * Classify a runner result against the declared steps. Only a failed assertion at the final
 * step counts as a central mismatch. Anything not provably one of the known cases is unclassified.
 */
export function classifyOutcome(result: RegressionRun, stepCount: number): SuiteOutcome {
  const { status, error } = result
  if (!Number.isInteger(stepCount) || stepCount < 1) return 'unclassified'
  if (status === 'passed') return error === undefined ? 'passed' : 'unclassified'
  if (status === 'error') return 'technical-error'
  if (status !== 'failed' || error === undefined) return 'unclassified'
  return classifyFailure(error, stepCount)
}

function classifyFailure(
  error: NonNullable<RegressionRun['error']>,
  stepCount: number,
): SuiteOutcome {
  const { step, action } = error
  if (typeof step !== 'number' || !Number.isInteger(step) || step < 1) return 'unclassified'
  if (step === stepCount) return action === 'assert' ? 'central-mismatch' : 'unclassified'
  return step < stepCount ? 'failed-before-central' : 'unclassified'
}

/** Outcomes that make later results untrustworthy and stop the run. */
function stopReason(outcome: SuiteOutcome): StopReason | undefined {
  return outcome === 'technical-error' || outcome === 'unclassified' ? outcome : undefined
}

function conclude(
  state: SuiteState,
  remaining: readonly string[],
  outcomes: Record<SuiteOutcome, string[]>,
): SuiteConclusion {
  if (state === 'selected') return 'not-run'
  if (state !== 'completed' || remaining.length > 0) return 'incomplete'
  if (outcomes['central-mismatch'].length > 0) return 'needs-confirmation'
  const executed = Object.values(outcomes).reduce((total, ids) => total + ids.length, 0)
  if (executed === 0) return 'not-run'
  return outcomes.passed.length === executed ? 'no-divergence-observed' : 'inconclusive'
}

function groupOutcomes(results: readonly SuiteEntry[]): Record<SuiteOutcome, string[]> {
  const grouped: Record<SuiteOutcome, string[]> = {
    passed: [],
    'central-mismatch': [],
    'failed-before-central': [],
    'technical-error': [],
    unclassified: [],
  }
  for (const { finding, outcome } of results) grouped[outcome].push(finding)
  return grouped
}

function checkConsistency(
  scope: SuiteScope,
  selected: readonly string[],
  executed: readonly string[],
  state: SuiteState,
): void {
  check(new Set(selected).size === selected.length, 'Duplicate selected finding')
  check(new Set(executed).size === executed.length, 'Duplicate suite result')
  check(
    selected.every((id) => scope.requested.includes(id) && scope.inventory.includes(id)),
    'Selected finding outside the request',
  )
  check(
    executed.every((id) => selected.includes(id)),
    'Suite result outside the selection',
  )
  check(state !== 'selected' || executed.length === 0, 'Selected suite with results')
  check(state !== 'completed' || executed.length === selected.length, 'Completed suite with gaps')
}

interface ProgressLists {
  ineligible: string[]
  selected: string[]
  executed: string[]
  remaining: string[]
}

function countLists(scope: SuiteScope, lists: ProgressLists) {
  return {
    inventory: scope.inventory.length,
    malformed: scope.malformed,
    notRequested: scope.notRequested.length,
    requested: scope.requested.length,
    unknown: scope.unknown.length,
    ineligible: lists.ineligible.length,
    selected: lists.selected.length,
    executed: lists.executed.length,
    remaining: lists.remaining.length,
  }
}

function countOutcomes(outcomes: Record<SuiteOutcome, string[]>): Record<SuiteOutcome, number> {
  return {
    passed: outcomes.passed.length,
    'central-mismatch': outcomes['central-mismatch'].length,
    'failed-before-central': outcomes['failed-before-central'].length,
    'technical-error': outcomes['technical-error'].length,
    unclassified: outcomes.unclassified.length,
  }
}

/** Build the accounting for a suite state. Rejects inconsistent ledgers instead of repairing them. */
export function accountSuite(
  scope: SuiteScope,
  selected: readonly string[],
  results: readonly SuiteEntry[],
  progress: SuiteState | SuiteInterruption,
): SuiteAccounting {
  const state = typeof progress === 'string' ? progress : 'interrupted'
  const interruption = typeof progress === 'string' ? undefined : progress
  const executed = results.map(({ finding }) => finding)
  checkConsistency(scope, selected, executed, state)
  check((state === 'interrupted') === (interruption !== undefined), 'Interruption mismatch')
  const known = new Set(scope.inventory)
  const ineligible = scope.requested.filter((id) => known.has(id) && !selected.includes(id))
  const remaining = selected.filter((id) => !executed.includes(id))
  const outcomes = groupOutcomes(results)
  const lists: ProgressLists = { ineligible, selected: [...selected], executed, remaining }
  return {
    state,
    scope: scope.scope,
    conclusion: conclude(state, remaining, outcomes),
    regressionConfirmed: false,
    inventory: [...scope.inventory],
    notRequested: [...scope.notRequested],
    requested: [...scope.requested],
    unknown: [...scope.unknown],
    ...lists,
    outcomes,
    counts: { ...countLists(scope, lists), ...countOutcomes(outcomes) },
    ...(interruption ? { interruption: { ...interruption } } : {}),
  }
}

function allPassed(results: readonly SuiteEntry[], total: number): boolean {
  return results.length === total && results.every(({ outcome }) => outcome === 'passed')
}

function stepOf(result: RegressionRun): number | undefined {
  const step = result.error?.step
  return typeof step === 'number' ? step : undefined
}

/**
 * Run the selected regressions in order and hand a snapshot to `persist` before the first run,
 * after every result and when the run stops. A technical or unclassified result stops the run.
 * A thrown error is persisted as an interruption and then rethrown.
 */
export async function runAccounted<T extends SuiteCase>(
  scope: SuiteScope,
  cases: readonly T[],
  run: (item: T) => Promise<RegressionRun>,
  persist: (snapshot: SuiteSnapshot) => void,
): Promise<SuiteSnapshot> {
  const selected = cases.map(({ id }) => id)
  const results: SuiteEntry[] = []
  const record = (state: SuiteState, interruption?: SuiteInterruption): SuiteSnapshot => {
    const accounting = accountSuite(scope, selected, results, interruption ?? state)
    const snapshot: SuiteSnapshot = { results: [...results], accounting }
    if (state !== 'running') snapshot.passed = allPassed(results, cases.length)
    persist(snapshot)
    return snapshot
  }
  record('running')
  for (const item of cases) {
    let result: RegressionRun
    try {
      result = await run(item)
    } catch (cause) {
      try {
        record('interrupted', { finding: item.id, reason: 'exception' })
      } catch (storage) {
        throw new AggregateError([cause, storage], 'Could not record the interrupted regression', {
          cause: storage,
        })
      }
      throw cause
    }
    const outcome = classifyOutcome(result, item.steps.length)
    results.push({ finding: item.id, status: result.status, step: stepOf(result), outcome })
    const reason = stopReason(outcome)
    if (reason) return record('interrupted', { finding: item.id, reason })
    record('running')
  }
  return record('completed')
}
