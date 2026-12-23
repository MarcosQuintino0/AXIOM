import { compareText } from '../view.js'
import type {
  InfrastructureFailure,
  LoadedLaboratory,
  LoadedRun,
  NativeResult,
  NativeStatus,
  UnstableCase,
} from './model.js'

const UNSUCCESSFUL: readonly NativeStatus[] = ['failed', 'timedOut', 'interrupted']

/** Evidence codes that only repeat what the native status of the same case already says. */
const NATIVE_ECHO = new Map([
  ['native-timeout', 'timed-out'],
  ['native-interrupted', 'interrupted'],
])

/** An unconfirmed comparison is a doubt about the evidence, not a fault of the environment. */
function isComparison(code: string) {
  return (
    code === 'entity-mismatch' ||
    code === 'native-comparison-unconfirmed' ||
    code.endsWith('-comparison-failed')
  )
}

interface CaseHistory {
  retried: boolean
  /** Final statuses seen for each repeat, one per report at most. */
  finals: Map<number, Set<NativeStatus>>
  sources: Set<string>
  attempts: number
  unsuccessful: number
}

function emptyHistory(): CaseHistory {
  return { retried: false, finals: new Map(), sources: new Set(), attempts: 0, unsuccessful: 0 }
}

/** Results of one report grouped by case and repeat, ordered by retry. */
function byRepeat(results: NativeResult[]) {
  const groups = new Map<string, { caseId: string; repeat: number; results: NativeResult[] }>()
  for (const result of [...results].sort((left, right) => left.retry - right.retry)) {
    const { caseId, repeat } = result
    const key = JSON.stringify([caseId, repeat])
    const group = groups.get(key)
    if (group) group.results.push(result)
    else groups.set(key, { caseId, repeat, results: [result] })
  }
  return [...groups.values()]
}

function count(state: CaseHistory, result: NativeResult, source: string) {
  const unsuccessful = UNSUCCESSFUL.includes(result.status)
  state.attempts += 1
  if (unsuccessful) state.unsuccessful += 1
  if (unsuccessful || result.retry > 0) state.sources.add(source)
}

/** Add one report. Skipped results are counted as attempts but never compared. */
function addReport(cases: Map<string, CaseHistory>, results: NativeResult[], source: string) {
  for (const { caseId, repeat, results: attempts } of byRepeat(results)) {
    const state = cases.get(caseId) ?? emptyHistory()
    cases.set(caseId, state)
    for (const result of attempts) count(state, result, source)
    const statuses = attempts.map(({ status }) => status).filter((status) => status !== 'skipped')
    const final = statuses.at(-1)
    if (!final) continue
    if (new Set(statuses).size > 1) state.retried = true
    state.finals.set(repeat, (state.finals.get(repeat) ?? new Set()).add(final))
  }
}

function toUnstable(caseId: string, state: CaseHistory): UnstableCase | null {
  const kinds: UnstableCase['kinds'] = []
  if (state.retried) kinds.push('retry')
  if ([...state.finals.values()].some((finals) => finals.size > 1)) kinds.push('between-runs')
  if (!kinds.length) return null
  const { attempts, unsuccessful } = state
  const sources = [...state.sources].sort(compareText)
  return { caseId, kinds, sources, attempts, unsuccessful }
}

/**
 * Cases whose status changed between retries of one run, or whose final status differs between
 * measured runs and history reports. Warmup runs are left out, as in every statistic.
 */
export function findUnstable(laboratory: LoadedLaboratory): UnstableCase[] {
  const cases = new Map<string, CaseHistory>()
  for (const { request, native } of laboratory.runs)
    if (!request.warmup) addReport(cases, native.results, request.profile)
  for (const native of laboratory.history) addReport(cases, native.results, 'history')
  return [...cases]
    .sort(([left], [right]) => compareText(left, right))
    .flatMap(([caseId, state]) => toUnstable(caseId, state) ?? [])
}

function nativeFailures({ request, native }: LoadedRun): InfrastructureFailure[] {
  const run = request.id
  const failures: InfrastructureFailure[] = []
  if (native.globalErrors > 0) failures.push({ run, caseId: null, code: 'runner-error' })
  for (const { caseId, status } of native.results) {
    if (status === 'timedOut') failures.push({ run, caseId, code: 'timed-out' })
    if (status === 'interrupted') failures.push({ run, caseId, code: 'interrupted' })
  }
  return failures
}

function failureKey({ run, caseId, code }: InfrastructureFailure) {
  return JSON.stringify([run, caseId, code])
}

function runFailures(loaded: LoadedRun): InfrastructureFailure[] {
  const run = loaded.request.id
  const failures = nativeFailures(loaded)
  const native = new Set(failures.map(failureKey))
  for (const { attempt, terminal } of loaded.evidence?.attempts ?? []) {
    if (terminal.kind !== 'interrupted' || isComparison(terminal.code)) continue
    const { caseId } = attempt
    const echo = NATIVE_ECHO.get(terminal.code)
    if (echo && native.has(failureKey({ run, caseId, code: echo }))) continue
    failures.push({ run, caseId, code: terminal.code })
  }
  return failures
}

function compareFailures(left: InfrastructureFailure, right: InfrastructureFailure) {
  return (
    compareText(left.run, right.run) ||
    compareText(left.caseId ?? '', right.caseId ?? '') ||
    compareText(left.code, right.code)
  )
}

/**
 * Technical failures of every run, warmup included. A confirmed functional mismatch is never
 * listed, and history reports are not considered.
 */
export function findInfrastructure(laboratory: LoadedLaboratory): InfrastructureFailure[] {
  const unique = new Map(
    laboratory.runs.flatMap(runFailures).map((failure) => [failureKey(failure), failure]),
  )
  return [...unique.values()].sort(compareFailures)
}
