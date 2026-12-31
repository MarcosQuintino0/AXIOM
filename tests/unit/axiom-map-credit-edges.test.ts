/* Credit of each declared test, and the result that belongs to it and to no other test. */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  type CoverageMap,
  emptyMap,
  type KnownTest,
} from '../../src/modules/axiom/coverage/model.js'
import { caseEvidence, statusOf } from '../../src/modules/axiom/coverage/numbers.js'
import type { SourceFile } from '../../src/modules/axiom/coverage/sources.js'
import { findTests, indexTests, resultSources } from '../../src/modules/axiom/coverage/tests.js'
import type { TestResult } from '../../src/modules/axiom/junit.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'

const repository = 'demo/loja-testes'
const fileOf = (path: string, content: string, owner = repository): SourceFile => ({
  ...{ key: `${owner}:${path}`, path, kind: 'test', content, digest: content, changed: 0 },
})
/** Titles that compare something, in one file. */
const comparing = (path: string, lines: string[]) =>
  findTests([fileOf(path, lines.join('\n'))])
    .filter((item) => item.compares)
    .map((item) => item.title)
const script = (...lines: string[]) => comparing('a.spec.ts', lines)
const python = (...lines: string[]) => comparing('tests/test_a.py', lines)

test('a comparison only counts for the test that holds it', () => {
  const found = script(
    'const helper = () => expect(1).toBe(1)',
    "test('empty', () => {})",
    "test('checks', async () => { await expect(page).toHaveTitle('x') })",
    'beforeEach(() => { expect(1).toBe(1) })',
    "test('opens', () => { open() })",
    'expect(1).toBe(1)',
  )
  assert.deepEqual(found, ['checks'])
})

test('tests on one line are told apart', () => {
  const line = "it('a', () => {}); it('b', () => { assert.equal(1, 1) }); it('c', () => {})"
  assert.deepEqual(script(line), ['b'])
  assert.deepEqual(script("it('a', () => {}); it('a', () => { assert(1) })"), [])
  assert.deepEqual(script("it('a', () => { assert(1) }); it('a', () => {})"), [])
})

test('a test inside another keeps its own comparison', () => {
  const inner = "test('inner', () => { assert.ok(1) })"
  assert.deepEqual(script(`test('outer', () => { ${inner} })`), ['inner'])
  assert.deepEqual(script(`test('outer', () => { ${inner}; assert.ok(2) })`), ['outer', 'inner'])
})

test('groups, modifiers and Deno keep the credit of their tests', () => {
  const found = script(
    "test.describe('group', () => {",
    "  test.only('focused', () => { expect.soft(1).toBe(1) })",
    "  test('options', { tag: '@a' }, () => { expect(1).not.toBe(2) })",
    "  Deno.test('deno', () => { assert(1) })",
    "  other.test('member', () => { assert(1) })",
    '})',
  )
  assert.deepEqual(found, ['focused', 'options', 'deno'])
})

test('text, comments and regular expressions do not move the end of a test', () => {
  const found = script(
    String.raw`test('pattern', () => { read(/[/(]\(/); assert.match(text, /'\(/) })`,
    "test('comment', () => { /* expect(1).toBe(1) ) */ })",
    "test('text', () => { say('expect(1).toBe(1) )') }) // expect(1).toBe(1)",
    "test('division', () => { assert.equal(total / 2, half / 1) })",
    "test('last', () => {})",
  )
  assert.deepEqual(found, ['pattern', 'division'])
})

test('a body without an end gives no credit', () => {
  assert.deepEqual(script("test('open', () => { expect(1).toBe(1)"), [])
})

test('the lines of the reader are kept with any line ending', () => {
  for (const end of ['\n', '\r\n', '\r']) {
    const content = ['/* a', 'b */', "test('x', () => {", ' assert(1)', '})'].join(end)
    const [found] = findTests([fileOf('a.spec.ts', content)])
    assert.deepEqual([found?.line, found?.compares], [3, true])
  }
})

test('a Python comparison belongs to the function above it', () => {
  const found = python(
    'def test_empty():',
    '    pass',
    'def test_checks(',
    '    page: dict[str, int],',
    ') -> None:',
    '    """',
    'text at the margin: assert 1',
    '    """',
    '',
    '# a comment at the margin',
    '    assert page',
    'def helper():',
    '    assert True',
    'class TestGroup:',
    '    async def test_method(self):',
    "        assert 'a' == name",
    '    def test_text(self):',
    "        note = 'x'  # assert 1",
    'assert True',
  )
  assert.deepEqual(found, ['test_checks', 'test_method'])
})

test('a Python test on one line has its own comparison', () => {
  const lines = ['def test_a(): assert 1', 'def test_b(): run(); assert 1', 'def test_c(): pass']
  assert.deepEqual(python(...lines), ['test_a', 'test_b'])
  assert.deepEqual(python('def test_open(', '    assert 1'), [])
})

test('the same path in two repositories is read separately', () => {
  const found = findTests([
    fileOf('a.spec.ts', "test('x', () => { assert(1) })"),
    fileOf('a.spec.ts', "test('x', () => {})", 'demo/loja'),
  ])
  const credit = Object.fromEntries(found.map((item) => [item.file, item.compares]))
  assert.deepEqual(credit, { 'demo/loja-testes:a.spec.ts': true, 'demo/loja:a.spec.ts': false })
})

const noRuns = { snapshot: { pipelines: [] }, profile: { sources: { projects: [] } } }
// type rationale: only the runs and their details are read from the workspace here.
const space = noRuns as unknown as Workspace

const known = (path: string, title = 'saves', owner = repository): KnownTest => ({
  ...{ file: `${owner}:${path}`, path, title, line: 1, digest: 'd' },
  ...{ skipped: false, compares: true },
})
/** A map with one case for each test, linked by a person. */
function mapOf(tests: KnownTest[]): CoverageMap {
  const map = emptyMap('1', [], '')
  map.tests = tests
  map.links = tests.map(({ file, title }, index) => ({
    ...{ case: `c-${index}`, file, title, status: 'reviewed' },
  }))
  map.cases = tests.map((_test, index) => ({
    ...{ id: `c-${index}`, area: 'a', state: 'defined', kind: '', title: '', why: '', steps: [] },
    ...{ expected: '', input: '', missing: '', next: '', observed: '', risk: 'low' },
    origin: 'derived',
  }))
  return map
}
/** One `testcase` of a report. */
const ran = (file: string, name: string, failed = false) =>
  `<testcase classname="${file}" name="${name}">${failed ? '<failure message="no"/>' : ''}</testcase>`
const report = (cases: string[], changed = 0): SourceFile => ({
  ...fileOf('junit.xml', `<testsuites>${cases.join('')}</testsuites>`),
  ...{ kind: 'junit', changed },
})
/** Status of each test with these reports. Undefined is an unknown result. */
function statuses(tests: KnownTest[], ...reports: SourceFile[]) {
  const index = indexTests(mapOf(tests), resultSources(space, reports))
  return tests.map((_test, at) => index.get(`c-${at}`)?.[0]?.result?.status)
}

test('a result stays in the repository that ran it', () => {
  const tests = [known('a.spec.ts'), known('a.spec.ts', 'saves', 'demo/loja')]
  const found = statuses(tests, report([ran('a.spec.ts', 'saves', true)]))
  assert.deepEqual(found, ['failed', undefined])
})

test('a run of the panel only answers for its own repository', () => {
  const run = { project: 'Demo/Loja-Testes', id: 1, status: 'failed', ref: 'main', sha: '' }
  const result: TestResult = {
    ...{ name: 'saves', file: 'a.spec.ts', status: 'failed', seconds: 1 },
    ...{ message: 'no', expected: '1', received: '2', detail: '' },
  }
  // type rationale: only the runs and their details are read from the workspace here.
  const panel = {
    snapshot: { pipelines: [{ ...run, updated: '2026-01-02T00:00:00Z' }] },
    profile: { sources: { projects: ['demo/other'] } },
    details: { get: () => ({ tests: [result] }) },
  } as unknown as Workspace
  const tests = [known('a.spec.ts'), known('a.spec.ts', 'saves', 'demo/loja')]
  const index = indexTests(mapOf(tests), resultSources(panel, []))
  const found = index.get('c-0')?.[0]?.result
  assert.deepEqual([found?.status, found?.received, found?.run?.id], ['failed', '2', 1])
  assert.equal(index.get('c-1')?.[0]?.result, undefined)
})

test('the file of the report chooses between equal titles', () => {
  const tests = [known('specs/a.spec.ts'), known('specs/b.spec.ts')]
  for (const file of [
    'specs/b.spec.ts',
    'b.spec.ts',
    './specs/b.spec.ts:3:1',
    String.raw`specs\b.spec.ts`,
    '/ci/loja/specs/b.spec.ts',
    'C:/ci/specs/b.spec.ts',
  ])
    assert.deepEqual(statuses(tests, report([ran(file, 'saves')])), [undefined, 'passed'], file)
  const named = report([ran('', '[chromium] › specs/a.spec.ts:3:1 › Orders › saves')])
  assert.deepEqual(statuses(tests, named), ['passed', undefined])
})

test('a file that is not the one of the test gives no result', () => {
  const tests = [known('a.spec.ts')]
  for (const file of ['b.spec.ts', 'old/a.spec.ts', 'aa.spec.ts', '/ci/b.spec.ts'])
    assert.deepEqual(statuses(tests, report([ran(file, 'saves')])), [undefined], file)
})

test('an absolute path belongs to the most complete known file', () => {
  const tests = [known('a.spec.ts'), known('specs/a.spec.ts')]
  const found = statuses(tests, report([ran('/ci/specs/a.spec.ts', 'saves')]))
  assert.deepEqual(found, [undefined, 'passed'])
})

test('a result that fits several tests is unknown for all of them', () => {
  const folders = [known('x/a.spec.ts'), known('y/a.spec.ts')]
  assert.deepEqual(statuses(folders, report([ran('a.spec.ts', 'saves')])), [undefined, undefined])
  assert.deepEqual(statuses(folders, report([ran('suite', 'saves')])), [undefined, undefined])
  const twice = [known('a.spec.ts'), known('a.spec.ts')]
  assert.deepEqual(statuses(twice, report([ran('a.spec.ts', 'saves')])), [undefined, undefined])
})

test('a report without files answers for a title that exists once', () => {
  assert.deepEqual(statuses([known('a.spec.ts')], report([ran('suite', 'saves')])), ['passed'])
})

test('two groups with one title are not the same test, and two browsers are', () => {
  const tests = [known('a.spec.ts')]
  const groups = [ran('a.spec.ts', 'A › saves'), ran('a.spec.ts', 'B › saves', true)]
  assert.deepEqual(statuses(tests, report(groups)), [undefined])
  assert.deepEqual(statuses(tests, report([...groups, ...groups])), [undefined])
  const browsers = [
    ran('a.spec.ts', '[chromium] › A › saves'),
    ran('a.spec.ts', '[firefox] › A › saves', true),
  ]
  assert.deepEqual(statuses(tests, report(browsers)), ['failed'])
  const retries = [ran('a.spec.ts', 'saves', true), ran('a.spec.ts', 'saves')]
  assert.deepEqual(statuses(tests, report(retries)), ['failed'])
})

test('a title with a separator wins over its own ending', () => {
  const tests = [known('a.spec.ts', 'total > 10'), known('a.spec.ts', '10')]
  const found = statuses(tests, report([ran('a.spec.ts', 'Orders &gt; total &gt; 10')]))
  assert.deepEqual(found, ['passed', undefined])
})

test('Python modules and classes choose the file', () => {
  const tests = [known('tests/test_a.py', 'test_x'), known('tests/test_b.py', 'test_x')]
  const read = (file: string, name = 'test_x') => statuses(tests, report([ran(file, name)]))
  for (const module of ['tests.test_b', 'tests.test_b.TestGroup', 'test_b'])
    assert.deepEqual(read(module), [undefined, 'passed'], module)
  for (const module of ['tests.test_c', 'tests.test_b.other'])
    assert.deepEqual(read(module), [undefined, undefined], module)
  assert.deepEqual(read('', 'tests/test_a.py::test_x'), ['passed', undefined])
})

test('an unclear new report never shows an older result', () => {
  const tests = [known('x/a.spec.ts'), known('y/a.spec.ts')]
  const old = report([ran('x/a.spec.ts', 'saves')], 1000)
  const unclear = report([ran('a.spec.ts', 'saves', true)], 2000)
  const absent = report([ran('x/b.spec.ts', 'saves')], 2000)
  assert.deepEqual(statuses(tests, old, unclear), [undefined, undefined])
  assert.deepEqual(statuses(tests, old, absent), ['passed', undefined])
})

test('retries flag a failure in either order without selecting individual evidence', () => {
  const records = [ran('a.spec.ts', 'saves'), ran('a.spec.ts', 'saves', true)]
  for (const rows of [records, records.toReversed()]) {
    const map = mapOf([known('a.spec.ts')])
    const item = indexTests(map, resultSources(space, [report(rows)])).get('c-0')?.[0]
    assert.equal(item?.result?.status, 'failed')
    assert.equal(item?.result?.observation, undefined)
    assert.equal(item?.result?.message, '')
    assert.deepEqual(item?.result?.group, { name: 'saves', file: 'a.spec.ts' })
  }
})

test('a case opens only the observation supporting the displayed result', () => {
  const map = mapOf([known('a.spec.ts'), known('b.spec.ts')])
  for (const link of map.links) link.case = 'c-0'
  const item = map.cases[0]
  assert.ok(item)
  const rows = [ran('a.spec.ts', 'saves'), ran('b.spec.ts', 'saves', true)]
  for (const tests of [map.tests, map.tests.toReversed()]) {
    const index = indexTests({ ...map, tests }, resultSources(space, [report(rows)]))
    const state = statusOf(map, index, item)
    assert.equal(state, 'failed')
    assert.equal(caseEvidence(index, item.id, state)?.observation?.file, 'b.spec.ts')
  }
  const same = indexTests(
    map,
    resultSources(space, [report([ran('a.spec.ts', 'saves'), ran('b.spec.ts', 'saves')])]),
  )
  assert.equal(caseEvidence(same, item.id, 'passed'), undefined)
})
