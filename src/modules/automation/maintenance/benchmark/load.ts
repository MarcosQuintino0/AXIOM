import { isDeepStrictEqual } from 'node:util'

import { requireThat as check } from '../../../../core/shared/assertions.js'
import { readMapJson } from '../../../product-map/files.js'
import type { Scope } from '../../diagnostics/types.js'
import { strictJson } from '../../json.js'
import { loadEvidence } from '../evidence.js'
import type { EvidenceRun } from '../model.js'
import { compareText } from '../view.js'
import { requireConsistentJobs } from './cost.js'
import type {
  LaboratoryRequest,
  LoadedLaboratory,
  LoadedRun,
  LoadedTrial,
  NativeReport,
  NativeResult,
  Profile,
  TrialRequest,
} from './model.js'
import { readNativeReport } from './playwright.js'
import { attemptGaps, referenceScope, sameWorkspace } from './reconcile.js'

type Unjudged = Omit<LoadedRun, 'issues'>

/** What a run is compared with beyond its own declaration. */
interface Shared {
  lab: LaboratoryRequest
  runNames: ReadonlyMap<string, number>
  reference: Scope | undefined
}

function runName({ batch }: EvidenceRun) {
  return batch.expected[0]?.run ?? ''
}

async function loadTrials<T extends TrialRequest>(
  root: string,
  requests: T[],
): Promise<LoadedTrial<T>[]> {
  const loaded: LoadedTrial<T>[] = []
  for (const request of requests)
    loaded.push({ request, evidence: await loadEvidence(root, request.capture, undefined) })
  return loaded
}

async function loadReports(root: string, lab: LaboratoryRequest) {
  const seen = new Set<string>()
  const native = async (path: string): Promise<NativeReport> => {
    const report = readNativeReport(await readMapJson(root, path, strictJson), lab.nativeProject)
    check(!seen.has(report.fingerprint), 'The same Playwright execution is declared twice')
    seen.add(report.fingerprint)
    return report
  }
  const runs: Unjudged[] = []
  for (const request of lab.runs) {
    const report = await native(request.playwright)
    const evidence = request.capture ? await loadEvidence(root, request.capture, undefined) : null
    requireConsistentJobs({ request, native: report, evidence })
    runs.push({ request, native: report, evidence })
  }
  const history: NativeReport[] = []
  for (const path of lab.history) history.push(await native(path))
  return { runs, history }
}

function resultKey(
  item: Pick<NativeResult, 'caseId' | 'repeat' | 'retry'>,
  status: NativeResult['status'],
) {
  return JSON.stringify([item.caseId, item.repeat, item.retry, status])
}

// Compared as multisets: a result captured twice does not agree with one reported once.
function sameResults(evidence: EvidenceRun, native: NativeReport) {
  const captured = evidence.attempts.map(({ attempt, nativeStatus }) =>
    resultKey(attempt, nativeStatus),
  )
  const reported = native.results.map((item) => resultKey(item, item.status))
  return isDeepStrictEqual(captured.sort(compareText), reported.sort(compareText))
}

function captureIssues({ evidence, native }: Unjudged, shared: Shared) {
  if (!evidence) return ['capture-missing']
  const { lab, runNames, reference } = shared
  const { scope, delivery } = evidence.batch
  const otherTarget = scope.product !== lab.product || scope.environment !== lab.environment
  const gaps = attemptGaps(evidence)
  const found: [boolean, string][] = [
    [
      otherTarget || (reference !== undefined && !sameWorkspace(scope, reference)),
      'capture-scope-differs',
    ],
    [delivery !== lab.version, 'capture-delivery-differs'],
    [evidence.nativeProject !== lab.nativeProject, 'capture-project-differs'],
    [(runNames.get(runName(evidence)) ?? 0) > 1, 'capture-run-repeated'],
    [scope.testRevision !== reference?.testRevision, 'test-revision-differs'],
    [evidence.foreignAttempts > 0, 'capture-mixed-projects'],
    [!sameResults(evidence, native), 'capture-native-differs'],
    [gaps.missing, 'planned-attempt-missing'],
    [gaps.repeated, 'attempt-repeated'],
    [gaps.unplanned, 'attempt-unplanned'],
    [gaps.unplannedRetry, 'retry-unplanned'],
  ]
  return found.filter(([failed]) => failed).map(([, code]) => code)
}

function settingIssues({ workers, fullyParallel }: NativeReport, profile: Profile) {
  const issues: string[] = []
  if (workers === null) issues.push('workers-unknown')
  else if (workers !== profile.workers) issues.push('workers-differ')
  if (fullyParallel === null) issues.push('parallel-unknown')
  else if (fullyParallel !== profile.fullyParallel) issues.push('parallel-differ')
  return issues
}

function judge(run: Unjudged, shared: Shared): LoadedRun {
  const { request, native } = run
  const profile = shared.lab.profiles.find(({ id }) => id === request.profile)
  check(profile, 'A run cites an unknown profile')
  const issues = [...captureIssues(run, shared), ...settingIssues(native, profile)]
  // Playwright only reports a global duration, including the projects we filtered out.
  if (native.foreign > 0) issues.push('mixed-projects')
  if (native.results.some((result) => result.expectedStatus !== 'passed'))
    issues.push('unexpected-test-contract')
  if (native.globalErrors > 0) issues.push('runner-error')
  if (native.unidentified > 0) issues.push('unidentified-tests')
  if (native.results.length === 0) issues.push('no-results')
  if (request.executor.kind === 'synthetic') issues.push('executor-synthetic')
  return { ...run, issues: [...new Set(issues)].sort(compareText) }
}

function sharedFacts(lab: LaboratoryRequest, runs: Unjudged[], trials: LoadedTrial[]): Shared {
  const runNames = new Map<string, number>()
  for (const { evidence } of [...runs, ...trials]) {
    if (!evidence) continue
    const name = runName(evidence)
    runNames.set(name, (runNames.get(name) ?? 0) + 1)
  }
  return { lab, runNames, reference: referenceScope(lab.reference, runs) }
}

/**
 * Read every file of one laboratory under the QA root. Unreadable or invalid files and a repeated
 * native execution throw. Weak evidence does not: it is listed in the issues of each run.
 */
export async function loadLaboratory(
  root: string,
  request: LaboratoryRequest,
): Promise<LoadedLaboratory> {
  const { runs, history } = await loadReports(root, request)
  const controls = await loadTrials(root, request.controls)
  const defects = await loadTrials(root, request.defects)
  const shared = sharedFacts(request, runs, [...controls, ...defects])
  return { request, runs: runs.map((run) => judge(run, shared)), history, controls, defects }
}
