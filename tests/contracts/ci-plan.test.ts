import assert from 'node:assert/strict'
import test from 'node:test'

import { imports, localTests, lockMatches } from '../../scripts/ci/local.js'
import { join, origins } from '../../scripts/ci/mapa.js'
import { decide, type Delta, pack, type Plan, type TestMap, unpack } from '../../scripts/ci/plan.js'
import { split } from '../../scripts/ci/split.js'
import { refresh } from '../../scripts/ci/times.js'
import { type Evidence, type FileRun, summary, verify } from '../../scripts/ci/verify.js'

const [price, list, git] = ['price', 'list', 'git'].map((name) => `tests/unit/${name}.test.ts`)
assert.ok(price && list && git)
const tests = [price, list, git]
const repository = { tests, times: {} }
const map: TestMap = {
  sha: 'a'.repeat(40),
  tests: {
    [price]: { L: [price, 'src/price.ts', 'src/missing.ts', 'docs/rule.md'], D: [], R: [] },
    [list]: { L: [list], D: ['evals/cases'], R: ['skills'] },
    [git]: { L: [git], D: [], R: [], X: 'git' },
  },
}
const pr = { event: 'pull_request', target: 'develop' }
const delta = (files: string[], entries: string[] = []): Delta => ({ files, entries })
const chosen = (change: Delta, from = map) => {
  const plan = decide(pr, repository, [{ map: from, delta: change }])
  return plan.tests === 'all' ? 'all' : plan.tests
}

test('runs what used a changed file, listed a changed folder or cannot be seen', () => {
  assert.deepEqual(chosen(delta(['src/price.ts'])), [price, git])
  assert.deepEqual(chosen(delta(['docs/rule.md'])), [price, git])
  assert.deepEqual(chosen(delta(['SRC/Price.ts'])), [price, git])
  // A file that a test looked for and did not find.
  assert.deepEqual(chosen(delta(['src/missing.ts'], ['src/missing.ts'])), [price, git])
  // Creating or removing matters to who lists the folder; editing does not.
  assert.deepEqual(chosen(delta(['evals/cases/a.json'], ['evals/cases/a.json'])), [list, git])
  assert.deepEqual(chosen(delta(['evals/cases/a.json'])), [git])
  assert.deepEqual(chosen(delta([], ['evals/cases/old/a.json'])), [git])
  assert.deepEqual(chosen(delta([], ['skills/a/b/c.md'])), [list, git])
  // A record only reaches who reads it.
  assert.deepEqual(chosen(delta(['mudancas/x.md'], ['mudancas/x.md'])), [git])
})

test('a test that is new or unknown to any of the maps runs', () => {
  const partial = { ...map, tests: { ...map.tests } }
  delete partial.tests[list]
  assert.deepEqual(chosen(delta(['src/other.ts']), partial), [list, git])
  const both = decide(pr, repository, [
    { map, delta: delta(['src/other.ts']) },
    { map: partial, delta: delta(['src/price.ts']) },
  ])
  assert.deepEqual(both.tests, tests)
})

test('what installs, builds or runs the tests, the main branch and every doubt run all', () => {
  for (const file of [
    'package.json',
    'package-lock.json',
    'tsconfig.build.json',
    '.github/workflows/ci.yml',
    'scripts/ci/plan.ts',
    'scripts/engineering/cases.ts',
    'scripts/copy-assets.ts',
    'scripts/clean-build.ts',
    'quality/serial-files.json',
    '.gitattributes',
  ])
    assert.equal(chosen(delta([file, 'src/price.ts'])), 'all', file)
  assert.notEqual(chosen(delta(['scripts/engineering/map.ts'])), 'all')
  const change = [{ map, delta: delta(['src/price.ts']) }]
  for (const other of [{ target: 'main' }, { event: 'push' }])
    assert.equal(decide({ ...pr, ...other }, repository, change).mode, 'completo')
  assert.equal(decide(pr, repository, []).mode, 'completo')
  // A choice that would run nothing is doubt too.
  const quiet = { ...map, tests: { ...map.tests, [git]: { L: [], D: [], R: [] } } }
  assert.equal(chosen(delta(['src/other.ts']), quiet), 'all')
})

test('a complete plan gets more machines as the suite grows, up to a limit', () => {
  const parts = (ms: number) => {
    const times = Object.fromEntries(tests.map((file) => [file, ms / tests.length]))
    return decide({ ...pr, event: 'push' }, { tests, times }, []).shards.length
  }
  assert.deepEqual([parts(1000), parts(2_900_000), parts(90_000_000)], [6, 7, 8])
  // type rationale: a hand-edited file may carry any value.
  for (const bad of ['abc', {}, NaN, -5, 0] as unknown[] as number[]) {
    assert.equal(parts(bad), 6)
    const chosen = decide(pr, { tests, times: { [price]: bad, [git]: bad } }, [
      { map, delta: delta(['src/price.ts']) },
    ])
    assert.deepEqual(chosen.shards, [1])
  }
})

test('the chosen list survives the trip between jobs', () => {
  const plan: Plan = { mode: 'mudanca', windows: false, tests, shards: [1] }
  assert.deepEqual(unpack(pack(plan)), plan)
  assert.deepEqual(unpack(JSON.stringify(plan)), plan)
  assert.equal(unpack(pack({ ...plan, tests: 'all' })).tests, 'all')
})

test('the map joins the parts and trades built files for their origin', () => {
  assert.deepEqual(origins('dist/modules/a.js'), ['src/modules/a.js', 'src/modules/a.ts'])
  assert.deepEqual(origins('dist/modules/guide.css'), ['src/modules/guide.css'])
  assert.deepEqual(origins('distribution.md'), ['distribution.md'])
  const joined = join(
    [`${price}\tM\tdist/a.js\n${price}\tD\tdist\n`, `${price}\tX\tgit\n`],
    'b'.repeat(40),
  )
  assert.deepEqual(joined.tests[price], {
    L: ['src/a.js', 'src/a.ts'],
    D: ['src'],
    R: [],
    X: 'git',
  })
  for (const record of ['', 'broken line', `${price}\tZ\ta`, `${price}\tL\ta\tb`])
    assert.throws(() => join([record], 'b'.repeat(40)), record)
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
  plan: { mode: 'mudanca', windows: false, tests: ['one', 'two'], shards: [1, 2] },
  platform: 'linux',
  needs: { plan: success, static: success, test: success, coverage: success },
  manifests: [part(1, row('one')), part(2, row('two'))],
  tests: ['one', 'two', 'left out'],
}

test('approves only when every required job passed and every planned file ran once', () => {
  assert.deepEqual(verify(good), [])
  const [first, second] = good.manifests
  assert.ok(first && second)
  for (const change of [
    { needs: { ...good.needs, static: { result: 'skipped' } } },
    { needs: { ...good.needs, test: { result: 'failure' } } },
    { needs: { ...good.needs, coverage: { result: 'skipped' } } },
    { needs: {} },
    { plan: { ...good.plan, shards: [] }, manifests: [] },
    { plan: { ...good.plan, tests: 'all' as const } },
    { manifests: [first] },
    { manifests: [first, second, second] },
    { manifests: [first, part(2, row('one'))] },
    { manifests: [first, part(2, row('two'), row('left out'))] },
    { manifests: [first, part(2, row('two', { failed: 1 }))] },
    { manifests: [first, part(2, row('two', { disabled: 1 }))] },
    { manifests: [first, part(2, row('two', { tests: 0 }))] },
    { manifests: [first, { ...second, platform: 'windows' as const }] },
    { plan: { ...good.plan, shards: [] }, platform: 'windows' as const, manifests: [] },
  ]) {
    const errors = verify({ ...good, ...change })
    assert.notDeepEqual(errors, [], JSON.stringify(change))
    assert.match(summary({ ...good, ...change }, errors, 9), /Reprovado[\s\S]*passou de 8/)
  }
})

test('on Windows the static checks may be skipped only by a chosen run', () => {
  const windows = good.manifests.map((part) => ({ ...part, platform: 'windows' as const }))
  const evidence = { ...good, platform: 'windows' as const, manifests: windows }
  const skipped = { plan: success, static: { result: 'skipped' }, test: success }
  assert.deepEqual(verify({ ...evidence, needs: skipped }), [])
  const full = { ...good.plan, mode: 'completo' as const }
  assert.notDeepEqual(verify({ ...evidence, needs: skipped, plan: full }), [])
  assert.notDeepEqual(verify({ ...evidence, needs: { ...skipped, test: skipped.static } }), [])
})

test('durations follow the latest manifests', () => {
  const next = refresh(good.manifests, ['one', 'two', 'three'], { linux: { one: 1, gone: 5 } })
  assert.deepEqual(next, { linux: { one: 10, two: 10 } })
  assert.throws(() => refresh([], [], {}))
})

test('the local check compares the lockfile and stays small', () => {
  const pkg = { dependencies: { a: '1' } }
  assert.equal(lockMatches(pkg, { packages: { '': pkg } }), true)
  assert.equal(lockMatches(pkg, { packages: { '': {} } }), false)
  for (const lock of [null, {}, { packages: [] }]) assert.equal(lockMatches(pkg, lock), false)
  assert.equal(lockMatches(undefined, { packages: { '': pkg } }), false)
  const tree: Record<string, string> = {
    'tests/a.test.ts': "import '../src/a.js'",
    'src/a.ts': "import './b.js'",
    'src/b.ts': "import './a.js'",
  }
  const read = (file: string) => tree[file]
  assert.equal(imports('tests/a.test.ts', new Set(['src/b.ts']), read), true)
  assert.equal(imports('tests/a.test.ts', new Set(['src/gone.ts']), read), false)
  const linked = localTests(['src/b.ts'], ['tests/a.test.ts'], read)
  assert.deepEqual(linked, { files: ['tests/a.test.ts'], partial: false })
  const many = Array.from({ length: 41 }, (_, index) => `tests/${index}.test.ts`)
  const all = (file: string) => (file.startsWith('tests/') ? "import '../src/a.js'" : '')
  assert.deepEqual(localTests(['src/a.ts', 'tests/3.test.ts'], many, all), {
    files: ['tests/3.test.ts'],
    partial: true,
  })
})
