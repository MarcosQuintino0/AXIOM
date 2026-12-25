import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { ESLint, Linter } from 'eslint'

import { queues, runGate, runGates } from '../../scripts/gates/execute.js'
import { approved, plan, type Result } from '../../scripts/gates/policy.js'
import { summary } from '../../scripts/gates/report.js'

const rules = plan('release')
const passed: Result[] = rules.map((rule) => ({
  ...rule,
  status: 'passed',
  durationMs: 18,
  exitCode: 0,
  warnings: [],
}))

test('a release needs every required result once, with a successful exit', async () => {
  assert.equal(approved(rules, passed), true)
  assert.equal(approved([], []), false)
  assert.equal(approved(rules, passed.slice(1)), false)
  assert.equal(approved(rules, passed.concat(passed)), false)
  assert.throws(() => plan('typo'), /profile/)
  assert.deepEqual(plan('check'), [...plan('static'), ...plan('test')])
  for (const rule of rules.filter((rule) => rule.level === 'blocker')) {
    const changed = passed.map((row) =>
      row.command === rule.command ? { ...row, exitCode: 1 } : row,
    )
    assert.equal(approved(rules, changed), false)
    const unavailable = await runGate(rule, process.execPath, new Set())
    assert.equal(unavailable.status, 'unavailable')
    const forged = changed.map((row) =>
      row.command === rule.command
        ? { ...row, level: 'warning' as const, status: 'failed' as const, warnings: ['review'] }
        : row,
    )
    assert.equal(approved(rules, forged), false)
  }
})

test('simultaneous checks run each rule once, keep the order and report a failure', async (context) => {
  const checks = plan('static')
  assert.deepEqual(queues(checks, false), [checks])
  const together = queues(checks, true)
  assert.ok(together.length > 1)
  assert.deepEqual(new Set(together.flat()), new Set(checks))
  assert.equal(together.flat().length, checks.length)
  const folder = mkdtempSync(join(tmpdir(), 'qa-gates-'))
  context.after(() => rmSync(folder, { recursive: true, force: true }))
  const npm = join(folder, 'npm.mjs')
  writeFileSync(npm, "process.exitCode = process.argv[3] === 'format:check' ? 1 : 0")
  const some = checks.filter((rule) => ['lint', 'format:check', 'typecheck'].includes(rule.command))
  const results = await runGates(some, npm, new Set(some.map((rule) => rule.command)), true)
  assert.deepEqual(
    results.map((row) => [row.command, row.status]),
    [
      ['typecheck', 'passed'],
      ['lint', 'passed'],
      ['format:check', 'failed'],
    ],
  )
  assert.equal(approved(some, results), false)
})

test('a reviewed integrity change with a successful exit can include informational notes', () => {
  const reviewed = passed.map((row) =>
    row.command === 'lint:integrity' ? { ...row, warnings: ['reviewed move'] } : row,
  )
  assert.equal(approved(rules, reviewed), true)
  assert.match(summary('release', rules, reviewed).html, /reviewed move/)
  const failed = reviewed.map((row) =>
    row.command === 'lint:integrity' ? { ...row, status: 'failed' as const, exitCode: 1 } : row,
  )
  assert.equal(approved(rules, failed), false)
})

test('maintenance diagnostics block every profile that runs the inspection', () => {
  for (const profile of ['static', 'check', 'release']) {
    const expected = plan(profile)
    const diagnostics = passed
      .filter((row) => expected.some((rule) => row.command === rule.command))
      .map((row) =>
        row.command === 'inspect:maintainability' ? { ...row, warnings: ['unused export'] } : row,
      )
    assert.equal(approved(expected, diagnostics), false)
    assert.match(summary(profile, expected, diagnostics).html, /Manutenção<\/strong><span>Falhou/)
    assert.equal(
      approved(
        expected,
        diagnostics.map((row) =>
          row.warnings.length ? { ...row, status: 'failed', exitCode: 1 } : row,
        ),
      ),
      false,
    )
  }
})

test('a warning needs current evidence, a diagnostic and an expected exit', () => {
  const rules = plan('release').map((rule) =>
    rule.command === 'inspect:maintainability' ? { ...rule, level: 'warning' as const } : rule,
  )
  const passed: Result[] = rules.map((rule) => ({
    ...rule,
    status: 'passed',
    exitCode: 0,
    durationMs: 4,
    warnings: [],
  }))
  const result = passed.map((row) =>
    row.level === 'warning'
      ? { ...row, status: 'failed' as const, exitCode: 1, warnings: ['<unsafe>'] }
      : row,
  )
  const decision = summary('release', rules, result)
  assert.equal(decision.data.ok, true)
  assert.match(decision.html, /&lt;unsafe&gt;/)
  assert.doesNotMatch(decision.html, /<unsafe>/)
  assert.equal(
    approved(
      rules,
      result.map((row) => ({ ...row, warnings: [] })),
    ),
    false,
  )
  assert.equal(
    approved(
      rules,
      result.map((row) => (row.level === 'warning' ? { ...row, exitCode: 2 } : row)),
    ),
    false,
  )
  assert.equal(summary('release', rules, result.slice(1)).data.ok, false)
})

test('maintenance rules distinguish TODO references and const assertions from review items', async () => {
  const engine = new ESLint({ overrideConfigFile: 'eslint.maintenance.mjs' })
  const [row] = await engine.lintText(
    `// TODO #37
 const a=1 as const
 // Type rationale: fixture was checked by the parser
 const b=value as number
 // TODO decide
 function sample(a,b,c,d,e){return a as number}`,
    { filePath: 'src/example.ts' },
  )
  assert.deepEqual(row?.messages.map((message) => message.ruleId).sort(), [
    'max-params',
    'qa/review',
    'qa/review',
  ])
})

test('the effective lint configuration enforces empty handlers and parameter naming together', async () => {
  const engine = new ESLint({ overrideConfigFile: 'eslint.quality.mjs' })
  const config = await engine.calculateConfigForFile('scripts/quality-gates.ts')
  const restriction = config?.rules?.['no-restricted-syntax']
  assert.ok(restriction)
  const messages = new Linter()
    .verify('function sample(p){try{return JSON.parse(p)}catch{/* ignored */}}', {
      rules: { 'no-restricted-syntax': restriction },
    })
    .filter((item) => item.ruleId === 'no-restricted-syntax')
    .map((item) => item.message)
  assert.deepEqual(messages, [
    'Name the parameter after its role.',
    'Handle the failure explicitly.',
  ])
})
