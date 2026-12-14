import { relative, resolve } from 'node:path'
import { finished } from 'node:stream/promises'
import { run } from 'node:test'

import type { Verdict } from './analysis.js'

/** Capture real case outcomes and reject the synthetic pass for an empty file. */
export async function repeat(files: string[]) {
  const missing = new Set(files.map((file) => resolve(file)))
  const results = new Map<string, Verdict>()
  const stream = run({ files, concurrency: 1, isolation: 'process', execArgv: ['--import', 'tsx'] })
  const append = (name: string, state: Verdict) => {
    let key = name
    for (let index = 2; results.has(key); index++) key = name + ' #' + index
    results.set(key, state)
  }
  stream.on('test:pass', (entry) => {
    if (!entry.file || entry.details.type === 'suite') return
    const file = resolve(entry.file)
    if (entry.line === 1 && entry.column === 1 && resolve(entry.name) === file) return
    missing.delete(file)
    const location = relative('.', entry.file ?? '.') + ':' + entry.line + ' ' + entry.name
    append(location, entry.skip !== undefined || entry.todo !== undefined ? 'disabled' : 'passed')
  })
  stream.on('test:fail', (entry) => {
    if (entry.file) missing.delete(resolve(entry.file))
    append(relative('.', entry.file ?? '.') + ':' + entry.line + ' ' + entry.name, 'failed')
    console.error(entry.name, entry.details.error)
  })
  stream.resume()
  await finished(stream)
  for (const file of missing) append(relative('.', file) + ' (no test cases)', 'disabled')
  return results
}
