import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { targets } from '../../scripts/coverage/report.js'
import { plan } from '../../scripts/gates/policy.js'
import { executionPaths, floorChanges, policyErrors } from '../../scripts/gates/protection.js'

function fixture() {
  const floor = JSON.parse(readFileSync('quality/minimum.json', 'utf8'))
  const config = {
    plans: Object.fromEntries(
      ['static', 'test', 'check', 'release'].map((name) => [name, plan(name)]),
    ),
    targets: { ...targets },
    commands: JSON.parse(readFileSync('package.json', 'utf8')).scripts,
    lint: [{ ...floor.maximum }],
    compiler: JSON.parse(readFileSync('tsconfig.json', 'utf8')).compilerOptions,
  }
  return { floor, config }
}

test('the repository floor catches a control missing from both the list and the results', () => {
  const { floor, config } = fixture()
  assert.deepEqual(policyErrors(floor, config), [])
  for (const rules of Object.values(config.plans)) {
    const index = rules.findIndex((row) => row.command === 'lint:duplicates')
    if (index >= 0) rules.splice(index, 1)
  }
  assert.deepEqual(policyErrors(floor, config), ['Missing required gate: lint:duplicates'])
})

test('weakening coverage, lint, compilation and command wiring is visible', () => {
  const { floor, config } = fixture()
  config.targets.lines = 89
  config.lint = [{ ...floor.maximum, complexity: 13 }]
  config.compiler.strict = false
  config.commands.coverage = 'c8 npm run test:all'
  const failures = policyErrors(floor, config)
  assert.deepEqual(failures, [
    'Coverage minimum: lines',
    'Missing or relaxed lint rule: complexity',
    'Compiler option: strict',
    'Command changed: coverage',
  ])
  config.lint = [{}]
  assert.ok(policyErrors(floor, config).includes('Missing or relaxed lint rule: max-depth'))
  config.lint = []
  assert.ok(policyErrors(floor, config).includes('Missing or relaxed lint rule: max-depth'))
})

test('the suite launcher, complete glob and reviewed scheduling stay under policy', () => {
  for (const name of ['scripts/engineering', 'scripts/stability'])
    assert.ok(executionPaths.includes(name))
  for (const [command, token] of [
    ['test:all', 'scripts/engineering/launch.ts'],
    ['test:all', 'tests/**/*.test.ts'],
    ['engineering', 'tsx scripts/engineering/feedback.ts'],
    ['test:parallel', 'npm run engineering -- arm 2'],
  ] as const) {
    const { floor, config } = fixture()
    config.commands[command] = config.commands[command].replace(token, '')
    assert.deepEqual(policyErrors(floor, config), ['Command changed: ' + command])
  }
})

test('the candidate must run the validated example and the requested profiles', () => {
  for (const command of ['example', 'check', 'gates:test', 'gates:release', 'dashboard']) {
    const { floor, config } = fixture()
    config.commands[command] = 'echo ok'
    assert.deepEqual(policyErrors(floor, config), ['Command changed: ' + command])
  }
})

test('the base floor detects simultaneous edits and permits stricter thresholds', () => {
  const { floor } = fixture()
  const next = structuredClone(floor)
  next.static.shift()
  next.strict = []
  next.maximum.complexity = 13
  delete next.maximum['max-depth']
  next.coverage.branches = 84
  delete next.commands.test
  const lost = floorChanges(floor, next)
  for (const key of ['lint:policy', 'strict', 'complexity', 'max-depth', 'branches', 'test'])
    assert.ok(lost.includes(key))
  assert.deepEqual(floorChanges(next, floor), [])
  assert.deepEqual(floorChanges(floor, structuredClone(floor)), [])
  assert.throws(() => floorChanges(null, floor), /floor/)
  assert.throws(() => floorChanges(floor, { ...next, coverage: { lines: '90' } }), /limit/)
})
