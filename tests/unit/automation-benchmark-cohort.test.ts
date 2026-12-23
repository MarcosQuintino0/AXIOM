import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { syntheticBenchmark } from '../../examples/automation-benchmark/synthetic.js'
import { billedMinutesOf } from '../../src/modules/automation/maintenance/benchmark/cost.js'
import {
  benchmarkCommand,
  renderBenchmark,
} from '../../src/modules/automation/maintenance/benchmark/index.js'
import { parseBenchmark } from '../../src/modules/automation/maintenance/benchmark/input.js'
import type {
  BenchmarkReport,
  JobRecord,
} from '../../src/modules/automation/maintenance/benchmark/model.js'

type Input = ReturnType<typeof syntheticBenchmark>
type Data = Record<string, unknown>

const RUNNER = { tool: 'playwright', version: '1.60', os: 'linux', machine: '4cpu' }

interface Laboratory extends Data {
  product: string
  reference: string
  runner?: unknown
  runs: (Data & { id: string; profile: string; executor: unknown; jobs?: Data[] })[]
}

const laboratoriesOf = (input: Input) =>
  (input.request as unknown as { laboratories: Laboratory[] }).laboratories

const job = (id: string, minutes: number, extra: Data = {}) => ({
  id,
  status: 'passed',
  checkoutMs: 1000,
  installMs: 2000,
  browserMs: 500,
  setupMs: 500,
  executionMs: 60_000,
  teardownMs: 100,
  billedMinutes: minutes,
  ...extra,
})

/** Real executors, one runner per laboratory and one billed job per run. */
function measured(candidateMinutes = 1) {
  const input = syntheticBenchmark()
  for (const lab of laboratoriesOf(input)) {
    lab.runner = RUNNER
    for (const run of lab.runs) {
      run.executor = { id: 'machine-1', kind: 'local' }
      const minutes = run.profile === lab.reference ? 1 : candidateMinutes
      run.jobs = [job(run.id + '-job', minutes)]
    }
  }
  return input
}

function first<T>(items: readonly T[] | undefined): T {
  const [item] = items ?? []
  assert.ok(item !== undefined)
  return item
}

function declare(input: Input, cohorts: unknown[]) {
  Object.assign(input.request, { cohorts })
  return input
}

function save(t: TestContext, { request, files }: Input) {
  const root = mkdtempSync(join(tmpdir(), 'qa-cohort-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, content] of Object.entries({ ...files, 'pedido.json': request })) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), JSON.stringify(content))
  }
  return root
}

const run = (t: TestContext, input: Input) => benchmarkCommand(save(t, input), 'pedido.json')

const candidateWorkers = (report: BenchmarkReport) =>
  first(first(report.laboratories).performance.profiles.slice(1)).workers

const costCriterion = (report: BenchmarkReport) => {
  const view = first(first(report.laboratories).qualification)
  const found = view.criteria.find(({ code }) => code === 'cost')
  assert.ok(found)
  return found
}

test('keeps the older report shape when no identity or job is declared', async (t) => {
  const report = await run(t, syntheticBenchmark())
  assert.equal('cohorts' in report, false)
  assert.equal('cost' in first(report.laboratories), false)
  assert.equal('runner' in first(report.laboratories), false)
  assert.doesNotMatch(renderBenchmark(report), /Coortes|Jobs cobrados/u)
})

test('qualifies each product and runner as its own cohort', async (t) => {
  const report = await run(t, measured())
  assert.equal(report.status, 'evidence-sufficient')
  assert.equal(report.acceptance, 'not-granted')
  assert.equal(report.cohorts?.length, 2)
  assert.ok(report.cohorts?.every(({ status }) => status === 'evidence-sufficient'))
  assert.equal(costCriterion(report).verdict, 'met')
  const cost = first(first(report.laboratories).cost)
  assert.equal(cost.preparationMs, cost.jobs * 4000)
  assert.equal(cost.billedMinutes, cost.jobs)
  assert.equal(cost.wallMs, cost.machineMs)
})

test('keeps a declared cohort without measurements pending', async (t) => {
  const input = measured()
  const product = first(laboratoriesOf(input)).product
  const other = { ...RUNNER, os: 'windows' }
  const report = await run(t, declare(input, [{ product, runner: other, workers: 4 }]))
  assert.equal(report.status, 'pending')
  const missing = report.cohorts?.find(({ declared }) => declared)
  assert.equal(missing?.status, 'pending')
  assert.deepEqual(missing?.reasons, ['cohort-without-measurements'])
  assert.deepEqual(missing?.candidates, [])
  const page = renderBenchmark(report)
  assert.match(page, /Sem medições para esta coorte/u)
  assert.match(page, /sistema <b>windows<\/b>/u)
})

test('matches a declared cohort to its product, runner and workers', async (t) => {
  const input = measured()
  const product = first(laboratoriesOf(input)).product
  const workers = candidateWorkers(await run(t, input))
  const report = await run(t, declare(input, [{ product, runner: RUNNER, workers }]))
  const declared = report.cohorts?.filter((item) => item.declared)
  assert.equal(declared?.length, 1)
  assert.equal(first(declared).status, 'evidence-sufficient')
  assert.equal(report.status, 'evidence-sufficient')
})

test('rejects a faster profile that is billed more minutes', async (t) => {
  const report = await run(t, measured(2))
  assert.deepEqual(costCriterion(report).reasons, ['billed-minutes-increased'])
  assert.equal(costCriterion(report).verdict, 'not-met')
  assert.equal(report.status, 'rejected')
  assert.ok(report.cohorts?.every(({ status }) => status === 'rejected'))
  assert.match(renderBenchmark(report), /Minutos cobrados acima da referência/u)
})

test('counts failed and repeated jobs against the candidate', async (t) => {
  const input = measured()
  const lab = first(laboratoriesOf(input))
  const candidate = first(lab.runs.filter(({ profile }) => profile !== lab.reference))
  candidate.jobs?.push(job('retry', 1, { status: 'failed', repetition: 1 }))
  const report = await run(t, input)
  assert.equal(costCriterion(report).verdict, 'not-met')
  const cost = first(first(report.laboratories).cost?.slice(1))
  assert.equal(cost.failedJobs, 1)
  assert.equal(cost.repeatedJobs, 1)
  assert.equal(cost.wallMs, null)
})

test('keeps missing cost pending and distinct from zero', async (t) => {
  const input = measured()
  const runs = first(laboratoriesOf(input)).runs
  delete first(runs).jobs
  delete first(runs.slice(1).at(0)?.jobs).installMs
  delete first(runs.slice(2).at(0)?.jobs).billedMinutes
  const report = await run(t, input)
  const { verdict, reasons } = costCriterion(report)
  assert.equal(verdict, 'pending')
  for (const code of ['job-cost-missing', 'job-phase-missing', 'billed-minutes-missing'])
    assert.ok(
      reasons.some((reason) => reason.startsWith(code)),
      code,
    )
  assert.equal(report.status, 'pending')
  assert.equal(first(first(report.laboratories).cost).preparationMs, null)
  assert.match(renderBenchmark(report), /sem medição/u)
})

test('requires job cost once a runner identity is declared', async (t) => {
  const input = measured()
  for (const lab of laboratoriesOf(input)) for (const item of lab.runs) delete item.jobs
  const report = await run(t, input)
  assert.equal(costCriterion(report).verdict, 'pending')
  assert.equal(report.status, 'pending')
})

test('reports cohorts of a diagnostic without qualifying them', async (t) => {
  const input = measured()
  input.request.purpose = 'diagnostic'
  const report = await run(t, input)
  assert.equal(report.status, 'diagnostic')
  assert.deepEqual(first(report.cohorts).reasons, ['diagnostic-does-not-qualify'])
  assert.equal(first(report.cohorts).status, 'pending')
})

test('refuses job totals that contradict the native report or the wall time', async (t) => {
  const short = measured()
  first(first(first(laboratoriesOf(short)).runs).jobs).executionMs = 1
  await assert.rejects(run(t, short), /less time than the Playwright report/u)
  const wall = measured()
  first(first(laboratoriesOf(wall)).runs).wallMs = 10
  await assert.rejects(run(t, wall), /wallMs is shorter/u)
})

test('refuses invalid identities, jobs and cohorts', () => {
  const cases: [RegExp, (input: Input) => void][] = [
    [
      /differs from the laboratory runner/u,
      (input) => {
        first(first(laboratoriesOf(input)).runs).runner = { ...RUNNER, os: 'mac' }
      },
    ],
    [
      /differs from the laboratory runner/u,
      (input) => {
        const lab = first(laboratoriesOf(input))
        delete lab.runner
        first(lab.runs).runner = RUNNER
      },
    ],
    [
      /cohorts repeats/u,
      (input) => {
        const cohort = { product: 'p', runner: RUNNER, workers: 2 }
        declare(input, [cohort, cohort])
      },
    ],
    [
      /repeats a job id/u,
      (input) => {
        const jobs = first(first(laboratoriesOf(input)).runs).jobs
        jobs?.push({ ...first(jobs) })
      },
    ],
    [/executionMs must be/u, mutateJob({ executionMs: -1 })],
    [/installMs must be/u, mutateJob({ installMs: 1e300 })],
    [/billedMinutes must be/u, mutateJob({ billedMinutes: -1 })],
    [/repetition must be/u, mutateJob({ repetition: 0.5 })],
    [/both billedMinutes and billing/u, mutateJob({ billing: {} })],
    [
      /multiplier must be greater than 0/u,
      mutateJob({ billedMinutes: undefined, billing: { roundingMinutes: 1, multiplier: 0 } }),
    ],
    [
      /jobs must not be empty/u,
      (input) => {
        first(first(laboratoriesOf(input)).runs).jobs = []
      },
    ],
    [
      /wallMs requires jobs/u,
      (input) => {
        const item = first(first(laboratoriesOf(input)).runs)
        delete item.jobs
        item.wallMs = 5
      },
    ],
  ]
  for (const [message, change] of cases) {
    const input = measured()
    change(input)
    const request = JSON.parse(JSON.stringify(input.request)) as unknown
    assert.throws(() => parseBenchmark(request), message)
  }
})

function mutateJob(extra: Data) {
  return (input: Input) => {
    Object.assign(first(first(first(laboratoriesOf(input)).runs).jobs), extra)
  }
}

test('repeats a product and version only on explicitly different runners', () => {
  const input = measured()
  const lab = first(laboratoriesOf(input))
  const copy = {
    ...structuredClone(lab),
    id: 'copy',
    runner: { ...RUNNER, os: 'windows' },
    runs: [],
  }
  laboratoriesOf(input).push(copy)
  assert.equal(parseBenchmark(input.request).laboratories.length, 3)
  copy.runner = RUNNER
  assert.throws(() => parseBenchmark(input.request), /repeat one product/u)
  delete (copy as Data).runner
  assert.throws(() => parseBenchmark(input.request), /repeat one product/u)
})

test('rounds each billed job by the declared rule and multiplier only', () => {
  const steps = {
    checkoutMs: 0,
    installMs: 0,
    browserMs: 0,
    setupMs: 0,
    executionMs: 61_000,
    teardownMs: 0,
  }
  const record: JobRecord = {
    id: 'j',
    status: 'cancelled',
    repetition: 0,
    steps,
    billedMinutes: null,
    billing: { roundingMinutes: 1, multiplier: 2 },
  }
  assert.equal(billedMinutesOf(record), 4)
  assert.equal(
    billedMinutesOf({
      ...record,
      steps: { ...steps, executionMs: 4200 },
      billing: { roundingMinutes: 0.01, multiplier: 1 },
    }),
    0.07,
  )
  assert.equal(
    billedMinutesOf({
      ...record,
      steps: { ...steps, executionMs: 20_000_000.1, setupMs: 39_999.9 },
      billing: { roundingMinutes: 1, multiplier: 1 },
    }),
    334,
  )
  assert.throws(() => billedMinutesOf({ ...record, billedMinutes: 1e-10 }), /decimal places/u)
  assert.equal(billedMinutesOf({ ...record, billedMinutes: 0 }), 0)
  assert.equal(billedMinutesOf({ ...record, billing: null }), null)
  assert.equal(billedMinutesOf({ ...record, steps: { ...steps, setupMs: null } }), null)
})

test('escapes cohort identities in the page', async (t) => {
  const attack = '<img src=x>'
  const report = await run(
    t,
    declare(measured(), [{ product: attack, runner: { ...RUNNER, machine: attack }, workers: 1 }]),
  )
  const page = renderBenchmark(report)
  assert.ok(!page.includes('<img'))
  assert.doesNotMatch(page, /<script|https?:|src=['"]/u)
  assert.match(page, /&lt;img src=x&gt;/u)
})

test('does not hide a small increase behind display precision', async (t) => {
  const report = await run(t, measured(1.00001))
  assert.equal(costCriterion(report).verdict, 'not-met')
})
