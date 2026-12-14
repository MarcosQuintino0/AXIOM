import { globSync, mkdirSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'
import { finished } from 'node:stream/promises'
import { run } from 'node:test'

import { analyzeRuns, type Verdict } from './analysis.js'

async function repeat(files: string[]) {
  const results = new Map<string, Verdict>()
  const stream = run({ files, concurrency: 1, isolation: 'process', execArgv: ['--import', 'tsx'] })
  const append = (name: string, state: Verdict) => {
    let key = name
    for (let index = 2; results.has(key); index++) key = name + ' #' + index
    results.set(key, state)
  }
  stream.on('test:pass', (entry) => {
    const location = relative('.', entry.file ?? '.') + ':' + entry.line + ' ' + entry.name
    append(location, entry.skip !== undefined || entry.todo !== undefined ? 'disabled' : 'passed')
  })
  stream.on('test:fail', (entry) => {
    append(relative('.', entry.file ?? '.') + ':' + entry.line + ' ' + entry.name, 'failed')
    console.error(entry.name, entry.details.error)
  })
  stream.resume()
  await finished(stream)
  return results
}

const unit = process.argv[2] === '--unit'
const files = globSync(unit ? 'tests/unit/*.test.ts' : 'tests/**/*.test.ts').sort()
if (!files.length) throw new Error('No test files')
const runs = []
for (let iteration = 1; iteration <= 2; iteration++) {
  const rows = await repeat(files)
  console.log('Run', iteration, rows.size, 'observations')
  runs.push(rows)
}
const summary = analyzeRuns(runs)
mkdirSync('artifacts/engineering', { recursive: true })
writeFileSync(
  unit ? 'artifacts/engineering/stability-unit.json' : 'artifacts/engineering/stability.json',
  JSON.stringify(summary, null, 2) + '\n',
)
console.log(summary)
if (!summary.passed) process.exitCode = 1
