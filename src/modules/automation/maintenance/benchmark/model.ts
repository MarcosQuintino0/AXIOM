import type { EvidenceRun, EvidenceSource } from '../model.js'

/** `diagnostic` only measures. `qualification` also judges quality, protocol and gain. */
export const PURPOSES = ['diagnostic', 'qualification'] as const
export type Purpose = (typeof PURPOSES)[number]

/** Who ran the suite. Synthetic reports exercise the tool and never qualify a profile. */
export const EXECUTORS = ['local', 'ci', 'synthetic'] as const
type ExecutorKind = (typeof EXECUTORS)[number]

export const LIMITS = {
  laboratories: 20,
  profiles: 12,
  runs: 200,
  history: 100,
  trials: 200,
  groups: 5000,
  attempts: 50000,
  suiteDepth: 32,
} as const

/** Thresholds of the qualification protocol. They are constants, never request fields. */
export const PROTOCOL = {
  pairs: 10,
  gainPercent: 20,
  laboratories: 2,
  regressionPercent: 20,
  regressionMs: 50,
} as const

export const JOB_PHASES = ['setup', 'runner', 'artifacts'] as const
export const JOB_USAGE = ['calls', 'cpuMs', 'peakMemoryMb', 'tokens'] as const
export const SUITE_PHASES = ['preparation', 'transport', 'readback', 'cleanup'] as const

/** Every measurement can be absent. Absence is null and never becomes zero. */
type Optional<K extends string> = Record<K, number | null>
export type JobCost = Optional<(typeof JOB_PHASES)[number]> & Optional<(typeof JOB_USAGE)[number]>
export type PhaseTimes = Optional<(typeof SUITE_PHASES)[number]>

export interface Capacity {
  cores: number
  maxWorkers: number
  memoryMb: number | null
  /** Measured by the operator. Without it, memory does not limit the suggestion. */
  workerMemoryMb: number | null
}

export interface Profile {
  id: string
  workers: number
  fullyParallel: boolean
}

/** Where the suite ran. Together with product and workers it scopes a qualification. */
export interface RunnerIdentity {
  tool: string
  version: string
  os: string
  /** Machine class, such as `4cpu`. */
  machine: string
}

/** One cohort that the operator expects to qualify. */
export interface CohortRequest {
  product: string
  runner: RunnerIdentity
  workers: number
}

export const JOB_STATUSES = ['passed', 'failed', 'cancelled'] as const
export const PREPARATION_STEPS = ['checkoutMs', 'installMs', 'browserMs', 'setupMs'] as const
export const JOB_STEPS = [...PREPARATION_STEPS, 'executionMs', 'teardownMs'] as const
export type JobStep = (typeof JOB_STEPS)[number]

/** One billed job, including failed, cancelled and repeated ones. */
export interface JobRecord {
  id: string
  status: (typeof JOB_STATUSES)[number]
  repetition: number
  steps: Record<JobStep, number | null>
  billedMinutes: number | null
  /** Declared rule used when the provider figure is not supplied. */
  billing: { roundingMinutes: number; multiplier: number } | null
}

export interface RunRequest {
  runner?: RunnerIdentity
  jobs?: JobRecord[]
  /** Elapsed time from the first job start to the last job end. */
  wallMs?: number
  id: string
  profile: string
  pair: number
  /** Kept in the inventory and excluded from every statistic. */
  warmup: boolean
  executor: { id: string; kind: ExecutorKind }
  /** Path of the native Playwright JSON report. */
  playwright: string
  /** Official API capture of the same execution. Required to qualify. */
  capture: EvidenceSource | null
  job: JobCost
  phases: PhaseTimes
  /** Independent count of synthetic resources after the run. */
  residue: { checked: number; remaining: number } | null
}

export interface TrialRequest {
  id: string
  profile: string
  capture: EvidenceSource
}

/** Another correct delivery, which every case must accept. */
type ControlRequest = TrialRequest

/** Delivery with one intentional defect and the comparison that must catch it. */
export interface DefectRequest extends TrialRequest {
  case: string
  criterion: string
  subject: { stage: 'request' | 'api' | 'persistence'; target: string; field: string }
}

export interface IsolationGroup {
  id: string
  cases: string[]
}

/** One product version in one environment. Laboratories are never summed together. */
export interface LaboratoryRequest {
  id: string
  product: string
  version: string
  environment: string
  runner?: RunnerIdentity
  /** Playwright project under analysis. Empty for the unnamed project. */
  nativeProject: string
  capacity: Capacity
  reference: string
  profiles: Profile[]
  runs: RunRequest[]
  /** Older native reports of the same suite, used only for durations and instability. */
  history: string[]
  groups: IsolationGroup[]
  controls: ControlRequest[]
  defects: DefectRequest[]
}

export interface BenchmarkRequest {
  schema: 1
  purpose: Purpose
  /** Laboratories that the qualification must cover. A missing one keeps the result pending. */
  coverage: string[]
  cohorts?: CohortRequest[]
  laboratories: LaboratoryRequest[]
}

export type NativeStatus = 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted'

/** One result of the native report, reduced to identity, placement and time. */
export interface NativeResult {
  caseId: string
  file: string
  repeat: number
  retry: number
  status: NativeStatus
  expectedStatus: NativeStatus
  /** -1 when the runner was interrupted before the test started. */
  workerIndex: number
  parallelIndex: number
  startedAt: number
  durationMs: number
}

export interface NativeReport {
  /** SHA-256 of the canonical report, used to refuse the same execution declared twice. */
  fingerprint: string
  startedAt: number
  durationMs: number
  /** Values resolved by the runner. Null when the report does not have them. */
  workers: number | null
  fullyParallel: boolean | null
  /** Errors outside the tests. Their messages are discarded. */
  globalErrors: number
  /** Results of the selected project, ordered by case, repeat and retry. */
  results: NativeResult[]
  /** Tests of the selected project without a final `[ID]`. */
  unidentified: number
  /** Results of other Playwright projects. */
  foreign: number
}

/** Evidence of a control or defect, or the reason why it could not be used. */
export interface LoadedTrial<T extends TrialRequest = TrialRequest> {
  request: T
  evidence: EvidenceRun
}

export interface LoadedRun {
  request: RunRequest
  native: NativeReport
  evidence: EvidenceRun | null
  /** Codes that prevent this run from supporting a qualification. */
  issues: string[]
}

export interface LoadedLaboratory {
  request: LaboratoryRequest
  runs: LoadedRun[]
  history: NativeReport[]
  controls: LoadedTrial[]
  defects: LoadedTrial<DefectRequest>[]
}

export interface Summary {
  samples: number
  median: number
  /** Nearest rank. With fewer than 20 samples it equals the maximum. */
  p95: number
  min: number
  max: number
}

/** Distribution-free interval of the median with at least 95% confidence. */
export interface Interval {
  low: number
  high: number
}

export interface PairView {
  pair: number
  reference: string
  candidate: string
  /** Which side started first according to the native reports. */
  first: 'reference' | 'candidate' | 'overlap'
  referenceMs: number
  candidateMs: number
  gainPercent: number
}

export interface CaseChange {
  caseId: string
  pairs: number
  referenceMs: number
  candidateMs: number
  /** Median of the paired differences. Positive means slower. */
  deltaMs: number
  deltaPercent: number | null
  state: 'regressed' | 'improved' | 'within-noise' | 'insufficient'
}

export interface ProfileView {
  id: string
  workers: number
  fullyParallel: boolean
  runs: number
  duration: Summary | null
  /** Share of the available worker time spent inside tests, in percent. */
  utilizationPercent: number | null
  phases: Record<keyof PhaseTimes, Summary | null>
  job: Record<keyof JobCost, Summary | null>
}

export interface Comparison {
  candidate: string
  pairs: PairView[]
  gain: (Summary & { interval: Interval | null }) | null
  cases: CaseChange[]
}

export interface Bottleneck {
  profile: string
  caseId: string
  medianMs: number
  /** Median share of the run duration, in percent. */
  sharePercent: number
}

export interface UnstableCase {
  caseId: string
  /** `retry`: changed inside a run. `between-runs`: final result differs between runs. */
  kinds: ('retry' | 'between-runs')[]
  /** Profiles in which it was seen, or `history`. */
  sources: string[]
  attempts: number
  unsuccessful: number
}

export interface InfrastructureFailure {
  run: string
  caseId: string | null
  code: string
}

export interface PerformanceView {
  profiles: ProfileView[]
  comparisons: Comparison[]
  bottlenecks: Bottleneck[]
  unstable: UnstableCase[]
  infrastructure: InfrastructureFailure[]
}

export interface Lane {
  lane: number
  estimatedMs: number
  groups: string[]
}

/** Estimate from history. It is never a measurement and changes nothing in the suite. */
export interface DistributionView {
  profile: string
  workers: number
  basis: 'estimate'
  /** Sum of the busiest lane, without runner startup or contention. */
  estimatedMs: number | null
  lanes: Lane[]
  /** Planned cases without a usable duration. They are not placed as zero. */
  withoutHistory: string[]
}

export interface AdaptiveView {
  basis: 'estimate'
  workers: number | null
  fullyParallel: boolean | null
  /** Largest number of workers that capacity and observation allow. */
  ceiling: number
  reasons: string[]
}

export type Verdict = 'met' | 'not-met' | 'pending'

export interface CriterionView {
  code:
    'evidence' | 'equivalence' | 'controls' | 'residue' | 'defects' | 'protocol' | 'gain' | 'cost'
  verdict: Verdict
  reasons: string[]
}

export interface DefectView {
  id: string
  profile: string
  caseId: string
  state: 'detected' | 'not-detected' | 'pending'
  reason: string
}

export interface ControlView {
  id: string
  profile: string
  state: 'accepted' | 'false-positive' | 'pending'
  reason: string
}

export interface QualificationView {
  candidate: string
  /** Quality is decided before time: `gain` stays pending until the others are met. */
  status: 'evidence-sufficient' | 'rejected' | 'pending'
  criteria: CriterionView[]
  controls: ControlView[]
  defects: DefectView[]
}

export interface LaboratoryReport {
  id: string
  product: string
  version: string
  environment: string
  capacity: Capacity
  reference: string
  runs: {
    id: string
    profile: string
    pair: number
    warmup: boolean
    executor: ExecutorKind
    durationMs: number
    issues: string[]
  }[]
  performance: PerformanceView
  distribution: DistributionView[]
  adaptive: AdaptiveView
  /** Empty for a diagnostic, which never qualifies. */
  qualification: QualificationView[]
  runner?: RunnerIdentity
  cost?: ProfileCost[]
}

/** Job totals of one profile. A total is null when any run or job lacks the value. */
export interface ProfileCost {
  profile: string
  runs: number
  runsWithoutJobs: number
  jobs: number
  failedJobs: number
  cancelledJobs: number
  repeatedJobs: number
  preparationMs: number | null
  executionMs: number | null
  teardownMs: number | null
  /** Sum of the time of every job. */
  machineMs: number | null
  /** Sum of the elapsed time of every run. */
  wallMs: number | null
  billedMinutes: number | null
}

export interface CohortReport extends CohortRequest {
  /** True when the request listed the cohort, even without measurements. */
  declared: boolean
  status: 'evidence-sufficient' | 'rejected' | 'pending'
  reasons: string[]
  candidates: { laboratory: string; profile: string; status: QualificationView['status'] }[]
}

export interface BenchmarkReport {
  schema: 1
  kind: 'automation-benchmark'
  purpose: Purpose
  status: 'diagnostic' | 'evidence-sufficient' | 'rejected' | 'pending'
  /** The tool never grants acceptance. A person decides with the report. */
  acceptance: 'not-granted'
  coverage: { required: string[]; covered: string[]; missing: string[]; reasons: string[] }
  laboratories: LaboratoryReport[]
  cohorts?: CohortReport[]
}
