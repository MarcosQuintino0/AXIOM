import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

import { isRecord } from '../src/contracts/record.js'
import { runGate } from './gates/execute.js'
import { plan } from './gates/policy.js'
import { summary } from './gates/report.js'

const profile = process.argv[2] ?? 'check'
const expected = plan(profile)
const pkg: unknown = JSON.parse(readFileSync('package.json', 'utf8'))
if (!isRecord(pkg) || !isRecord(pkg.scripts)) throw new Error('Missing scripts')
const commands = new Set(
  Object.entries(pkg.scripts)
    .filter(([, cmd]) => typeof cmd === 'string' && cmd.trim())
    .map(([name]) => name),
)
const results = expected.map((rule) => runGate(rule, process.env.npm_execpath ?? '', commands))
const { html, data } = summary(profile, expected, results)
const path = 'artifacts/engineering/gates-' + profile
mkdirSync('artifacts/engineering', { recursive: true })
writeFileSync(path + '.json', JSON.stringify(data, null, 2) + '\n')
writeFileSync(path + '.html', html)
console.table(
  results.map(({ command, level, status, durationMs, warnings }) => ({
    command,
    level,
    status: level === 'warning' && status === 'failed' && warnings.length ? 'review' : status,
    durationMs,
    warnings: warnings.length,
  })),
)
console.log(path + '.html')
if (process.argv.includes('--dashboard')) {
  if (profile !== 'release') throw new Error('A complete dashboard requires the release profile')
  const { writeDashboard } = await import('./observatory/dashboard.js')
  writeDashboard(process.cwd(), results)
}
if (!data.ok) process.exitCode = 1
