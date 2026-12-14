import { mkdirSync, writeFileSync } from 'node:fs'

import { Stryker } from '@stryker-mutator/core'

import { summarizePilot } from './summary.js'

if (process.argv.slice(2).some((arg) => arg !== '--baseline'))
  throw new Error('Use --baseline or omit the option.')
const baseline = process.argv.includes('--baseline')
const folder = 'artifacts/mutation/' + (baseline ? 'baseline' : 'pilot')
const tests = ['tests/unit/policy.test.ts', 'tests/unit/form-signals.test.ts']
if (!baseline) tests.push('tests/unit/mutation-behavior.test.ts')
const targets = ['src/core/policy.ts', 'src/tools/form-signals.ts']

const runner = new Stryker({
  mutate: targets,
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
  thresholds: { low: 80, high: 90, break: null },
})
const started = Date.now()
const results = await runner.runMutationTest()
const summary = summarizePilot(results, targets)
const report = { baseline, tests, durationMs: Date.now() - started, ...summary }
mkdirSync(folder, { recursive: true })
writeFileSync(folder + '/summary.json', JSON.stringify(report, null, 2) + '\n')
console.log(
  'Pilot score: ' +
    summary.total.killed +
    '/' +
    summary.total.generated +
    ' killed. Targets are advisory.',
)
if (summary.total.other || summary.total.timeout)
  throw new Error('Mutation pilot incomplete. Review the raw report.')
