/** Run one part of the planned tests and record what really ran in a manifest. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { relative, resolve } from 'node:path'
import { finished } from 'node:stream/promises'
import { run } from 'node:test'
import { pathToFileURL } from 'node:url'

import { requireThat as check } from '../../src/core/shared/assertions.js'
import { manifest } from '../engineering/cases.js'
import { withSuiteTemp } from '../engineering/suite-temp.js'
import { suiteLanes } from '../engineering/test-plan.js'
import { compact } from './coverage.js'
import { type Plan, repository } from './plan.js'
import { split } from './split.js'
import type { FileRun, Manifest } from './verify.js'

type Platform = Manifest['platform']
// The machines of public repositories have four cores on both systems.
const WORKERS = 4
// The slowest file takes under three minutes. Longer silence means that a file is stuck.
const SILENCE_MS = 300_000
const posix = (file: string) => relative('.', resolve(file)).replaceAll('\\', '/')

/** Weights of one system, borrowing the other while a system has no measurements. */
export function weights(files: string[], platform: Platform, saved: unknown, workers = WORKERS) {
  // type rationale: versioned file under review; a missing system falls back below.
  const table = saved as Partial<Record<Platform, Record<string, number>>>
  const times = table[platform] ?? table.linux ?? {}
  const concurrent = new Set(suiteLanes(files).parallel)
  return Object.fromEntries(
    Object.entries(times).map(([file, ms]) => [file, concurrent.has(file) ? ms / workers : ms]),
  )
}

/** The timeout of node:test does not end a file that keeps a server or process open. */
function watchdog(limit: number) {
  const running = new Set<string>()
  const timer = setTimeout(() => {
    console.error('Parado há ' + limit / 1000 + ' s:', [...running].join(', '))
    process.stderr.write('', () => process.exit(1))
  }, limit)
  return {
    start: (file: string) => running.add(file),
    end: (file: string) => {
      running.delete(file)
      timer.refresh()
    },
    stop: () => clearTimeout(timer),
  }
}

async function observe(files: string[], concurrency: number) {
  const rows = manifest(files)
  const durations = new Map<string, number>()
  const watch = watchdog(Number(process.env.QA_SILENCE_MS ?? SILENCE_MS))
  const stream = run({
    files,
    concurrency,
    isolation: 'process',
    execArgv: ['--import', import.meta.resolve('tsx')],
  })
  stream.on('test:start', rows.start)
  stream.on('test:pass', (entry) => rows.record(entry, false))
  stream.on('test:fail', (entry) => {
    rows.record(entry, true)
    console.error('FALHOU', entry.file, entry.name, entry.details.error)
  })
  const names = new Set(files)
  stream.on('test:dequeue', (entry) => {
    const file = posix(entry.name)
    if (names.has(file)) watch.start(file)
  })
  stream.on('test:complete', (entry) => {
    const path = resolve(entry.file ?? '.')
    if (entry.line !== 1 || entry.column !== 1 || resolve(entry.name) !== path) return
    durations.set(posix(path), Math.round(entry.details.duration_ms))
    watch.end(posix(path))
  })
  stream.resume()
  await finished(stream)
  watch.stop()
  return { cases: rows.results(), durations }
}

function summarize(files: string[], result: Awaited<ReturnType<typeof observe>>): FileRun[] {
  const rows = new Map(
    files.map((file) => [file, { file, ms: 0, tests: 0, failed: 0, disabled: 0, text: false }]),
  )
  for (const [id, verdict] of result.cases) {
    const empty = id.endsWith(' (no cases)')
    const file = empty
      ? posix(id.slice(0, -' (no cases)'.length))
      : // type rationale: the case key is the array that manifest() serialized.
        String((JSON.parse(id) as unknown[])[0])
    const row = rows.get(file)
    check(row, 'Result for a file outside this part: ' + file)
    if (!empty) row.tests++
    if (verdict !== 'passed') row[verdict]++
  }
  for (const row of rows.values()) row.ms = result.durations.get(row.file) ?? 0
  return [...rows.values()]
}

/** Run the exclusive files first, one at a time, and then the others together. */
export async function execute(files: string[], workers: number) {
  const lanes = workers === 1 ? [files] : Object.values(suiteLanes(files)).reverse()
  const rows: FileRun[] = []
  let ran = false
  try {
    await withSuiteTemp(async () => {
      for (const lane of lanes) {
        if (!lane.length) continue
        const concurrency = lane === lanes[0] ? 1 : workers
        rows.push(...summarize(lane, await observe(lane, concurrency)))
      }
      ran = true
    })
  } catch (error) {
    // A browser may still hold a file on Windows. The results are complete and the runner is
    // discarded, so only the cleanup is reported.
    if (!ran) throw error
    console.warn('Temporary folder left behind.', error)
  }
  return rows
}

function trace(output: string) {
  const preload = new URL('./trace.mjs', import.meta.url).href
  process.env.QA_TRACE_ROOT = process.cwd()
  process.env.QA_TRACE_FILE = output
  process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, '--import=' + preload]
    .filter(Boolean)
    .join(' ')
}

function selected(plan: Plan, shard: number, platform: Platform) {
  const all = plan.tests === 'all' ? repository().tests : plan.tests
  const saved: unknown = JSON.parse(readFileSync('quality/test-times.json', 'utf8'))
  return split(all, weights(all, platform, saved), plan.shards.length)[shard - 1] ?? []
}

/** Trace document readers on Linux and keep raw coverage apart from the one of the runner. */
async function measured(files: string[], platform: Platform, covered: boolean, folder: string) {
  const traced = resolve(folder, 'trace.txt')
  if (platform === 'linux') trace(traced)
  if (covered) process.env.NODE_V8_COVERAGE = resolve('coverage/tmp')
  const rows = await execute(files, Math.min(WORKERS, availableParallelism()))
  delete process.env.NODE_V8_COVERAGE
  const readers = new Set(existsSync(traced) ? readFileSync(traced, 'utf8').split('\n') : [])
  for (const row of rows) row.text = readers.has(row.file)
  return rows
}

function conclude(rows: FileRun[], shard: number) {
  const bad = rows.filter((row) => row.failed || row.disabled || !row.tests)
  const tests = rows.reduce((sum, row) => sum + row.tests, 0)
  console.log('Parte ' + shard + ': ' + rows.length + ' arquivos, ' + tests + ' testes.')
  for (const row of bad) console.error('Problema em ' + row.file, row)
  if (bad.length) process.exitCode = 1
}

async function main(env: NodeJS.ProcessEnv) {
  // type rationale: the plan job output; the part number is validated right below.
  const plan = JSON.parse(env.PLAN ?? '') as Plan
  const shard = Number(env.SHARD)
  const platform: Platform = process.platform === 'win32' ? 'windows' : 'linux'
  check(plan.shards.includes(shard), 'Unknown part: ' + env.SHARD)
  const folder = resolve('artifacts/ci')
  mkdirSync(folder, { recursive: true })
  const covered = env.QA_COVERAGE === 'true'
  const files = selected(plan, shard, platform)
  const rows = await measured(files, platform, covered, folder)
  const report: Manifest = { platform, shard, of: plan.shards.length, files: rows }
  const name = platform + '-' + shard
  writeFileSync(resolve(folder, 'manifest-' + name + '.json'), JSON.stringify(report) + '\n')
  if (covered) compact(process.cwd(), resolve('coverage/tmp'), resolve(folder, 'coverage'), name)
  conclude(rows, shard)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.env)
  // The report is written. A process left open by a test must not hold the machine.
  process.stdout.write('', () => process.exit())
}
