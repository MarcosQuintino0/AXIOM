import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { inspectIntegrity, isFix } from '../../scripts/gates/integrity.js'
import { enforceIntegrity, replacementHash } from '../../scripts/gates/integrity-loss.js'
import { present, record } from '../support/fixtures.js'

const imports =
  "import check from 'node:assert/strict'; import { test as example } from 'node:test';\n"
const path = 'tests/unit/order.test.ts'
const example = (body: string, title = 'amount') =>
  imports + "example('" + title + "',ctx=>{" + body + '})'
const subject = (text: string) => new Map([[path, text]])
const baseline = subject(example('check.equal(price, 4); check.ok(item)'))
const inspect = (text: string, fix = false) => inspectIntegrity(subject(text), baseline, fix)

test('scaffolds block integration only in production sources and skills', () => {
  const marker = 'QA_SCAFFOLD_INCOMPLETE'
  const files = new Map([
    ['src/area.ts', marker],
    ['skills/name/SKILL.md', 'Title\n' + marker],
    ['docs/model.md', marker],
    [path, "const text='" + marker + "'"],
  ])
  const { errors } = inspectIntegrity(files, new Map(), false)
  assert.equal(errors.length, 2)
  assert.match(errors.join('\n'), /src\/area\.ts:1/)
  assert.match(errors.join('\n'), /skills\/name\/SKILL.md:2/)
})

test('node:test aliases, options, focused suites and test contexts cannot disable tests', () => {
  for (const invalid of [
    "example.skip('a',()=>{})",
    "example['only']('a',()=>{})",
    "example.todo('a')",
    "example('a', ({skip: ignore})=>ignore())",
    "example('description', {skip: 'later'}, ()=>{})",
    "example('description', {only: conditional}, ()=>{})",
    "example('description', {todo: true}, ()=>{})",
    "example('a', ctx => ctx.skip())",
    "example('a', ctx => ctx.todo())",
    "example('a', ctx => ctx.runOnly(true))",
    "example('a', ctx => ctx.test('nested',{skip:true},()=>{}))",
    "import run from 'node:test'; run.only('a')",
    "import {describe as suite} from 'node:test'; suite.skip('a')",
    "import * as nodes from 'node:test'; nodes.it.todo('a')",
    "const paused=example.skip; paused('a')",
    "const options={skip:true};example('a',options,()=>{})",
  ]) {
    const { errors } = inspect(imports + invalid)
    assert.equal(errors.length, 1, invalid)
    assert.match(errors[0] ?? '', /order\.test\.ts:2/, invalid)
  }
})

test('unrelated calls, string fixtures, disabled flags set to false and comments are inert', () => {
  const source =
    imports +
    "// example.skip('x')\nexample('suite.todo()', { skip:false, only:false, todo:false }, ctx=>{ other.skip(); ctx.runOnly(false); check.ok(result) })"
  assert.deepEqual(inspect(source).errors, [])
})

test('assertion loss or weakening is a local warning even when sibling tests grow', () => {
  const replaced =
    example('check.ok(price);check.ok(item)') + ";example('new',()=>check.deepEqual(rows,[1,2]))"
  const { warnings, errors } = inspect(replaced)
  assert.deepEqual(errors, [])
  assert.match(warnings.join('\n'), /amount.*specific/)
  assert.match(inspect(example('check.equal(price,4)')).warnings.join('\n'), /2.*1/)
  const removed = inspectIntegrity(new Map(), baseline, false)
  assert.match(removed.warnings.join('\n'), /order.test.ts.*2.*0/)
})

test('fix titles and branches require a changed effective assertion in a runnable test', () => {
  for (const title of [
    'fix: totals',
    'fix(order)!: rounding',
    'Correção de valor',
    'Corrige o total',
    'hotfix: price',
  ]) {
    assert.ok(isFix('codex/feature/order', title), title)
  }
  assert.ok(isFix('codex/fix/order', ''))
  assert.equal(isFix('codex/feature/fix', 'docs: explain fixes'), false)
  for (const body of [
    "check.equal(price,4,'price changed');check.ok(item)",
    'check.equal(price, 4); check.ok(item); /* check.equal(total,5) */',
    'check.ok(true)',
    'check.ok(2===2)',
    'check.ok(total===total)',
    'check.equal(actual,actual)',
    'check.equal(2,2)',
    "check.fail('todo')",
    'check.ok(price)',
  ]) {
    const report = inspect(example(body, 'renamed'), true)
    assert.match(report.errors.join('\n'), /regression/, body)
  }
  assert.deepEqual(inspect(example('check.equal(price,5); check.ok(item)'), true).errors, [])
  const alias =
    "import { strictEqual as verify } from 'node:assert';import {it} from 'node:test';it('new',()=>verify(sum,3))"
  assert.deepEqual(inspect(alias, true).errors, [])
  assert.match(
    inspectIntegrity(new Map([['tests/helper.ts', alias]]), new Map(), true).errors.join('\n'),
    /regression/,
  )
  assert.match(inspectIntegrity(subject(alias), undefined, true).errors.join('\n'), /base/)
})

test('comparison predicates and context assertions qualify but a moved test does not', () => {
  assert.deepEqual(inspect(example('check.ok(total >= limit)'), true).errors, [])
  assert.deepEqual(inspect(example('ctx.assert.equal(total, 5)'), true).errors, [])
  const moved = new Map([['tests/unit/moved.test.ts', present(baseline.get(path))]])
  const report = inspectIntegrity(moved, baseline, true)
  assert.match(report.errors.join('\n'), /regression/)
  assert.match(report.warnings.join('\n'), /2.*0/)
})

test('the CLI fails on incomplete files and writes a machine-readable report without a Git checkout', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-integrity-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  for (const folder of ['src', 'tests', 'skills']) mkdirSync(join(cwd, folder))
  writeFileSync(join(cwd, 'src', 'draft.ts'), '// QA_SCAFFOLD_INCOMPLETE')
  const script = fileURLToPath(new URL('../../scripts/check-integrity.ts', import.meta.url))
  const run = (base: string) =>
    spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), script], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        QA_BASE_SHA: base,
        GITHUB_HEAD_REF: 'codex/feature/demo',
      },
    })
  const result = run('')
  assert.equal(result.status, 1, result.stderr)
  const report = () =>
    record(JSON.parse(readFileSync(join(cwd, 'artifacts/engineering/integrity.json'), 'utf8')))
  const first = report()
  assert.ok(Array.isArray(first.errors))
  assert.ok(Array.isArray(first.warnings))
  assert.match(first.errors.join('\n'), /src\/draft.ts/)
  assert.match(first.warnings.join('\n'), /base/)
  const malformed = run('bad-base')
  assert.equal(malformed.status, 1, malformed.stderr)
  assert.match(malformed.stderr, /Invalid QA_BASE_SHA/)
  assert.equal(report().base, null)
})

function gate(current: Map<string, string>, base = baseline, input: unknown = []) {
  const report = inspectIntegrity(current, base, false)
  const reviewed = enforceIntegrity(report, input)
  return { ...report, reviewed }
}

test('the gate blocks deletion, generic substitutes and unrelated replacements without removing warnings', () => {
  const deleted = gate(new Map())
  assert.equal(deleted.losses.length, 1)
  assert.equal(deleted.losses[0]?.removedCases, 1)
  assert.equal(deleted.losses[0]?.removedAssertions.length, 2)
  assert.match(deleted.errors.join(' '), /order.test.ts.*lost 1/)
  assert.match(deleted.warnings.join(' '), /2 -> 0/)
  for (const text of [
    example('check.ok(price); check.ok(item)'),
    example('check.equal(price, price);check.ok(item)'),
    example('check.equal(other,4);check.ok(item)'),
    example('check.equal(price,4);check.ok(other)'),
    example('check.equal(price,4)') + "; example('sibling',()=>check.ok(item))",
  ]) {
    const report = gate(subject(text))
    assert.equal(report.errors.length, 1, text)
    assert.equal(report.losses[0]?.removedAssertions.length, 1, text)
  }
  const helper = new Map([['tests/shared.ts', present(baseline.get(path))]])
  assert.equal(gate(helper).errors.length, 1)
  const noCheck = subject(example('verifyTotals()'))
  assert.equal(gate(new Map(), noCheck).losses[0]?.removedCases, 1)
})

test('the gate tracks repetitions, rejection predicates and explicit awaits', () => {
  for (const [before, after] of [
    ['check.ok(price);check.ok(price)', 'check.ok(price)'],
    ['check.throws(run,/missing/)', 'check.throws(run)'],
    ['await check.rejects(load(),/error/)', 'check.rejects(load(),/error/)'],
    ['ctx.assert.ok(a===b)', 'ctx.assert.ok(a)'],
  ] as const) {
    const report = gate(subject(example(after)), subject(example(before)))
    assert.equal(report.losses[0]?.removedAssertions.length, 1, before)
    assert.equal(report.errors.length, 1)
  }
  const repeated = subject(example('check.ok(price)') + "; example('amount',()=>check.ok(price))")
  const single = subject(example('check.ok(price);check.ok(price)'))
  assert.equal(gate(single, repeated).losses[0]?.removedCases, 1)
})

test('a moved and renamed case matches once and a changed message alone preserves the assertion', () => {
  const moved = new Map([
    ['tests/integration/new.test.ts', example('check.equal(price,4);check.ok(item)', 'total')],
  ])
  const report = gate(moved)
  assert.deepEqual(report.errors, [])
  assert.equal(report.moved.length, 1)
  assert.match(present(report.moved[0]).to, /new.test.ts.*total/)
  const two = new Map([
    ...baseline,
    ['tests/unit/extra.test.ts', present(baseline.get(path))] as const,
  ])
  const partial = gate(moved, two)
  assert.equal(partial.moved.length, 1)
  assert.equal(partial.errors.length, 1)
  assert.deepEqual(
    gate(subject(example("check.ok(item,'item');check.equal(price,4,'price')"))).errors,
    [],
  )
  assert.deepEqual(
    gate(subject(example('check.equal(price,4);check.ok(item);check.ok(extra)'))).errors,
    [],
  )
})

test('a targeted review requires changed executable coverage and expires when the replacement changes', () => {
  const text = example('check.deepEqual({price},{price:4});check.ok(item)')
  const revised = subject(text)
  const candidate = gate(revised)
  const review = {
    id: present(candidate.losses[0]).id,
    reason: 'Verify the entire invoice response instead of its price alone',
    reference: '#42',
    replacement: path,
    replacementHash: replacementHash(text),
  }
  const accepted = gate(revised, baseline, [review])
  assert.deepEqual(accepted.errors, [])
  assert.deepEqual(accepted.reviewed, [review])
  assert.match(accepted.warnings.join(' '), /#42/)
  assert.equal(replacementHash(text), replacementHash(text.replaceAll('\n', '\r\n')))
  for (const change of [
    { id: 'a'.repeat(64) },
    { reference: '' },
    { reason: '' },
    { replacement: 'tests/helper.ts' },
  ]) {
    assert.throws(() => gate(revised, baseline, [{ ...review, ...change }]))
  }
  assert.throws(() => gate(revised, baseline, [review, review]), /duplicate/)
  assert.throws(
    () => gate(subject(text + '\n// changed'), baseline, [review]),
    /changed replacement/,
  )
  assert.throws(() => gate(new Map(), baseline, [review]), /changed replacement/)
})

test('adding await to the same rejection check is safe but losing it or changing its predicate is not', () => {
  const asyncTest = (body: string) =>
    subject(imports + "example('operation',async()=>{" + body + '})')
  for (const call of [
    'check.rejects(fetchAmount(), /absent/)',
    'check.doesNotReject(fetchAmount())',
  ]) {
    const original = asyncTest(call)
    const awaited = asyncTest('await ' + call)
    assert.deepEqual(gate(awaited, original).losses, [])
    assert.equal(gate(original, awaited).errors.length, 1)
    const both = asyncTest(call + '; await ' + call)
    assert.equal(gate(awaited, both).losses[0]?.removedAssertions.length, 1)
    assert.deepEqual(gate(asyncTest('await ' + call + '; await ' + call), both).errors, [])
  }
  assert.equal(
    gate(
      asyncTest('await check.rejects(fetchAmount(), /other/)'),
      asyncTest('check.rejects(fetchAmount(), /absent/)'),
    ).errors.length,
    1,
  )
})

test('changing effective equality mode requires review through default, namespace, destructured or named aliases', () => {
  for (const method of ['equal', 'notEqual', 'deepEqual', 'notDeepEqual']) {
    for (const [binding, body] of [
      ['assert', 'assert.' + method],
      ['* as ns', 'ns.' + method],
      ['{ ' + method + ' as compare }', 'compare'],
      ['check', 'const { ' + method + ': cmp } = check; cmp'],
      ['check', "const verify = check['" + method + "']; verify"],
    ] as const) {
      const source = (module: string) =>
        subject(
          "import {test} from 'node:test'; import " +
            binding +
            " from '" +
            module +
            "';test('amount',()=>{" +
            body +
            '(total, 100)})',
        )
      const strict = source('node:assert/strict')
      const legacy = source('node:assert')
      assert.equal(gate(legacy, strict).losses.length, 1, body)
      assert.equal(gate(legacy, strict).errors.length, 1, body)
      assert.equal(gate(strict, legacy).losses.length, 1, body)
      assert.equal(gate(strict, legacy).errors.length, 1, body)
      assert.ok(Object.keys(gate(strict, legacy).replacements).length > 0, body)
    }
  }
})

test('strict named imports, aliases and explicit strict methods keep the same effective comparison', () => {
  const original = subject(example('check.equal(total, 100)'))
  const explicit = example('check.strictEqual(total, 100)').replace('node:assert/strict', 'assert')
  for (const source of [
    explicit,
    example('check.strict.equal(total,100)').replace('node:assert/strict', 'node:assert'),
    example('check.equal(total,100)').replace(
      "check from 'node:assert/strict'",
      "{strict as check} from 'assert'",
    ),
    example('ctx.assert.strictEqual(total, 100)'),
  ])
    assert.deepEqual(gate(subject(source), original).errors, [])
  const loose = example('check.equal(total,100)').replace('node:assert/strict', 'assert')
  assert.equal(gate(subject(loose), subject(explicit)).errors.length, 1)
})
