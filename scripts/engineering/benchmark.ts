import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { availableParallelism, cpus, release, totalmem } from 'node:os'

import { requireThat as check } from '../../src/core/shared/assertions.js'
import { analyzeRuns } from '../stability/analysis.js'
import { git } from './base.js'
import { measure } from './cases.js'
import { inventory, suiteLanes } from './test-plan.js'

type Round = Awaited<ReturnType<typeof measure>>

/** Retain failures and the complete manifest, even when the candidate is faster. */
export function compare(serial: Round, candidate: Round) {
  const result = analyzeRuns([serial.cases, candidate.cases])
  const times = { serialMs: serial.ms, candidateMs: candidate.ms }
  return {
    ...times,
    ...result,
    gainPercent: result.passed ? 100 * (1 - candidate.ms / serial.ms) : null,
    serial: Object.fromEntries(serial.cases),
    candidate: Object.fromEntries(candidate.cases),
  }
}

/** Median paired benefit and nearest-rank tail. A warm-up never enters this summary. */
export function statistics(values: number[]) {
  check(values.length > 0, 'No measurements')
  const ordered = values.toSorted((a, b) => a - b)
  const low = ordered[Math.floor((values.length - 1) / 2)]
  const high = ordered[Math.floor(values.length / 2)]
  check(low !== undefined && high !== undefined, 'Missing median')
  return { median: (low + high) / 2, p95: ordered[Math.ceil(values.length * 0.95) - 1] }
}

function snapshot() {
  return {
    head: git('.', 'rev-parse', 'HEAD'),
    status: git('.', 'status', '--porcelain'),
    lock: createHash('sha256').update(readFileSync('package-lock.json')).digest('hex'),
  }
}

function valid(workers: number, count: number) {
  check(
    [2, 4].includes(workers) && Number.isInteger(count) && count >= 1 && count <= 10,
    'Expected 2 or 4 workers and 1..10 pairs',
  )
}

function environment() {
  return {
    platform: process.platform,
    release: release(),
    node: process.version,
    cpu: cpus()[0]?.model,
    parallelism: availableParallelism(),
    memory: totalmem(),
  }
}

function pairedMetrics(pairs: ReturnType<typeof compare>[]) {
  const rows = pairs.slice(1)
  return {
    serial: statistics(rows.map((row) => row.serialMs)),
    candidate: statistics(rows.map((row) => row.candidateMs)),
    gain: statistics(rows.map((row) => row.gainPercent ?? 0)),
  }
}

function orderFor(index: number, workers: number) {
  return index % 2 === 0
    ? { first: workers, second: 1, order: 'BA' }
    : { first: 1, second: workers, order: 'AB' }
}

/** Record alternating pairs under one revision. Dirty runs are only for diagnostics. */
export async function benchmark(
  sample: boolean,
  workers: number,
  count: number,
  execute = measure,
) {
  valid(workers, count)
  const runs: Round['cases'][] = []
  const before = snapshot()
  const files = inventory(sample)
  const pairs = []
  const deadline = sample ? AbortSignal.timeout(900000) : undefined
  for (let index = 0; index <= count; index++) {
    const signal = deadline ?? AbortSignal.timeout(1800000)
    const plan = orderFor(index, workers)
    const first = await execute(files, plan.first, signal)
    const second = await execute(files, plan.second, signal)
    signal.throwIfAborted()
    const pair = plan.first === 1 ? compare(first, second) : compare(second, first)
    pairs.push({ ...pair, order: plan.order, warmup: index === 0 })
    runs.push(first.cases, second.cases)
    if (!analyzeRuns(runs).passed) break
  }
  const clean = !before.status && JSON.stringify(before) === JSON.stringify(snapshot())
  const stability = analyzeRuns(runs)
  const passed = pairs.length === count + 1 && stability.passed
  const metrics = passed ? pairedMetrics(pairs) : null
  return {
    head: before.head,
    lock: before.lock,
    clean,
    ...environment(),
    sample,
    workers,
    groups: suiteLanes(files),
    passed,
    stability,
    metrics,
    pairs,
  }
}
