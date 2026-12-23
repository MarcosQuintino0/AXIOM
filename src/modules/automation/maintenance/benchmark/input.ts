import { isRecord, requireThat as check } from '../../../../core/shared/assertions.js'
import { CASE_ID } from '../../case-id.js'
import { fields, list, oneOf, relativePath, text } from '../../input-fields.js'
import { parseEvidenceSource } from '../evidence.js'
import type { EvidenceSource } from '../model.js'
import { parseCohorts, parseRunCost, parseRunner, runnerKey } from './cost-input.js'
import {
  type BenchmarkRequest,
  type Capacity,
  type DefectRequest,
  EXECUTORS,
  type IsolationGroup,
  JOB_PHASES,
  JOB_USAGE,
  type JobCost,
  type LaboratoryRequest,
  LIMITS,
  type PhaseTimes,
  type Profile,
  PURPOSES,
  type RunRequest,
  SUITE_PHASES,
  type TrialRequest,
} from './model.js'

const SOURCE_FIELDS = ['plan', 'report', 'normalized'] as const
const MAX_WORKERS = 1024
const MAX_PAIR = 1000

function unique(values: readonly string[], message: string) {
  check(new Set(values).size === values.length, message)
}

function items<T>(
  value: unknown,
  where: string,
  max: number,
  parse: (item: unknown, at: string) => T,
): T[] {
  if (value === undefined) return []
  return list(value, where, max).map((item, index) => parse(item, where + '[' + index + ']'))
}

function identified<T extends { id: string }>(values: T[], where: string) {
  unique(
    values.map(({ id }) => id),
    where + ' repeats an id',
  )
  return values
}

function integer(value: unknown, where: string, min: number, max: number) {
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max,
    where + ' must be an integer from ' + min + ' to ' + max,
  )
  return value
}

function amount(value: unknown, where: string) {
  check(
    typeof value === 'number' && Number.isFinite(value) && value >= 0,
    where + ' must be a finite number of at least 0',
  )
  return value
}

function optionalAmount(value: unknown, where: string) {
  return value === undefined ? null : amount(value, where)
}

function optionalCount(value: unknown, where: string) {
  return value === undefined ? null : integer(value, where, 0, Number.MAX_SAFE_INTEGER)
}

function flag(value: unknown, where: string) {
  check(typeof value === 'boolean', where + ' must be a boolean')
  return value
}

function caseName(value: unknown, where: string) {
  const id = text(value, where, 240)
  check(CASE_ID.test(id), where + ' must be a case ID')
  return id
}

function jobCost(value: unknown, where: string): JobCost {
  const data = value === undefined ? {} : fields(value, where, [], [...JOB_PHASES, ...JOB_USAGE])
  const measured = (key: (typeof JOB_PHASES)[number] | (typeof JOB_USAGE)[number]) =>
    optionalAmount(data[key], where + '.' + key)
  return {
    setup: measured('setup'),
    runner: measured('runner'),
    artifacts: measured('artifacts'),
    calls: optionalCount(data.calls, where + '.calls'),
    cpuMs: measured('cpuMs'),
    peakMemoryMb: measured('peakMemoryMb'),
    tokens: optionalCount(data.tokens, where + '.tokens'),
  }
}

function phaseTimes(value: unknown, where: string): PhaseTimes {
  const data = value === undefined ? {} : fields(value, where, [], SUITE_PHASES)
  const measured = (key: (typeof SUITE_PHASES)[number]) =>
    optionalAmount(data[key], where + '.' + key)
  return {
    preparation: measured('preparation'),
    transport: measured('transport'),
    readback: measured('readback'),
    cleanup: measured('cleanup'),
  }
}

function residueCount(value: unknown, where: string) {
  if (value === undefined) return null
  const data = fields(value, where, ['checked', 'remaining'])
  const checked = integer(data.checked, where + '.checked', 0, Number.MAX_SAFE_INTEGER)
  return { checked, remaining: integer(data.remaining, where + '.remaining', 0, checked) }
}

function captureSource(
  data: Record<string, unknown>,
  id: string,
  where: string,
): EvidenceSource | null {
  const declared = SOURCE_FIELDS.filter((key) => data[key] !== undefined)
  if (declared.length === 0) return null
  const source = Object.fromEntries(declared.map((key) => [key, data[key]]))
  return parseEvidenceSource({ ...source, id }, where, relativePath)
}

function executor(value: unknown, where: string): RunRequest['executor'] {
  const data = fields(value, where, ['id', 'kind'])
  return {
    id: text(data.id, where + '.id', 120),
    kind: oneOf(data.kind, where + '.kind', EXECUTORS),
  }
}

function run(value: unknown, where: string): RunRequest {
  const required = ['id', 'profile', 'pair', 'executor', 'playwright']
  const optional = ['warmup', ...SOURCE_FIELDS, 'job', 'phases', 'residue']
  const data = fields(value, where, required, [...optional, 'runner', 'jobs', 'wallMs'])
  const id = text(data.id, where + '.id', 120)
  return {
    ...parseRunCost(data, where),
    id,
    profile: text(data.profile, where + '.profile', 120),
    pair: integer(data.pair, where + '.pair', 1, MAX_PAIR),
    warmup: data.warmup === undefined ? false : flag(data.warmup, where + '.warmup'),
    executor: executor(data.executor, where + '.executor'),
    playwright: relativePath(data.playwright, where + '.playwright'),
    capture: captureSource(data, id, where),
    job: jobCost(data.job, where + '.job'),
    phases: phaseTimes(data.phases, where + '.phases'),
    residue: residueCount(data.residue, where + '.residue'),
  }
}

function trialData(value: unknown, where: string, extra: readonly string[]) {
  const data = fields(value, where, ['id', 'profile', ...extra], SOURCE_FIELDS)
  const id = text(data.id, where + '.id', 120)
  const capture = captureSource(data, id, where)
  check(capture !== null, where + ' requires plan with report, or normalized')
  const trial: TrialRequest = { id, profile: text(data.profile, where + '.profile', 120), capture }
  return { data, trial }
}

function control(value: unknown, where: string): TrialRequest {
  return trialData(value, where, []).trial
}

function defect(value: unknown, where: string): DefectRequest {
  const { data, trial } = trialData(value, where, ['case', 'criterion', 'subject'])
  const at = where + '.subject'
  const subject = fields(data.subject, at, ['stage', 'target', 'field'])
  return {
    ...trial,
    case: caseName(data.case, where + '.case'),
    criterion: text(data.criterion, where + '.criterion', 500),
    subject: {
      stage: oneOf(subject.stage, at + '.stage', ['request', 'api', 'persistence']),
      target: text(subject.target, at + '.target', 500),
      field: text(subject.field, at + '.field', 500),
    },
  }
}

function capacity(value: unknown, where: string): Capacity {
  const data = fields(value, where, ['cores', 'maxWorkers'], ['memoryMb', 'workerMemoryMb'])
  check(data.workerMemoryMb !== 0, where + '.workerMemoryMb must be greater than 0')
  return {
    cores: integer(data.cores, where + '.cores', 1, MAX_WORKERS),
    maxWorkers: integer(data.maxWorkers, where + '.maxWorkers', 1, MAX_WORKERS),
    memoryMb: optionalAmount(data.memoryMb, where + '.memoryMb'),
    workerMemoryMb: optionalAmount(data.workerMemoryMb, where + '.workerMemoryMb'),
  }
}

function profile(value: unknown, where: string): Profile {
  const data = fields(value, where, ['id', 'workers', 'fullyParallel'])
  return {
    id: text(data.id, where + '.id', 120),
    workers: integer(data.workers, where + '.workers', 1, MAX_WORKERS),
    fullyParallel: flag(data.fullyParallel, where + '.fullyParallel'),
  }
}

function group(value: unknown, where: string): IsolationGroup {
  const data = fields(value, where, ['id', 'cases'])
  const cases = list(data.cases, where + '.cases', LIMITS.attempts)
  check(cases.length > 0, where + '.cases must not be empty')
  return {
    id: text(data.id, where + '.id', 120),
    cases: cases.map((item) => caseName(item, where + '.cases')),
  }
}

function requireConsistent(lab: LaboratoryRequest, where: string) {
  const profiles = new Set(lab.profiles.map(({ id }) => id))
  check(profiles.has(lab.reference), where + '.reference is not a declared profile')
  const cited = [...lab.runs, ...lab.controls, ...lab.defects]
  check(
    cited.every((item) => profiles.has(item.profile)),
    where + ' cites an unknown profile',
  )
  check(
    lab.profiles.every(({ workers }) => workers <= lab.capacity.maxWorkers),
    where + ' has a profile with more workers than capacity.maxWorkers',
  )
  unique(
    lab.runs
      .filter(({ warmup }) => !warmup)
      .map((item) => JSON.stringify([item.profile, item.pair])),
    where + ' has two measured runs for one profile and pair',
  )
  unique(
    lab.groups.flatMap(({ cases }) => cases),
    where + '.groups repeats a case',
  )
  requireSameRunner(lab, where)
}

/** A run cannot claim another runner, so no pair mixes identities. */
function requireSameRunner({ runner, runs }: LaboratoryRequest, where: string) {
  const expected = runner ? runnerKey(runner) : null
  check(
    runs.every((item) => !item.runner || runnerKey(item.runner) === expected),
    where + ' has a run with a runner that differs from the laboratory runner',
  )
  unique(
    runs.flatMap(({ jobs }) => (jobs ?? []).map(({ id }) => id)),
    where + ' repeats a job id',
  )
}

function laboratoryLists(data: Record<string, unknown>, where: string) {
  const at = (name: string) => where + '.' + name
  return {
    profiles: identified(
      items(data.profiles, at('profiles'), LIMITS.profiles, profile),
      at('profiles'),
    ),
    runs: identified(items(data.runs, at('runs'), LIMITS.runs, run), at('runs')),
    history: items(data.history, at('history'), LIMITS.history, relativePath),
    groups: identified(items(data.groups, at('groups'), LIMITS.groups, group), at('groups')),
    controls: identified(
      items(data.controls, at('controls'), LIMITS.trials, control),
      at('controls'),
    ),
    defects: identified(items(data.defects, at('defects'), LIMITS.trials, defect), at('defects')),
  }
}

function laboratory(value: unknown, where: string): LaboratoryRequest {
  const required = ['id', 'product', 'version', 'environment', 'capacity', 'reference']
  const optional = ['nativeProject', 'history', 'groups', 'controls', 'defects', 'runner']
  const data = fields(value, where, [...required, 'profiles', 'runs'], optional)
  const project = data.nativeProject
  const lab: LaboratoryRequest = {
    id: text(data.id, where + '.id', 120),
    product: text(data.product, where + '.product', 500),
    version: text(data.version, where + '.version', 500),
    environment: text(data.environment, where + '.environment', 500),
    nativeProject:
      project === undefined || project === '' ? '' : text(project, where + '.nativeProject', 500),
    capacity: capacity(data.capacity, where + '.capacity'),
    reference: text(data.reference, where + '.reference', 120),
    ...laboratoryLists(data, where),
  }
  if (data.runner !== undefined) lab.runner = parseRunner(data.runner, where + '.runner')
  requireConsistent(lab, where)
  return lab
}

/**
 * Validate one benchmark request and fill the absent optional fields. Unknown fields, repeated
 * identities, repeated report paths and references to undeclared profiles are refused.
 */
export function parseBenchmark(value: unknown): BenchmarkRequest {
  check(isRecord(value), 'benchmark must be an object')
  const optional = ['coverage', 'cohorts']
  const data = fields(value, 'benchmark', ['schema', 'purpose', 'laboratories'], optional)
  check(data.schema === 1, 'benchmark.schema must be 1')
  const coverage = items(data.coverage, 'coverage', LIMITS.laboratories, (item, at) =>
    text(item, at, 120),
  )
  unique(coverage, 'coverage repeats an entry')
  const laboratories = identified(
    items(data.laboratories, 'laboratories', LIMITS.laboratories, laboratory),
    'laboratories',
  )
  check(laboratories.length > 0, 'laboratories must not be empty')
  requireDistinctTargets(laboratories)
  unique(
    laboratories.flatMap(({ runs, history }) => [
      ...runs.map(({ playwright }) => playwright),
      ...history,
    ]),
    'A playwright report path is declared twice',
  )
  return {
    schema: 1,
    purpose: oneOf(data.purpose, 'purpose', PURPOSES),
    coverage,
    ...(data.cohorts === undefined ? {} : { cohorts: parseCohorts(data.cohorts) }),
    laboratories,
  }
}

/** One product, version and environment repeats only on explicitly different runners. */
function requireDistinctTargets(laboratories: LaboratoryRequest[]) {
  const seen = new Map<string, Set<string | null>>()
  for (const { product, version, environment, runner } of laboratories) {
    const target = JSON.stringify([product, version, environment])
    const found = seen.get(target) ?? new Set<string | null>()
    const key = runner ? runnerKey(runner) : null
    check(
      !found.size || (key !== null && !found.has(key) && !found.has(null)),
      'laboratories repeat one product, version and environment',
    )
    seen.set(target, found.add(key))
  }
}
