import { globSync, mkdirSync, writeFileSync } from 'node:fs'

import { analyzeRuns } from './analysis.js'
import { repeat } from './runner.js'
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
