import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import { count } from './budget.js'

const worker = fileURLToPath(new URL('./worker.ts', import.meta.url))

function time(value: unknown) {
  check(
    typeof value === 'number' && Number.isFinite(value) && value >= 0,
    'Invalid benchmark time.',
  )
  return value
}

function measure(volume: number) {
  const args = ['--import', import.meta.resolve('tsx'), worker, String(volume)]
  const output = execFileSync(process.execPath, args, { encoding: 'utf8', timeout: 30000 })
  const row: unknown = JSON.parse(output)
  check(
    isRecord(row) && row.volume === volume && typeof row.startedAt === 'string',
    'Invalid benchmark output.',
  )
  const passed = count(row.passed, 'matches')
  check(passed <= volume, 'More matches than benchmark cases.')
  return {
    volume,
    startedAt: row.startedAt,
    passed,
    signals: count(row.signals, 'signals'),
    startupMs: time(row.startupMs),
    durationMs: time(row.durationMs),
    processingMs: time(row.processingMs),
    peakRssBytes: count(row.peakRssBytes, 'peak RSS'),
    storageBytes: count(row.storageBytes, 'storage'),
  }
}

function median(values: number[]) {
  const sorted = values.sort((left, right) => left - right)
  const middle = sorted[Math.floor(sorted.length / 2)]
  check(middle !== undefined, 'Missing benchmark sample.')
  return middle
}

function batch(volume: number) {
  const samples = Array.from({ length: 3 }, () => measure(volume))
  const middle = (
    key: 'startupMs' | 'processingMs' | 'durationMs' | 'peakRssBytes' | 'storageBytes',
  ) => median(samples.map((row) => row[key]))
  const passed = samples.reduce((total, row) => total + row.passed, 0)
  return {
    volume,
    quality: { passed, total: samples.length * volume },
    median: {
      startupMs: middle('startupMs'),
      processingMs: middle('processingMs'),
      durationMs: middle('durationMs'),
      peakRssBytes: middle('peakRssBytes'),
      storageBytes: middle('storageBytes'),
    },
    samples,
  }
}

/** Run three independent Node processes per size, serially, preserving every observation. */
export function runBenchmark(directory: string) {
  const startedAt = new Date().toISOString()
  const start = performance.now()
  const batches = [100, 1000, 10000].map(batch)
  const valid = batches.every(({ quality }) => quality.passed === quality.total)
  const report = {
    protocol: 'form-signals-v1',
    startedAt,
    durationMs: performance.now() - start,
    node: process.version,
    platform: process.platform,
    architecture: process.arch,
    valid,
    batches,
  }
  mkdirSync(directory, { recursive: true })
  const path = join(directory, startedAt.replaceAll(':', '-') + '.json')
  writeFileSync(path, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
  return { path, ...report }
}
