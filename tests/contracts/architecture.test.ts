import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { checkArchitecture } from '../../scripts/architecture.js'

function checkFixture(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'qa-architecture-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  return checkArchitecture(join(root, 'src'))
}

test('checks layer boundaries for static imports, re-exports and dynamic imports', (context) => {
  const issues = checkFixture(context, {
    'src/core/read.ts': "import '../tools/../modules/business.js'",
    'src/core/session/write.ts': "export * from '../../context/observe.js'",
    'src/context/observe.ts': "export const load = () => import(('../modules/' + 'business.js'))",
    'src/modules/business.ts': "export { run } from '../cli.mjs'",
    'src/tools/probe.ts': "import { run } from '../cli/command.js'",
    'src/cli.mjs': "export { run } from '../dist/cli.js'",
    'src/cli/command.ts': 'export function run() {}',
  })

  assert.deepEqual(
    issues.map(({ code, file, line }) => ({ code, file, line })),
    [
      { code: 'boundary', file: 'context/observe.ts', line: 1 },
      { code: 'boundary', file: 'core/read.ts', line: 1 },
      { code: 'boundary', file: 'core/session/write.ts', line: 1 },
      { code: 'boundary', file: 'modules/business.ts', line: 1 },
      { code: 'boundary', file: 'tools/probe.ts', line: 1 },
    ],
  )
})

test('checks type-only dependencies and rejects augmentation of the core types', (context) => {
  const issues = checkFixture(context, {
    'src/contracts/rule.ts': "export type Context = import('../core/types.js').Context",
    'src/core/types.ts': 'export interface Context {}',
    'src/core/resolve.ts': "import { type State } from '../legacy/state.js'",
    'src/context/read.ts': "import type { State } from '../modules/state.js'",
    'src/legacy/state.ts': 'export type State = string',
    'src/modules/state.ts':
      "declare module '../core/types.js' { interface Context { state: string } }; export type State = string",
    'src/tools/config.ts': "export { type State } from '../modules/state.js'",
  })

  assert.deepEqual(
    issues.map(({ code, file }) => ({ code, file })),
    [
      { code: 'boundary', file: 'context/read.ts' },
      { code: 'boundary', file: 'contracts/rule.ts' },
      { code: 'boundary', file: 'core/resolve.ts' },
      { code: 'unclassified', file: 'legacy/state.ts' },
      { code: 'core-augmentation', file: 'modules/state.ts' },
      { code: 'boundary', file: 'tools/config.ts' },
    ],
  )
})

test('reports runtime cycles through re-exports and local dynamic imports in both source extensions', (context) => {
  const issues = checkFixture(context, {
    'src/core/a.ts': "export { run, type Result } from './b.js'",
    'src/core/b.ts': 'export const run = () => import(`./c.mjs`); export type Result = string',
    'src/core/c.mjs': "import './a.js'",
  })

  assert.deepEqual(issues, [
    {
      code: 'cycle',
      file: 'core/c.mjs',
      line: 1,
      message: 'Runtime dependency cycle: core/a.ts -> core/b.ts -> core/c.mjs -> core/a.ts',
    },
  ])
})

test('allows a type-only return edge, ordinary dependencies and callers outside the source root', (context) => {
  const issues = checkFixture(context, {
    'src/cli.mjs': "export { run } from '../dist/cli.js'",
    'src/contracts/types.ts': 'export type Risk = { id: string }',
    'src/core/a.ts':
      "import { run, type Result } from './b.js'; export type A = string; export { run }",
    'src/core/b.ts': [
      "import type { A } from './a.js'",
      "export type { A } from './a.js'",
      "export { type Risk } from '../contracts/types.js'",
      "type Lookup = import('./a.js').A",
      'export type Result = A | Lookup',
      'export function run() {}',
    ].join('\n'),
    'src/core/store.ts': "export { run } from './b.js'",
    'src/modules/action.ts': [
      "import type { run } from '../core/store.js'",
      "import { run as start } from '../core/a.js'",
      'const example = "import \'../cli.mjs\'"',
      "// import '../cli.mjs'",
    ].join('\n'),
    'tests/outside.ts': "import '../src/core/store.js'",
  })

  assert.deepEqual(issues, [])
})

test('reports runtime access to the compatibility store and unresolved local source paths', (context) => {
  const issues = checkFixture(context, {
    'src/core/store.ts': "export { save } from './save.js'",
    'src/core/save.ts': 'export function save() {}',
    'src/modules/action.ts': [
      "export { save } from '../core/store.js'",
      "export const load = () => import('../core/store.js')",
      "import '../core/missing.js'",
    ].join('\n'),
  })

  assert.deepEqual(
    issues.map(({ code, file, line }) => ({ code, file, line })),
    [
      { code: 'legacy-store', file: 'modules/action.ts', line: 1 },
      { code: 'legacy-store', file: 'modules/action.ts', line: 2 },
      { code: 'missing-source', file: 'modules/action.ts', line: 3 },
    ],
  )
})

test('counts inline type specifiers as runtime edges when verbatim module syntax keeps the imports', (context) => {
  for (const declaration of [
    "import { type A } from './a.js'",
    "export { type A } from './a.js'",
  ]) {
    const issues = checkFixture(context, {
      'src/core/a.ts': "import './b.js'; export type A = string",
      'src/core/b.ts': declaration,
    })

    assert.deepEqual(
      issues.map(({ code, file }) => ({ code, file })),
      [{ code: 'cycle', file: 'core/b.ts' }],
    )
  }
})

test('core cannot import an unclassified bridge to another layer', (context) => {
  const issues = checkFixture(context, {
    'src/core/session.ts': "import '../shared/bridge.js'",
    'src/shared/bridge.ts': "export * from '../modules/plan.js'",
    'src/modules/plan.ts': 'export const plan = 1',
  })
  assert.deepEqual(
    issues.map(({ code, file }) => [code, file]),
    [
      ['boundary', 'core/session.ts'],
      ['unclassified', 'shared/bridge.ts'],
      ['boundary', 'shared/bridge.ts'],
    ],
  )
})

test('undeclared layers and cross-package internal imports fail even through type-only edges', (context) => {
  const issues = checkFixture(context, {
    'src/products/billing.ts': 'export const name = "demo"',
    'src/modules/facts/internal/token.ts': 'export type Fact = string',
    'src/modules/facts.ts': "export type { Fact } from './facts/internal/token.js'",
    'src/modules/facts/example.ts': "import type { Fact } from './internal/token.js'",
    'src/modules/render.ts': "import type { Fact } from './facts/internal/token.js'",
    'src/cli.ts': "import './products/billing.js'",
    'src/tools/form.ts': "import '../context/index.js'",
    'src/context/index.ts': 'export const source = ""',
  })
  assert.deepEqual(
    issues.map((issue) => [issue.file, issue.code]),
    [
      ['cli.ts', 'boundary'],
      ['modules/render.ts', 'internal'],
      ['products/billing.ts', 'unclassified'],
      ['tools/form.ts', 'boundary'],
    ],
  )
})
