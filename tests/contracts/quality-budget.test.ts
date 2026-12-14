import assert from 'node:assert/strict'
import test from 'node:test'

import { ESLint, Linter } from 'eslint'
import ts from 'typescript'

import { assertNoIncrease, parseLimits } from '../../scripts/quality-budget.js'
import { measure } from '../../scripts/quality-metrics.js'

test('reducing legacy debt cannot pay for new violations in another file or rule', () => {
  const baseline = parseLimits('{"src/modules/old.ts":{"complexity:plan":17}}')
  const reduced = parseLimits('{"src/modules/old.ts":{"complexity:plan":14}}')
  assertNoIncrease(baseline, reduced)
  assertNoIncrease(reduced, parseLimits('{}'))
  assert.throws(() => assertNoIncrease(reduced, baseline), /Cannot raise/)
  for (const path of ['src/tools/new.ts', 'src/modules/old.ts']) {
    const next = parseLimits(JSON.stringify({ [path]: { 'max-depth:plan': 4 } }))
    assert.throws(() => assertNoIncrease(baseline, next), /Cannot raise/)
  }
})

test('invalid counts and core exceptions are always rejected', () => {
  assert.throws(
    () => parseLimits('{"src/core/types.ts":{"complexity:plan":14}}'),
    /Invalid legacy scope/,
  )
  assert.throws(
    () => parseLimits('{"src/modules/x.ts":{"complexity:plan":-1}}'),
    /Invalid lint limit/,
  )
})

test('real lint messages distinguish neighboring functions and anonymous callbacks', () => {
  const code = [
    'function old(items) {',
    '  return items.map(x => x || 0).filter(y => y && true)',
    '}',
    'function next(flag) { return flag ? 1 : 0 }',
  ].join('\r\n')
  const source = ts.createSourceFile('input.ts', code, ts.ScriptTarget.Latest, true)
  const messages = new Linter().verify(code, { rules: { complexity: ['error', 1] } })
  const metrics = messages.map((message) => measure(source, message))
  assert.deepEqual(metrics, [
    { key: 'complexity:old/<callback#1>', amount: 2 },
    { key: 'complexity:old/<callback#2>', amount: 2 },
    { key: 'complexity:next', amount: 2 },
  ])
  const issue = messages[0]
  assert.ok(issue)
  assert.equal(measure(source, { ...issue, message: 'unknown measurement' }), undefined)
  assert.equal(measure(source, { ...issue, ruleId: 'other' }), undefined)
})

test('source comments cannot turn off project lint rules', async () => {
  // Single-run inference in CI can read the real policy.ts instead of our in-memory fixture.
  const eslint = new ESLint({
    overrideConfigFile: 'eslint.quality.mjs',
    overrideConfig: {
      languageOptions: { parserOptions: { disallowAutomaticSingleRunInference: true } },
    },
  })
  const body = Array.from(
    { length: 15 },
    (_, index) => 'if (flag === ' + index + ') return true',
  ).join('\n')
  const code = 'function match(flag: number) {\n' + body + '\nreturn false\n}'
  for (const directive of ["/* eslint complexity: 'off' */", '/* eslint-disable complexity */']) {
    const [result] = await eslint.lintText(directive + '\n' + code, {
      filePath: 'src/core/policy.ts',
    })
    const diagnostic = result?.messages.find((issue) => issue.ruleId === 'complexity')
    assert.match(diagnostic?.message ?? '', /'match' has a complexity of 16\./)
  }
})
