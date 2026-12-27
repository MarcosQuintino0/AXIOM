import assert from 'node:assert/strict'
import { ChildProcess } from 'node:child_process'
import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { globSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'

import { checks, imports, localTests, select, stages } from '../../scripts/ci/local.js'
import { contracts, contractTests, unrelated } from '../../scripts/ci/local-contracts.js'
import { type Result, testSteps, together } from '../../scripts/ci/local-run.js'
import { once, type Read, source } from '../../scripts/ci/local-select.js'
import { repository } from '../../scripts/ci/plan.js'

const tests = repository().tests
const tsx = import.meta.resolve('tsx')
// The nested runs fail on purpose; their output would read as failures of this file.
const quiet = () => {}

// The selection as it was: one walk for each test. The index must answer the same.
function walked(test: string, files: Set<string>, read: Read) {
  const seen = new Set<string>()
  const pending = [test]
  for (let file = pending.pop(); file; file = pending.pop()) {
    if (files.has(file)) return true
    if (seen.has(file)) continue
    seen.add(file)
    const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g
    for (const [, specifier = ''] of (read(file) ?? '').matchAll(pattern)) {
      const path = posix.join(posix.dirname(file), specifier)
      const options = [path.replace(/\.js$/, '.ts'), path, path + '.ts', path + '/index.ts']
      const next = options.find((option) => files.has(option) || read(option) !== undefined)
      if (next) pending.push(next)
    }
  }
  return false
}

function previous(files: string[], all: string[], read: Read) {
  const changed = new Set(files)
  const linked = all.filter((test) => walked(test, changed, read))
  if (linked.length <= 40) return { files: linked, partial: false }
  return { files: all.filter((test) => changed.has(test)), partial: true }
}

const tree: Record<string, string> = {
  'tests/a.test.ts': "import '../src/a.js'",
  'tests/b.test.ts': "const lazy = await import('../src/lazy.js')",
  'tests/c.test.ts': "export * from '../src/folder'",
  'tests/d.test.ts': "import data from '../src/data.json' with { type: 'json' }",
  'tests/e.test.ts': "import { gone } from '../src/gone.js'",
  'tests/f.test.ts': "import 'node:fs'",
  'src/a.ts': "import './cycle.js'\nimport './missing.js'",
  'src/cycle.ts': "import './a.js'",
  'src/lazy.ts': "import './cycle.js'",
  'src/folder/index.ts': "import type { T } from '../types.ts'",
  'src/types.ts': '',
  'src/data.json': '{}',
}
const synthetic = Object.keys(tree).filter((file) => file.startsWith('tests/'))
const fake: Read = (file) => tree[file]

test('the index selects what one walk per test selected', () => {
  const sets = [
    ['src/a.ts'],
    ['src/cycle.ts'],
    ['src/lazy.ts'],
    ['src/types.ts'],
    ['src/data.json'],
    ['src/gone.ts'],
    ['src/missing.ts'],
    ['src/folder/index.ts'],
    ['tests/f.test.ts'],
    ['docs/absent.md'],
    ['src/types.ts', 'src/data.json', 'tests/a.test.ts'],
    [],
  ]
  for (const files of sets) {
    assert.deepEqual(localTests(files, synthetic, fake), previous(files, synthetic, fake), files[0])
    for (const test of synthetic)
      assert.equal(imports(test, new Set(files), fake), walked(test, new Set(files), fake))
  }
  assert.deepEqual(localTests(['src/gone.ts'], synthetic, fake).files, ['tests/e.test.ts'])
  assert.deepEqual(localTests(['src/cycle.ts'], synthetic, fake).files, [
    'tests/a.test.ts',
    'tests/b.test.ts',
  ])
})

test('forty linked tests run and one more leaves only the changed ones', () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => `tests/${i}.test.ts`)
  const all: Read = (file) => (file.startsWith('tests/') ? "import '../src/a.js'" : '')
  const files = ['src/a.ts', 'tests/3.test.ts']
  assert.equal(localTests(files, many(40), all).files.length, 40)
  assert.equal(localTests(files, many(40), all).partial, false)
  assert.deepEqual(localTests(files, many(41), all), { files: ['tests/3.test.ts'], partial: true })
})

const decisionContract = 'tests/contracts/decision-records.test.ts'

test('a selected contract never takes a place among the forty linked tests', () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => `tests/unit/${i}.test.ts`)
  const read: Read = (file) => (file.startsWith('tests/') ? "import '../../src/a.js'" : '')
  const edited = 'tests/unit/3.test.ts'
  const files = ['src/a.ts', edited, decisionContract, 'README.md']
  assert.deepEqual(select(files, [...many(40), decisionContract], read), {
    contracts: [decisionContract],
    linked: many(40),
    partial: false,
  })
  assert.deepEqual(select(files, [...many(41), decisionContract], read), {
    contracts: [decisionContract],
    linked: [edited],
    partial: true,
  })
})

test('a test that imports a changed file through a selected contract stays linked', () => {
  const common = 'tests/unit/through.test.ts'
  const sources: Record<string, string> = {
    [common]: "import '../contracts/decision-records.test.js'",
    [decisionContract]: "import '../../src/middle.js'",
    'src/middle.ts': "import './a.js'",
    'src/a.ts': '',
  }
  const read: Read = (file) => sources[file]
  assert.deepEqual(select(['src/a.ts', 'README.md'], [common, decisionContract], read), {
    contracts: [decisionContract],
    linked: [common],
    partial: false,
  })
})

test('the index agrees with the walk on the files of this checkout', () => {
  const read = once(source)
  for (const files of [
    ['src/core/shared/assertions.ts'],
    ['src/modules/planning.ts'],
    ['scripts/records.ts', 'docs/axiom.md'],
    ['scripts/observatory/catalog.ts'],
    ['src/removed-from-the-tree.ts'],
    ['tests/support/fixtures.ts'],
  ])
    assert.deepEqual(localTests(files, tests, read), previous(files, tests, read), files[0])
})

test('each source is read once in a run, the absent ones too', () => {
  const asked = new Map<string, number>()
  select(['docs/axiom.md', 'src/modules/planning.ts'], tests, (file) => {
    asked.set(file, (asked.get(file) ?? 0) + 1)
    return source(file)
  })
  assert.ok(asked.size > tests.length)
  assert.deepEqual(
    [...asked].filter(([, times]) => times > 1),
    [],
  )
})

test('every contract file is declared as reading documents or not', () => {
  const listed = contracts.map(([test]) => test)
  const found = globSync('tests/contracts/*.test.ts').map((file) => file.replaceAll('\\', '/'))
  const declared = [...listed.filter((file) => file.startsWith('tests/contracts/')), ...unrelated]
  assert.deepEqual(declared.sort(), found.sort())
  for (const file of listed) assert.ok(tests.includes(file), file)
})

test('every declared input still matches a file of the checkout', () => {
  const files = globSync(['*', '{docs,skills,engineering-skills,evals,mudancas}/**/*']).map(
    (file) => file.replaceAll('\\', '/'),
  )
  for (const [test, inputs] of contracts)
    assert.ok(
      files.some((file) => inputs.test(file)),
      test,
    )
})

test('a document outside contracts and imports still finds the test that names it', () => {
  const chosen = contractTests(['docs/design-system.md'], tests)
  assert.ok(chosen.includes('tests/unit/axiom-design.test.ts'))
  assert.deepEqual(contractTests(['src/modules/planning.ts'], tests), [])
})

// The files of the commit 0dc6021b, which passed the local check and failed in the CI.
const commit = [
  'AGENTS.md',
  'README.md',
  'docs/arquitetura/decisoes/2026-12-26-validacao-local-seletiva.md',
  'docs/engenharia/feedback.md',
  'engineering-skills/qa-desenvolver/SKILL.md',
  'mudancas/2026-12-26-validacao-local-seletiva.md',
]
const failing = ['tests/contracts/records.test.ts', 'tests/contracts/decision-records.test.ts']

const validRecords = 'the records of this checkout are valid'
const validDecisions =
  'decision records have unique IDs, a lifecycle, a rationale and a discoverable link'
const name = '2026-12-26-validacao-local-seletiva'
const change = 'mudancas/' + name + '.md'
const decision = 'docs/arquitetura/decisoes/' + name + '.md'

function record(id: string) {
  const sections = ['Contexto', 'Decisão', 'Consequências']
  const body = sections.map((section) => '\n## ' + section + '\n\nTexto.\n').join('')
  return '# ' + id + ' · Registro\n\nEstado · Aceita · 2026-12-26\n' + body
}

// Only the records that the two contracts read, so nothing of the checkout is copied.
function recordsRoot(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-local-check-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  mkdirSync(join(root, 'docs/arquitetura/decisoes'), { recursive: true })
  mkdirSync(join(root, 'mudancas'))
  writeFileSync(join(root, 'docs/arquitetura/decisoes/README.md'), '[0001](0001-integracao.md)\n')
  writeFileSync(join(root, 'docs/arquitetura/decisoes/0001-integracao.md'), record('0001'))
  return root
}

// The two real test files of the checkout run against the records of the given folder.
async function repositoryContracts(cwd: string, changeText: string, decisionText: string) {
  writeFileSync(join(cwd, change), changeText)
  writeFileSync(join(cwd, decision), decisionText)
  const files = failing.map((file) => resolve(file))
  const [step] = testSteps('contratos', files, new Set(), tsx)
  assert.ok(step)
  const pattern = '--test-name-pattern=records of this checkout|decision records have'
  step.args.splice(3, 0, '--test-reporter=tap', pattern)
  const printed: string[] = []
  const done: Result[] = []
  const run = stages([[{ ...step, cwd }]], done, (text: string) => printed.push(text))
  const error = await run.then(
    () => '',
    (reason: Error) => reason.message,
  )
  const output = printed.join('\n')
  // A pattern that matches nothing ends green, so each test has to be seen by name.
  const status = (title: string) =>
    new RegExp('^(ok|not ok) \\d+ - ' + title + '$', 'm').exec(output)?.[1]
  return {
    error,
    ok: done[0]?.ok,
    records: status(validRecords),
    decisions: status(validDecisions),
    output,
  }
}

test('the two failures of 0dc6021b are selected and rejected before the push', async (t) => {
  const chosen = select(commit, tests)
  for (const file of failing) assert.ok(chosen.contracts.includes(file), file)
  // No import leads to them, which is why the check passed before.
  assert.deepEqual(localTests(commit, tests).files, [])
  const root = recordsRoot(t)
  const goodChange = 'Texto. Impacto PATCH.\n'
  const badChange = 'Texto. Impacto interno, sem mudança de versão.\n'
  const goodDecision = record(name)
  // As in the commit, the decision is complete and only the ID of its title is cut to the date.
  const badDecision = record('2026-12-26')
  const noImpact = change + ': informe Impacto MAJOR, MINOR ou PATCH'
  // The message of the ID check is the bare file name; a missing section appends to it.
  const wrongId = new RegExp("^\\s*error: '" + name + "\\.md'$", 'm')
  const cases = [
    [goodChange, goodDecision, 'ok', 'ok'],
    [badChange, goodDecision, 'not ok', 'ok'],
    [goodChange, badDecision, 'ok', 'not ok'],
    [badChange, badDecision, 'not ok', 'not ok'],
  ] as const
  for (const [changeText, decisionText, records, decisions] of cases) {
    const run = await repositoryContracts(root, changeText, decisionText)
    const passes = records === 'ok' && decisions === 'ok'
    assert.deepEqual([run.records, run.decisions], [records, decisions], run.output)
    assert.equal(run.error, passes ? '' : 'Falhou: contratos (2)', run.output)
    assert.equal(run.ok, passes)
    assert.equal(run.output.includes(noImpact), records !== 'ok', run.output)
    assert.equal(wrongId.test(run.output), decisions !== 'ok', run.output)
    assert.ok(!run.output.includes(name + '.md / '), run.output)
  }
})

test('a failed step fails the check by name, beside steps that pass, and stops later stages', async () => {
  const step = (name: string, code: string) => ({ name, args: ['-e', code], mb: 1 })
  const slow = step('slow', 'setTimeout(() => {}, 300)')
  const steps = [slow, step('broken', 'process.exit(3)'), step('other', 'process.exit(1)')]
  const results = await together(steps, 100, quiet)
  assert.deepEqual(results.map(({ name, ok }) => [name, ok]).sort(), [
    ['broken', false],
    ['other', false],
    ['slow', true],
  ])
  const done: Result[] = []
  await assert.rejects(stages([steps, [step('later', '')]], done, quiet), /Falhou: broken, other/)
  assert.ok(!done.some((result) => result.name === 'later'))
})

// The channel publishes each child as the parent creates it, so the order needs no clock.
function lifecycle(t: TestContext) {
  const events: string[] = []
  const observe = (message: unknown) => {
    assert.ok(message && typeof message === 'object' && 'process' in message)
    const child = message.process
    assert.ok(child instanceof ChildProcess)
    events.push('start')
    // Added at creation, so it runs before the listener that lets the next step start.
    child.once('close', () => events.push('end'))
  }
  subscribe('child_process', observe)
  t.after(() => unsubscribe('child_process', observe))
  return events
}

test('a step larger than the budget still runs, alone', async (t) => {
  const steps = ['a', 'b'].map((name) => ({ name, args: ['-e', ''], mb: 5000 }))
  const events = lifecycle(t)
  const run = async (budget: number) => {
    events.length = 0
    const results = await together(steps, budget, quiet)
    assert.deepEqual(
      results.map((result) => result.ok),
      [true, true],
    )
    return [...events]
  }
  assert.deepEqual(await run(10), ['start', 'end', 'start', 'end'])
  // Control: with room for both, the observer does see the overlap.
  assert.deepEqual(await run(10000), ['start', 'start', 'end', 'end'])
})

test('no verification of the previous list was dropped', () => {
  for (const name of [
    'docs:check',
    'typecheck',
    'lint',
    'format:check',
    'lint:docs',
    'validar:skills',
    'tools:check',
    'lint:policy',
    'lint:integrity',
  ])
    assert.ok(checks.includes(name), name)
})
