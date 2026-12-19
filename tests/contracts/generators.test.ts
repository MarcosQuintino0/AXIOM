import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

import { componentFiles } from '../../scripts/generators/component.js'
import { writeComponent } from '../../scripts/generators/workspace.js'
import { loadCatalog } from '../../scripts/observatory/catalog.js'

const entry = fileURLToPath(new URL('../../scripts/create-component.ts', import.meta.url))
const marker = ['QA', 'SCAFFOLD', 'INCOMPLETE'].join('_')

function workspace(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-generator-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'qa-intelligence', type: 'module' }),
  )
  return root
}

function run(root: string, ...args: string[]) {
  const result = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30000,
    // Execute the generated suite as an independent test runner.
    env: { ...process.env, NODE_TEST_CONTEXT: undefined, NO_COLOR: '1' },
  })
  assert.ifError(result.error)
  return result
}

function checkTypes(paths: string[]) {
  const program = ts.createProgram(paths, {
    strict: true,
    exactOptionalPropertyTypes: true,
    noUncheckedIndexedAccess: true,
    target: ts.ScriptTarget.ES2024,
    module: ts.ModuleKind.NodeNext,
    skipLibCheck: true,
    noEmit: true,
    types: ['node'],
    typeRoots: [fileURLToPath(new URL('../../node_modules/@types', import.meta.url))],
  })
  const errors = ts.getPreEmitDiagnostics(program)
  assert.deepEqual(
    errors.map((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n')),
    [],
  )
}

test('the four documented commands create typed drafts without wiring them into a product', async (context) => {
  const root = workspace(context)
  const generated: string[] = []
  const examples = [
    ['skill', 'qa-jornada', 'skills/qa-jornada/SKILL.md'],
    ['module', 'knowledge', 'src/modules/knowledge.ts'],
    ['tool', 'state-comparator', 'src/tools/state-comparator.ts'],
    ['integration', 'confluence', 'src/context/integrations/confluence.ts'],
  ] as const
  for (const [kind, name, path] of examples) {
    const files = await componentFiles([kind, name])
    writeComponent(root, files)
    assert.ok(readFileSync(join(root, path), 'utf8').includes(marker))
    for (const [relative, content] of Object.entries(files)) {
      const target = join(root, relative)
      assert.equal(readFileSync(target, 'utf8'), content)
      if (relative.endsWith('.ts')) generated.push(target)
    }
    assert.throws(() => writeComponent(root, files), /Existing or unsupported/)
  }
  assert.equal(existsSync(join(root, 'src', 'cli.ts')), false)
  checkTypes(generated)
})

test('the CLI creates a tool that rejects incomplete input and cannot report success before implementation', (context) => {
  const root = workspace(context)
  const command = run(root, entry, 'tool', 'state-comparator')
  assert.equal(command.status, 0, command.stderr)
  const result = run(
    root,
    '--input-type=module',
    '-e',
    `
    import assert from 'node:assert/strict'
    import {runStateComparator} from './src/tools/state-comparator.ts'
    assert.throws(()=>runStateComparator({task:'Check'}),TypeError)
    assert.throws(()=>runStateComparator({product:'billing',task:' '}),TypeError)
    assert.deepEqual(runStateComparator({product:'billing',task:'Check'}),{status:'blocked',reason:'${marker}'})
 `,
  )
  assert.equal(result.status, 0, result.stderr)
  const repeated = run(root, entry, 'tool', 'state-comparator')
  assert.equal(repeated.status, 1)
  assert.match(repeated.stderr, /Existing or unsupported/)
  const testResult = run(root, '--test', 'tests/unit/tool-state-comparator.test.ts')
  assert.equal(testResult.status, 1)
  assert.ok(testResult.stdout.includes(marker), testResult.stdout + testResult.stderr)
})

test('a skill includes a closed contract, a separate handoff, an explicit blocked case and a failing draft test', async (context) => {
  const root = workspace(context)
  const files = await componentFiles(['skill', 'qa-jornada'])
  // Copy the local development catalog so that the handoff targets exist.
  for (const folder of ['skills', 'engineering-skills', 'evals/skills']) {
    cpSync(fileURLToPath(new URL('../../' + folder + '/', import.meta.url)), join(root, folder), {
      recursive: true,
      filter: (source) => basename(source) !== 'qa-jornada',
      force: false,
      errorOnExist: true,
    })
  }
  writeComponent(root, files)
  const draft = loadCatalog(root).find((entry) => entry.name === 'qa-jornada')
  assert.ok(draft)
  assert.equal(draft.series.length, 0)
  assert.equal(draft.category, 'Em desenvolvimento')
  assert.deepEqual(
    draft.cases.map(({ kind, expectedSkill }) => [kind, expectedSkill]),
    [
      ['activation', 'qa-jornada'],
      ['handoff', 'qa-desenvolver'],
      ['behavior', 'qa-jornada'],
    ],
  )
  assert.deepEqual(draft.cases[2]?.input, { task: 'jornada', authorized: false })
  assert.deepEqual(draft.cases[2]?.output, {
    status: 'blocked',
    reason: 'A autorização do laboratório está ausente.',
  })
  const result = run(root, '--test', 'tests/contracts/skill-qa-jornada.test.ts')
  assert.equal(result.status, 1)
  assert.match(result.stdout, /Define the skill before activating it/)
})

test('invalid names, unknown kinds and extra arguments cannot choose a destination', async () => {
  for (const name of [
    '',
    '-bad',
    'Bad',
    'two--words',
    '../x',
    'a/b',
    'a\\b',
    'con',
    'lpt1',
    'nul',
    'a.ts',
    'a'.repeat(64),
    'a\n',
  ]) {
    await assert.rejects(componentFiles(['tool', name]))
  }
  for (const args of [
    ['skill', 'jornada'],
    ['skill', 'qa-1'],
    ['constructor', 'bad'],
    ['tool', 'valid', 'extra'],
    [],
  ]) {
    await assert.rejects(componentFiles(args))
  }
})

test('a conflict in the last output prevents every creation and preserves the previous file', async (context) => {
  const root = workspace(context)
  const files = await componentFiles(['module', 'knowledge'])
  const docs = join(root, 'docs', 'engenharia', 'componentes', 'module')
  mkdirSync(docs, { recursive: true })
  const prior = join(docs, 'knowledge.md')
  writeFileSync(prior, 'existing')
  assert.throws(() => writeComponent(root, files), /Existing or unsupported/)
  assert.equal(readFileSync(prior, 'utf8'), 'existing')
  assert.deepEqual(readdirSync(root).sort(), ['docs', 'package.json'])
})

test('partial skills, case clashes and linked parents remain untouched', async (context) => {
  const root = workspace(context)
  const destination = workspace(context)
  mkdirSync(join(root, 'evals', 'skills', 'qa-jornada'), { recursive: true })
  const skill = await componentFiles(['skill', 'qa-jornada'])
  assert.throws(() => writeComponent(root, skill), /Existing or unsupported/)
  assert.equal(existsSync(join(root, 'skills')), false)
  mkdirSync(join(root, 'Src'))
  const tool = await componentFiles(['tool', 'probe'])
  assert.throws(() => writeComponent(root, tool), /Path case conflict/)
  symlinkSync(destination, join(root, 'skills'), 'junction')
  assert.throws(() => writeComponent(root, skill), /Existing or unsupported/)
  assert.deepEqual(readdirSync(destination), ['package.json'])
})

test('an invalid workspace or a path outside the generator plan never changes the target', (context) => {
  const root = workspace(context)
  assert.throws(() => writeComponent(root, { '../sibling.ts': 'text' }), /Invalid output path/)
  writeFileSync(join(root, 'package.json'), '{"name":"example-product"}')
  const result = run(root, entry, 'module', 'knowledge')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /root of QA Intelligence/)
  assert.deepEqual(readdirSync(root), ['package.json'])
})

test('an unexpected conflict during writing rolls back files and empty directories created by the call', (context) => {
  const root = workspace(context)
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src', 'existing.ts'), 'original')
  assert.throws(
    () =>
      writeComponent(root, {
        'src/tools/first.ts': 'first',
        'src/tools/late': 'late',
        'src/tools/late/file.ts': 'blocked',
      }),
    /Expected a directory/,
  )
  assert.deepEqual(readdirSync(join(root, 'src')), ['existing.ts'])
  assert.equal(readFileSync(join(root, 'src', 'existing.ts'), 'utf8'), 'original')
})
