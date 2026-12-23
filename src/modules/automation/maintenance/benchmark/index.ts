import { requireThat as check } from '../../../../core/shared/assertions.js'
import { readMapJson } from '../../../product-map/files.js'
import { exactJson } from '../exact.js'
import { compareText } from '../view.js'
import { suggestProfile } from './adaptive.js'
import { assessCohorts } from './cohort.js'
import { measureCost, usesCost } from './cost.js'
import { planDistribution } from './distribution.js'
import { parseBenchmark } from './input.js'
import { loadLaboratory } from './load.js'
import type {
  BenchmarkReport,
  BenchmarkRequest,
  LaboratoryReport,
  LoadedLaboratory,
  Purpose,
} from './model.js'
import { PROTOCOL } from './model.js'
import { measurePerformance } from './performance.js'
import { qualify } from './qualification.js'

export { renderBenchmark } from './html.js'

type State = Exclude<BenchmarkReport['status'], 'diagnostic'>

function reportLaboratory(laboratory: LoadedLaboratory, purpose: Purpose): LaboratoryReport {
  const { request, runs } = laboratory
  const performance = measurePerformance(laboratory)
  const { comparisons, unstable } = performance
  return {
    id: request.id,
    product: request.product,
    version: request.version,
    environment: request.environment,
    capacity: request.capacity,
    reference: request.reference,
    runs: runs.map(({ request: run, native, issues }) => ({
      id: run.id,
      profile: run.profile,
      pair: run.pair,
      warmup: run.warmup,
      executor: run.executor.kind,
      durationMs: native.durationMs,
      issues,
    })),
    performance,
    distribution: request.profiles.map((profile) => planDistribution(laboratory, profile)),
    adaptive: suggestProfile(laboratory, performance),
    qualification:
      purpose === 'diagnostic'
        ? []
        : comparisons.map((comparison) => qualify(laboratory, comparison, unstable)),
    ...(request.runner ? { runner: request.runner } : {}),
    ...(usesCost(laboratory) ? { cost: measureCost(laboratory) } : {}),
  }
}

/** One approved candidate is enough. A laboratory without any candidate stays pending. */
function laboratoryState({ qualification }: LaboratoryReport): State {
  const states = qualification.map(({ status }) => status)
  if (states.includes('evidence-sufficient')) return 'evidence-sufficient'
  return states.length && states.every((state) => state === 'rejected') ? 'rejected' : 'pending'
}

function assessCoverage(request: BenchmarkRequest, laboratories: LaboratoryReport[]) {
  const sufficient = laboratories.filter((item) => laboratoryState(item) === 'evidence-sufficient')
  const covered = sufficient.map(({ id }) => id).sort(compareText)
  const declared = [...request.coverage, ...laboratories.map(({ id }) => id)]
  const required = [...new Set(declared)].sort(compareText)
  const products = new Set(sufficient.map(({ product }) => product)).size
  const reasons =
    products < PROTOCOL.laboratories
      ? ['products-insufficient: ' + products + '/' + PROTOCOL.laboratories]
      : []
  return { required, covered, missing: required.filter((id) => !covered.includes(id)), reasons }
}

function overallStatus(
  purpose: Purpose,
  laboratories: LaboratoryReport[],
  { missing, reasons }: BenchmarkReport['coverage'],
  cohorts: BenchmarkReport['cohorts'],
): BenchmarkReport['status'] {
  if (purpose === 'diagnostic') return 'diagnostic'
  const states = (cohorts ?? []).map(({ status }) => status)
  if (laboratories.some((item) => laboratoryState(item) === 'rejected')) return 'rejected'
  // The overall figure never stands above the worst cohort.
  if (states.includes('rejected')) return 'rejected'
  const open = states.some((state) => state !== 'evidence-sufficient')
  return open || missing.length || reasons.length ? 'pending' : 'evidence-sufficient'
}

/** The same execution cannot stand for two products, versions or environments. */
function requireSeparateReports(laboratories: LoadedLaboratory[]) {
  const seen = laboratories.flatMap(({ runs, history }) => [
    ...runs.map(({ native }) => native.fingerprint),
    ...history.map(({ fingerprint }) => fingerprint),
  ])
  check(new Set(seen).size === seen.length, 'Two laboratories cite the same Playwright report')
}

/**
 * Measure and optionally qualify the execution profiles declared in one request. It only reads
 * the declared files: no process is started, the suite is not changed and nothing is accepted.
 */
export async function benchmarkCommand(root: string, path: string): Promise<BenchmarkReport> {
  const request = parseBenchmark(await readMapJson(root, path, exactJson))
  const loaded: LoadedLaboratory[] = []
  for (const item of request.laboratories) loaded.push(await loadLaboratory(root, item))
  requireSeparateReports(loaded)
  const laboratories = loaded.map((item) => reportLaboratory(item, request.purpose))
  const coverage = assessCoverage(request, laboratories)
  const cohorts = assessCohorts(request, laboratories)
  return {
    schema: 1,
    kind: 'automation-benchmark',
    purpose: request.purpose,
    status: overallStatus(request.purpose, laboratories, coverage, cohorts),
    acceptance: 'not-granted',
    coverage,
    laboratories,
    ...(cohorts ? { cohorts } : {}),
  }
}
