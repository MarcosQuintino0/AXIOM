import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { localTests, lockMatches } from '../../scripts/ci/local.js'
import { decide, related } from '../../scripts/ci/plan.js'
import { split } from '../../scripts/ci/split.js'
import { refresh } from '../../scripts/ci/times.js'
import { type Evidence, type FileRun, summary, verify } from '../../scripts/ci/verify.js'
import { plan as gates } from '../../scripts/gates/policy.js'

const tree: Record<string, string> = {
  'src/modules/price.ts': '',
  'src/modules/orphan.ts': '',
  'tests/unit/price.test.ts': "import { price } from '../../src/modules/price.js'",
  'tests/unit/docs.test.ts': "readFileSync('README.md')",
  'tests/contracts/cli.test.ts': "run('dist/cli.js')",
}
const tests = Object.keys(tree).filter((file) => file.startsWith('tests/'))
const textTests = ['tests/unit/docs.test.ts']
const repository = { tests, textTests, times: {}, read: (file: string) => tree[file] }
const pr = { event: 'pull_request', target: 'develop', draft: false }
const plan = (files: string[], change: object = {}) =>
  decide({ ...pr, files, ...change }, repository)

test('a text-only change runs only the tests that read documents', () => {
  assert.deepEqual(plan(['README.md', 'skills/a/SKILL.md']), {
    mode: 'texto',
    windows: false,
    tests: textTests,
    shards: [1],
  })
})

test('a selection gets more machines only when it has more measured work', () => {
  const textTests = ['tests/unit/docs.test.ts', 'tests/unit/price.test.ts']
  const parts = (ms: number) => {
    const times = { 'tests/unit/docs.test.ts': ms, 'tests/unit/price.test.ts': ms }
    return decide({ ...pr, files: ['a.md'] }, { ...repository, textTests, times }).shards
  }
  assert.deepEqual([parts(1000), parts(150_000)], [[1], [1, 2]])
})

test('ready code runs every test on Linux, and a text file does not soften it', () => {
  const ready = plan(['src/modules/price.ts', 'README.md'])
  assert.deepEqual(
    [ready.mode, ready.windows, ready.tests, ready.shards.length],
    ['codigo', false, 'all', 6],
  )
})

test('the suite gets more machines as it grows, up to a limit that spares the queue', () => {
  const parts = (ms: number) => {
    const times = Object.fromEntries(tests.map((file) => [file, ms / tests.length]))
    const change = { ...pr, files: ['package.json'] }
    return decide(change, { ...repository, times }).shards.length
  }
  assert.deepEqual([parts(1000), parts(2_900_000), parts(90_000_000)], [6, 7, 8])
  // type rationale: a hand-edited file may carry any value.
  for (const bad of ['abc', {}, NaN, -5, 0] as unknown[] as number[]) {
    assert.equal(parts(bad), 6)
    const times = { 'tests/unit/docs.test.ts': bad }
    const text = decide({ ...pr, files: ['a.md'] }, { ...repository, times })
    assert.deepEqual(text.shards, [1])
  }
})

test('shared, unknown, main or unclear changes run complete on both systems', () => {
  for (const file of [
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'eslint.quality.mjs',
    'quality/minimum.json',
    '.github/workflows/ci.yml',
    'scripts/ci/plan.ts',
    'src/core/policy.ts',
    'src/contracts/record.ts',
    'tests/support/fixtures.ts',
    'something-new.txt',
  ])
    assert.equal(plan(['README.md', file], { draft: true }).mode, 'completo', file)
  for (const change of [{ target: 'main' }, { event: 'push' }])
    assert.equal(plan(['README.md'], change).mode, 'completo')
  assert.equal(plan([]).mode, 'completo')
  assert.equal(
    decide({ ...pr, files: ['a.md'] }, { ...repository, textTests: [] }).mode,
    'completo',
  )
})

test('a draft runs the linked tests, or everything when the link is unknown', () => {
  const draft = plan(['src/modules/price.ts', 'README.md'], { draft: true })
  assert.equal(draft.mode, 'rascunho')
  assert.deepEqual(draft.tests, tests.toSorted())
  assert.deepEqual(related(['src/modules/price.ts'], tests, repository.read), [
    'tests/contracts/cli.test.ts',
    'tests/unit/price.test.ts',
  ])
  for (const file of ['src/modules/orphan.ts', 'src/modules/gone.ts', 'examples/a.html'])
    assert.equal(plan([file], { draft: true }).tests, 'all', file)
})

test('parts are deterministic, balanced by duration and keep every file', () => {
  const times = { a: 100, b: 60, c: 50, d: 10 }
  const parts = split(['d', 'c', 'new', 'a', 'b'], times, 2)
  assert.deepEqual(parts, split(['a', 'b', 'c', 'd', 'new'], times, 2))
  assert.deepEqual(parts, [
    ['a', 'c'],
    ['b', 'new', 'd'],
  ])
})

const row = (file: string, change: Partial<FileRun> = {}): FileRun => ({
  file,
  ms: 10,
  tests: 1,
  failed: 0,
  disabled: 0,
  text: false,
  ...change,
})
const part = (shard: number, ...files: FileRun[]) => ({
  platform: 'linux' as const,
  shard,
  of: 2,
  files,
})
const success = { result: 'success' }
const good: Evidence = {
  plan: { mode: 'codigo', windows: false, tests: 'all', shards: [1, 2] },
  platform: 'linux',
  needs: { plan: success, static: success, test: success, coverage: success },
  manifests: [part(1, row('one')), part(2, row('two', { text: true }))],
  tests: ['one', 'two'],
  textTests: ['two'],
}

test('approves only when every required job passed and every test file ran once', () => {
  assert.deepEqual(verify(good), [])
  const [first, second] = good.manifests
  assert.ok(first && second)
  for (const change of [
    { needs: { ...good.needs, static: { result: 'skipped' } } },
    { needs: { ...good.needs, test: { result: 'failure' } } },
    { needs: { ...good.needs, coverage: { result: 'cancelled' } } },
    { needs: {} },
    { manifests: [first] },
    { manifests: [first, second, second] },
    { manifests: [first, part(2, row('one'))] },
    { manifests: [first, part(2, row('two'), row('three'))] },
    { manifests: [first, part(2, row('two', { failed: 1 }))] },
    { manifests: [first, part(2, row('two', { disabled: 1 }))] },
    { manifests: [first, part(2, row('two', { tests: 0 }))] },
    { manifests: [first, { ...second, platform: 'windows' as const }] },
    { textTests: [] },
    { plan: { ...good.plan, shards: [] }, platform: 'windows' as const, manifests: [] },
  ]) {
    const errors = verify({ ...good, ...change })
    assert.notDeepEqual(errors, [], JSON.stringify(change))
    assert.match(summary({ ...good, ...change }, errors, 9), /Reprovado[\s\S]*passou de 8/)
  }
})

test('a text-only change on Windows is approved without running the suite', () => {
  const text = { mode: 'texto' as const, windows: false, tests: ['one'], shards: [1] }
  const evidence = { ...good, plan: text, platform: 'windows' as const, manifests: [] }
  assert.deepEqual(verify({ ...evidence, needs: { plan: success } }), [])
})

test('durations and document readers follow the latest manifests', () => {
  const previous = {
    times: { linux: { one: 1, gone: 5 } },
    text: ['one', 'gone'],
  }
  const next = refresh(good.manifests, ['one', 'two', 'three'], previous)
  assert.deepEqual(next, { times: { linux: { one: 10, two: 10 } }, text: ['two'] })
  assert.throws(() => refresh([], [], previous))
})

test('the local check compares the lockfile and stays small', () => {
  const pkg = { dependencies: { a: '1' } }
  assert.equal(lockMatches(pkg, { packages: { '': pkg } }), true)
  assert.equal(lockMatches(pkg, { packages: { '': {} } }), false)
  for (const lock of [null, {}, { packages: [] }]) assert.equal(lockMatches(pkg, lock), false)
  assert.equal(lockMatches(undefined, { packages: { '': pkg } }), false)
  const files = ['src/modules/price.ts', 'tests/unit/price.test.ts']
  assert.deepEqual(localTests(files, ['tests/unit/price.test.ts'], []), {
    files: ['tests/unit/price.test.ts'],
    partial: false,
  })
  assert.deepEqual(localTests(files, 'all', ['x']), {
    files: ['tests/unit/price.test.ts'],
    partial: true,
  })
})

test('a text-only change keeps every static check that can read a document', () => {
  // These read only TypeScript and JavaScript; the profiles run as their own step.
  const skipped = ['typecheck', 'lint', 'lint:unused', 'inspect:maintainability', 'lint:policy']
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8')
  const step = workflow.slice(workflow.indexOf('Document verifiers for a text-only change'))
  const run = step.slice(0, step.indexOf('npm run skills:dashboard'))
  const kept = [...run.matchAll(/npm run (\S+)$/gm)].map((match) => match[1])
  const expected = gates('static').map((rule) => rule.command)
  assert.deepEqual(
    expected.filter((command) => !kept.includes(command)).toSorted(),
    skipped.toSorted(),
  )
})
