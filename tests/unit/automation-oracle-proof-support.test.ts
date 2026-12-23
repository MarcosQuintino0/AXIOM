import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { proofFiles } from '../../src/modules/automation/api/authoring/index.js'
import ExecutedFilesReporter, {
  loadedFiles,
} from '../../src/modules/automation/api/authoring/suite/executed-files.js'
import {
  checkFieldState,
  fieldState,
} from '../../src/modules/automation/api/authoring/suite/field-state.js'

test('tells absent, null, value and unreadable fields apart without content', () => {
  const body = { a: null, b: { c: 1 }, list: [1], text: 'x', when: new Date(0) }
  assert.equal(fieldState(body, 'missing'), 'absent')
  assert.equal(fieldState(body, 'toString'), 'absent')
  assert.equal(fieldState(body, 'a'), 'null')
  assert.equal(fieldState(body, 'b.c'), 'value')
  assert.equal(fieldState(body, 'list.1'), 'absent')
  for (const path of ['a.c', 'no.c', 'text.length', 'list.name', 'when.year'])
    assert.equal(fieldState(body, path), 'unreadable', path)
  assert.equal(fieldState('{"not": "parsed"', 'a'), 'unreadable')
  assert.equal(fieldState(undefined, 'a'), 'unreadable')
  const throwing = {
    get a(): never {
      throw new Error('boom')
    },
  }
  assert.equal(fieldState(throwing, 'a'), 'unreadable')
  assert.throws(() => fieldState(body, '__proto__'), /Invalid field path/)
})

test('records the state under its own label', () => {
  const calls: unknown[] = []
  const capture = {
    bindEntity: () => undefined,
    equal: (input: unknown) => calls.push(input),
    phase: <T>(_phase: unknown, action: () => Promise<T>) => action(),
  }
  const check = { criterion: 'c', stage: 'api' as const, target: 't', path: 'cpf' }
  checkFieldState(capture, { ...check, body: {}, expected: 'absent' })
  assert.deepEqual(calls, [
    {
      criterion: 'c',
      subject: { stage: 'api', target: 't', field: 'cpf (estado)' },
      actual: 'absent',
      expected: 'absent',
    },
  ])
})

test('ships the proof helpers with suite imports', () => {
  const files = proofFiles()
  assert.deepEqual(Object.keys(files), [
    'src/suporte/field-state.ts',
    'src/suporte/executed-files.ts',
  ])
  assert.match(files['src/suporte/field-state.ts'] ?? '', /tools\/core\/api-capture-model\.ts'/)
  assert.match(files['src/suporte/executed-files.ts'] ?? '', /'@playwright\/test\/reporter'/)
})

function suite(context: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'qa-executed-files-')))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const save = (path: string, source: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), source)
    return join(root, path)
  }
  const spec = save(
    'tests/a.spec.ts',
    "import { x } from '../src/x.js'\nimport data from '../src/data.json'\nimport 'node:fs'\n",
  )
  save('src/x.ts', "export * from './deep'\n")
  save('src/deep/index.ts', 'export const x = 1\n')
  save('src/data.json', '{"from": "./nowhere"}')
  return { root, save, spec }
}

test('follows static imports and reports every gap as incomplete', (context) => {
  const { root, save, spec } = suite(context)
  const commented = save(
    'tests/note.spec.ts',
    "// import '../src/x'\nconst value = \"import '../src/x'\"",
  )
  assert.deepEqual(
    loadedFiles(root, [commented]).files.map((item) => item.path),
    ['tests/note.spec.ts'],
  )
  const spaced = save('tests/spaced.spec.ts', "import /* read */ '../src/x'")
  assert.ok(loadedFiles(root, [spaced]).files.some((item) => item.path === 'src/x.ts'))
  const result = loadedFiles(root, [spec])
  assert.equal(result.complete, true)
  assert.deepEqual(
    result.files.map((item) => item.path),
    ['src/data.json', 'src/deep/index.ts', 'src/x.ts', 'tests/a.spec.ts'],
  )
  for (const source of [
    "import './gone'\n",
    "import '@alias/unknown'\n",
    'const name = "x"\nawait import(name)\n',
    "import '../../outside'\n",
  ])
    assert.equal(loadedFiles(root, [save('tests/b.spec.ts', source)]).complete, false, source)
  assert.equal(loadedFiles(root, []).complete, false)
  assert.equal(loadedFiles(root, [join(root, 'gone.ts')]).complete, false)
})

test('writes one report per run and marks a changed file as incomplete', (context) => {
  const previous = { cwd: process.cwd(), env: { ...process.env } }
  // Registered first, so the working directory leaves the suite before it is removed.
  context.after(() => {
    process.chdir(previous.cwd)
    process.env = previous.env
  })
  const { root, save, spec } = suite(context)
  process.chdir(root)
  Object.assign(process.env, { QA_TEST_REVISION: 't1', QA_DELIVERY: 'd1', QA_RUN: 'r1' })
  const config = { configFile: undefined, globalSetup: null, globalTeardown: null }
  const tests = { allTests: () => [{ location: { file: spec } }] }
  const run = (output: string, change: (reporter: ExecutedFilesReporter) => void) => {
    process.env.QA_EXECUTED_FILES_REPORT = output
    const reporter = new ExecutedFilesReporter({ project: 'prices' })
    reporter.onBegin(config as never, tests as never)
    change(reporter)
    reporter.onEnd()
    return JSON.parse(readFileSync(join(root, output), 'utf8')) as { complete: boolean }
  }
  const identity = { project: 'prices', testRevision: 't1', delivery: 'd1', run: 'r1' }
  const first = run('first.json', () => undefined)
  assert.partialDeepStrictEqual(first, { schema: 1, ...identity, complete: true })
  assert.equal(run('failed.json', (reporter) => reporter.onError()).complete, false)
  assert.equal(run('changed.json', () => save('src/x.ts', 'export const x = 2\n')).complete, false)
  assert.throws(() => run('../outside.json', () => undefined), /relative to the suite/)
  delete process.env.QA_EXECUTED_FILES_REPORT
  const idle = new ExecutedFilesReporter({ project: 'prices' })
  idle.onBegin(config as never, tests as never)
  idle.onEnd()
  delete process.env.QA_RUN
  process.env.QA_EXECUTED_FILES_REPORT = 'x.json'
  const unnamed = () => new ExecutedFilesReporter({ project: 'prices' })
  assert.throws(unnamed, /invalid executed files run/)
})
