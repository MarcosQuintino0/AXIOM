import { createHash } from 'node:crypto'
import { relative, resolve } from 'node:path'
import { finished } from 'node:stream/promises'
import { run } from 'node:test'

import { requireThat as check } from '../../src/core/shared/assertions.js'
import type { Verdict } from '../stability/analysis.js'
import { withSuiteTemp } from './suite-temp.js'
import { lanes, suiteLanes } from './test-plan.js'

interface Entry {
  name: string
  nesting: number
  file?: string | undefined
  line?: number | undefined
  column?: number | undefined
  skip?: boolean | string | undefined
  todo?: boolean | string | undefined
  details: { type?: string | undefined }
}

function placeholder(entry: Entry, path: string) {
  return entry.line === 1 && entry.column === 1 && resolve(entry.name) === path
}

/** Node reports ordered start and end events, including containers and empty-file placeholders. */
export function manifest(files: string[]) {
  const missing = new Set(files.map((file) => resolve(file)))
  const cases = new Map<string, Verdict>()
  const parents: string[] = []
  const counts = new Map<string, number>()
  function record(entry: Entry, failed: boolean) {
    const path = resolve(entry.file ?? '.')
    const file = relative('.', path).replaceAll('\\', '/')
    const disabled = entry.skip !== undefined || entry.todo !== undefined
    if (!failed && !disabled && entry.details.type === 'suite') return
    if (!failed && placeholder(entry, path)) return
    const names = [...parents.slice(0, entry.nesting), entry.name]
    const key = JSON.stringify([file, names])
    const index = (counts.get(key) ?? 0) + 1
    counts.set(key, index)
    missing.delete(path)
    cases.set(
      JSON.stringify([file, names, index]),
      failed ? 'failed' : disabled ? 'disabled' : 'passed',
    )
  }
  return {
    start(entry: Pick<Entry, 'name' | 'nesting'>) {
      parents[entry.nesting] = entry.name
    },
    record,
    results() {
      for (const file of missing) cases.set(relative('.', file) + ' (no cases)', 'disabled')
      return cases
    },
  }
}

async function observe(files: string[], concurrency: number, signal?: AbortSignal) {
  const rows = manifest(files)
  const stream = run({
    files,
    concurrency,
    isolation: 'process',
    execArgv: ['--import', 'tsx'],
    ...(signal ? { signal } : {}),
  })
  stream.on('test:start', rows.start)
  stream.on('test:pass', (entry) => rows.record(entry, false))
  stream.on('test:fail', (entry) => {
    rows.record(entry, true)
    console.error(entry.name, entry.details.error)
  })
  stream.resume()
  await finished(stream)
  signal?.throwIfAborted()
  return rows.results()
}

/** Pin the public pilot before comparing either arm, including nested cases. */
export function pilotMatches(cases: Map<string, Verdict>) {
  const ids = JSON.stringify([...cases.keys()].sort())
  return (
    createHash('sha256').update(ids).digest('hex') ===
    '72808b3a5478cddc7c9b824398ec39631f78668f8da0d2eb23f5e806df0c64f7'
  )
}

/** Drain the serial lane separately. No retries and no shared worker process. */
export async function measure(files: string[], workers: number, signal?: AbortSignal) {
  check([1, 2, 4].includes(workers), 'Invalid concurrency')
  signal?.throwIfAborted()
  const start = performance.now()
  const cases = await withSuiteTemp(() => executeGroups(files, workers, signal))
  return { workers, ms: performance.now() - start, cases }
}

async function executeGroups(files: string[], workers: number, signal?: AbortSignal) {
  const { parallel, serial } = suiteLanes(files)
  const cases = new Map<string, Verdict>()
  for (const group of workers === 1 ? [files] : [serial, parallel]) {
    if (!group.length) continue
    const results = await observe(group, group === serial ? 1 : workers, signal)
    for (const [id, value] of results) {
      check(!cases.has(id), 'Duplicate case across groups')
      cases.set(id, value)
    }
  }
  if (!lanes(files).serial.length && !pilotMatches(cases))
    cases.set('Unexpected pilot inventory', 'failed')
  return cases
}
