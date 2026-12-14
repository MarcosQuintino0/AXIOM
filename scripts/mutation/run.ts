import { mkdirSync, writeFileSync } from 'node:fs'

import { Stryker } from '@stryker-mutator/core'

import { enforceDecision, evaluatePilot, explainDecision } from './calibration.js'
import { minimum, pilotTargets, summarizePilot } from './summary.js'

const [option, ...extra] = process.argv.slice(2)
if (extra.length || (option !== undefined && !['--baseline', '--extended'].includes(option)))
  throw new Error('Use --extended, --baseline or omit the option.')
const baseline = option === '--baseline'
const extended = option === '--extended'
const additional = ['scripts/gates/decision.ts', 'src/core/session/usage.ts']
const folder = 'artifacts/mutation/' + (extended ? 'extended' : baseline ? 'baseline' : 'pilot')
const tests = extended
  ? ['tests/unit/decision-usage.test.ts']
  : ['tests/unit/policy.test.ts', 'tests/unit/form-signals.test.ts']
if (!baseline && !extended) tests.push('tests/unit/mutation-behavior.test.ts')

const runner = new Stryker({
  mutate: extended ? additional : [...pilotTargets],
  testRunner: 'command',
  commandRunner: { command: 'node --import tsx --test --test-isolation=none ' + tests.join(' ') },
  coverageAnalysis: 'off',
  reporters: ['clear-text', 'json', 'html'],
  jsonReporter: { fileName: folder + '/mutation.json' },
  htmlReporter: { fileName: folder + '/mutation.html' },
  ignorePatterns: [
    '/dist',
    '/artifacts',
    '/evals',
    '/docs',
    '/skills',
    '/coverage',
    '/.qa',
    '/tests/browser',
    '/tests/contracts',
    '/tests/integration',
  ],
  cleanTempDir: 'always',
  inPlace: false,
  concurrency: 1,
  timeoutMS: 4000,
  timeoutFactor: 1.5,
  dryRunTimeoutMinutes: 1,
  thresholds: { low: minimum.combined, high: minimum.critical, break: null },
})
const started = Date.now()
const results = await runner.runMutationTest()
if (extended) {
  const summary = summarizePilot(results, additional)
  const report = { tests, durationMs: Date.now() - started, ...summary }
  mkdirSync(folder, { recursive: true })
  writeFileSync(folder + '/summary.json', JSON.stringify(report, null, 2) + '\n')
  console.table(summary.files)
  if (summary.files.some((item) => item.timeout + item.other > 0 || !item.meetsTarget))
    throw new Error('Extended mutation targets not met')
} else {
  const summary = evaluatePilot(results, baseline)
  const report = { baseline, tests, durationMs: Date.now() - started, ...summary }
  mkdirSync(folder, { recursive: true })
  writeFileSync(folder + '/summary.json', JSON.stringify(report, null, 2) + '\n')
  console.log(explainDecision(summary.decision))
  enforceDecision(summary.decision)
}
