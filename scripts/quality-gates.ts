import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

import { isRecord } from '../src/contracts/record.js'
import { runGates } from './gates/execute.js'
import { plan } from './gates/policy.js'
import { summary } from './gates/report.js'
import { currentRevision } from './observatory/report.js'

const profile = process.argv[2] ?? 'check'
const expected = plan(profile)
const dashboard = process.argv.includes('--dashboard')
  ? await import('./observatory/dashboard.js')
  : undefined
if (dashboard && profile !== 'release')
  throw new Error('A complete dashboard requires the release profile')
const revision = dashboard?.startDashboard(process.cwd()) ?? currentRevision(process.cwd())
const pkg: unknown = JSON.parse(readFileSync('package.json', 'utf8'))
if (!isRecord(pkg) || !isRecord(pkg.scripts)) throw new Error('Missing scripts')
const commands = new Set(
  Object.entries(pkg.scripts)
    .filter(([, cmd]) => typeof cmd === 'string' && cmd.trim())
    .map(([name]) => name),
)
// Only the CI has memory for simultaneous checks. The computer of a developer keeps the queue.
const together = process.env.CI === 'true' && profile === 'static'
const results = await runGates(expected, process.env.npm_execpath ?? '', commands, together)
if (currentRevision(process.cwd()) !== revision)
  throw new Error('Revision changed during quality checks')
const { html, data } = summary(profile, expected, results)
const recorded = { ...data, revision, base: process.env.QA_BASE_SHA ?? null }
const path = 'artifacts/engineering/gates-' + profile
mkdirSync('artifacts/engineering', { recursive: true })
writeFileSync(path + '.json', JSON.stringify(recorded, null, 2) + '\n')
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
if (dashboard && revision) dashboard.writeDashboard(process.cwd(), results, revision)
if (!data.ok) process.exitCode = 1
