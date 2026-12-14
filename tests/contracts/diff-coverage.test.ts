import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { coverageIndex, measureFile } from '../../scripts/coverage/measurement.js'
import { coverageReport } from '../../scripts/coverage/report.js'
import { field, present, record } from '../support/fixtures.js'

const cli = fileURLToPath(new URL('../../scripts/check-coverage.ts', import.meta.url))
const target = 'src/cart.ts'
const original = 'const quantity = 1\nconst price = 5\nconst total = price * quantity\n'
const revised = original.replace('price = 5', 'price = 6')

function fixture(t: TestContext) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'qa changed lines '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  function write(path: string, contents: string) {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, contents)
  }
  function git(...args: string[]) {
    return execFileSync(
      'git',
      ['-c', 'core.autocrlf=false', '-c', 'core.hooksPath=disabled-hooks', ...args],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim()
  }
  git('init', '--quiet')
  write(target, original)
  write('src/old name.ts', 'const first = "one"\nconst second = "two"\nconst third = "three"\n')
  write('src/obsolete.ts', 'const obsolete = true\n')
  git('add', 'src')
  git(
    '-c',
    'user.name=QA',
    '-c',
    'user.email=qa@example.invalid',
    'commit',
    '--no-gpg-sign',
    '-qm',
    'Historical fixture',
  )
  const base = git('rev-parse', 'HEAD')
  const data = (files: unknown) => write('coverage/coverage-final.json', JSON.stringify(files))
  const report = () => coverageReport(root, base)
  function invoke(strict: boolean) {
    const args = ['--import', import.meta.resolve('tsx'), cli]
    if (strict) args.push('--strict')
    const child = spawnSync(process.execPath, args, {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, QA_BASE_SHA: base },
    })
    const artifact = record(
      JSON.parse(readFileSync(join(root, 'artifacts/engineering/coverage.json'), 'utf8')),
    )
    return { code: child.status, artifact }
  }
  return { root, write, git, base, data, report, invoke }
}

const location = (line: number) => ({ start: { line, column: 0 }, end: { line, column: 8 } })

function counters(hits: number[], arms: number[] = []) {
  return {
    statementMap: Object.fromEntries(hits.map((_, index) => [index, location(index + 1)])),
    s: Object.fromEntries(hits.entries()),
    branchMap: arms.length
      ? { '0': { line: 2, locations: arms.map((_, index) => location(index + 2)) } }
      : {},
    b: arms.length ? { '0': arms } : {},
  }
}

test('new-side line numbers survive multiple edits, renames, additions, and local unstaged files', (t) => {
  const { git, write, data, report, root } = fixture(t)
  git('mv', 'src/old name.ts', 'src/new name.ts')
  write('src/new name.ts', 'const first = "one"\nconst second = "changed"\nconst third = "three"\n')
  git('rm', 'src/obsolete.ts')
  write('src/new.ts', 'const one = 1\nconst two = 2\n')
  git('add', 'src/new.ts')
  write(
    target,
    original
      .replace('quantity = 1', 'quantity = 3')
      .replace('price * quantity', 'quantity * price'),
  )
  write('src/local.mjs', 'export default true')
  write('src/layout.css', 'body {}')
  data({
    [join(root, target)]: counters([1, 0, 1]),
    'src/new name.ts': counters([0, 1, 0]),
    'src/new.ts': counters([0, 1]),
    'src/local.mjs': counters([0]),
  })
  const result = report()
  const file = (path: string) => present(result.files.find((entry) => entry.path === path))
  assert.equal(result.status, 'below-target')
  assert.equal(file('src/new name.ts').previous, 'src/old name.ts')
  assert.equal(file('src/new name.ts').kind, 'renamed')
  assert.equal(file('src/new name.ts').changedLines, 1)
  assert.equal(file(target).changedLines, 2)
  assert.deepEqual(file('src/new.ts').measurement?.lines.missed, [1])
  assert.equal(file('src/local.mjs').kind, 'untracked')
  assert.equal(file('src/layout.css').status, 'asset')
  assert.equal(file('src/obsolete.ts').status, 'deleted')
  assert.equal(result.lines.total, 6)
  assert.equal(result.lines.covered, 4)
  assert.equal(result.branches.percent, null)
})

test('documentation alone, renames without edits and removed lines need no coverage data', (t) => {
  const { git, write, report, invoke } = fixture(t)
  write('README.md', 'Documentation\n')
  git('add', 'README.md')
  assert.deepEqual(report().files, [])
  assert.equal(report().status, 'not-applicable')
  git('mv', 'src/old name.ts', 'src/renamed.ts')
  write(target, original.replace('const price = 5\n', ''))
  const result = report()
  assert.equal(result.files.length, 2)
  assert.ok(result.files.every((file) => file.status === 'no-added-lines'))
  assert.equal(result.lines.percent, null)
  assert.equal(invoke(true).code, 0)
})

test('each branch arm is counted once and shared statement lines use the highest counter', () => {
  const source = counters([0, 0, 1], [1, 0])
  const input = {
    ...source,
    statementMap: { ...source.statementMap, 3: location(2) },
    s: { ...source.s, 3: 5 },
  }
  const measured = measureFile(input, [2, 3])
  assert.equal(measured.lines.covered, 2)
  assert.equal(measured.lines.total, 2)
  assert.deepEqual(measured.branches, {
    covered: 1,
    total: 2,
    missed: [{ line: 3, id: '0', arm: 1 }],
  })
  assert.equal(measureFile(input, [2]).branches.total, 2)
  assert.equal(measureFile(input, [3]).branches.total, 1)
  assert.equal(measureFile(input, [1]).branches.total, 0)
})

test('a missing revision, report, source or changed line cannot appear as passing coverage', (t) => {
  const { root, write, data, report, invoke } = fixture(t)
  write(target, revised)
  for (const base of [undefined, 'HEAD', '0000000000000000000000000000000000000000']) {
    assert.equal(coverageReport(root, base).status, 'unavailable')
  }
  assert.equal(invoke(true).code, 1)
  assert.equal(invoke(false).artifact.status, 'unavailable')
  write('coverage/coverage-final.json', '{')
  assert.equal(report().status, 'unavailable')
  data({ 'dist/cart.js': counters([1, 1, 1]) })
  assert.match(report().errors.join(), /src\/cart.ts/)
  data({ [target]: counters([1]) })
  const result = report()
  assert.equal(result.status, 'unavailable')
  assert.deepEqual(result.files[0]?.measurement?.lines.unmapped, [2])
})

test('malformed line and branch counters are rejected instead of silently disappearing', () => {
  const valid = counters([1, 2], [0, 1])
  for (const malformed of [
    { s: {} },
    { s: { 0: 1, 1: -1 } },
    { branchMap: {} },
    { b: { 0: [1] } },
    { b: { 0: ['1', 0] } },
  ]) {
    assert.throws(() => measureFile({ ...valid, ...malformed }, [2]), /counter|branch/)
  }
})

test('strict mode enforces both targets separately and report mode records the same misses', (t) => {
  const { write, data, invoke, report } = fixture(t)
  write(target, revised)
  data({ [target]: counters([1, 1, 1], [0, 1]) })
  const warning = invoke(false)
  assert.equal(warning.code, 0)
  assert.equal(warning.artifact.mode, 'report')
  assert.equal(warning.artifact.status, 'below-target')
  const blocked = invoke(true)
  assert.equal(blocked.code, 1)
  assert.equal(blocked.artifact.mode, 'strict')
  assert.deepEqual(blocked.artifact.branches, warning.artifact.branches)
  data({ [target]: counters([1, 0, 1], [1, 1]) })
  assert.equal(report().lines.percent, 0)
  assert.equal(invoke(true).code, 1)
  data({ [target]: counters([0, 1, 0]) })
  assert.equal(invoke(true).code, 0)
  assert.equal(report().status, 'passed')
})

test('exactly 90 percent of lines and 85 percent of branch arms meet the targets', (t) => {
  const { write, data, report } = fixture(t)
  write(
    'src/new.ts',
    Array.from({ length: 10 }, (_, index) => 'const item' + index + ' = 0').join('\n'),
  )
  const entries = counters(
    Array.from({ length: 10 }, (_, index) => Number(index < 9)),
    Array.from({ length: 20 }, (_, index) => Number(index < 17)),
  )
  data({ 'src/new.ts': entries })
  const result = report()
  assert.equal(result.lines.percent, 90)
  assert.equal(result.branches.percent, 85)
  assert.equal(result.status, 'passed')
})

test('a binary source cannot be mistaken for an empty diff', (t) => {
  const { write, git, report } = fixture(t)
  write('src/unreadable.ts', 'bad\0source')
  git('add', 'src/unreadable.ts')
  const result = report()
  assert.equal(result.status, 'unavailable')
  assert.match(result.errors.join(), /Binary source/)
})

test('c8 maps a compiled CLI execution back to TypeScript and includes untouched sources', (t) => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'qa coverage '))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  // A nested c8 invocation must never clear the calling suite's V8 data.
  const env = { ...process.env }
  delete env.NODE_V8_COVERAGE
  execFileSync(
    process.execPath,
    [
      'node_modules/c8/bin/c8.js',
      '--all',
      '--src',
      'src',
      '--include',
      'src/**/*.ts',
      '--include',
      'src/**/*.mjs',
      '--exclude-after-remap',
      '--reporter=json',
      '--reports-dir',
      dir,
      '--temp-directory',
      join(dir, 'raw'),
      process.execPath,
      'src/cli.mjs',
      '--version',
    ],
    { cwd: root, env, timeout: 30000 },
  )
  const files = coverageIndex(root, join(dir, 'coverage-final.json'))
  assert.ok(files.has('src/cli.mjs'))
  assert.ok(files.has('src/cli.ts'))
  assert.ok(!files.has('dist/cli.js'))
  assert.ok([...files.values()].some((file) => field(file, 'all') === true))
  const doc = record(files.get('src/cli/documentation.ts'))
  const entry = Object.entries(record(doc.fnMap)).find(([, fn]) => field(fn, 'name') === 'version')
  assert.equal(record(doc.f)[present(entry)[0]], 1)
})

test('uncovered gate logic cannot borrow source coverage and small samples stay visible', (t) => {
  const { write, data, report } = fixture(t)
  write('src/new.ts', 'const source = 1\n'.repeat(20))
  write('scripts/gates/decision.ts', 'const price=4\nconst paid=price>3\n')
  data({
    'src/new.ts': counters(Array(20).fill(1), Array(16).fill(1)),
    'scripts/gates/decision.ts': counters([1, 0], [1, 0]),
  })
  const result = report()
  assert.equal(result.lines.percent, 100)
  assert.equal(result.engineering.lines.percent, 50)
  assert.equal(result.engineering.status, 'below-target')
  assert.equal(result.status, 'below-target')
  assert.match(result.review.join(' '), /decision.ts.*small sample/)
})
