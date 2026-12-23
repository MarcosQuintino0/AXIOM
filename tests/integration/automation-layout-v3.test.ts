import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

import { V3_API } from '../../src/modules/automation/project/helper-path.js'
import { projectCommand } from '../../src/modules/automation/project/index.js'
import type { ApiScript } from '../../src/modules/automation/project/input.js'
import type { ApprovedCase } from '../../src/modules/automation/project/render.js'
import { renderPortugueseApi } from '../../src/modules/automation/project/render-portuguese.js'

const repository = fileURLToPath(new URL('../../', import.meta.url))

const facts = {
  id: 'FRETE-01',
  product: 'loja',
  criterion: 'C-01',
  revision: '7',
  layer: 'backend',
  subject: 'shipping.cost',
  authorization: 'lab',
  feasibility: 'repeatable',
  value: 'recurring',
  sources: [
    {
      kind: 'requirement',
      ref: 'docs/frete.md#limite',
      revision: '7',
      status: 'approved',
      reviewer: 'qa',
      expected: 0,
    },
  ],
}

const script = {
  domain: 'frete',
  behavior: 'gratuidade-no-limite',
  suite: 'Cotação de frete',
  title: 'Cobra zero quando o total é R$ 200',
  scope: 'Carrinho com total de R$ 200',
  limit: 'Uma cotação no limite',
  request: { method: 'GET' as const, path: '/cotacao', status: 200 },
}

const readbackRule: ApprovedCase = {
  id: 'AVISOS-01',
  product: 'loja',
  criterion: 'ativar-avisos',
  revision: '2',
  layer: 'backend',
  subject: 'avisos',
  decision: 'automate',
  reason: 'reviewed-repeatable-effect',
  expected: true,
  source: 'docs/avisos.md',
  readback: { resource: '/preferencias/pessoa-7', initial: false },
}

const readbackScript: ApiScript = {
  ...script,
  layer: 'backend',
  domain: 'preferencias',
  behavior: 'ativar-avisos',
  setup: [{ method: 'PATCH', path: '/preferencias/pessoa-7', status: 204, data: { avisos: true } }],
  request: { method: 'GET', path: '/preferencias/pessoa-7', status: 200 },
}

function save(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

/** A V3 suite with a generated response case and a rendered readback case, without network. */
function suite(context: TestContext, flags: string[]) {
  const directory = mkdtempSync(join(tmpdir(), 'qa-layout-v3-suite-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const root = join(directory, 'qa')
  const workspace = join(directory, 'suites')
  mkdirSync(root)
  const run = (...args: string[]) => projectCommand(root, args)
  run('init', workspace)
  run('create', workspace, 'api', 'loja-api', 'loja', ...flags, '--layout', 'v3')
  save(join(root, 'facts.json'), JSON.stringify(facts))
  save(join(root, 'script.json'), JSON.stringify(script))
  const inputs = [workspace, 'loja-api', 'facts.json', 'script.json']
  assert.partialDeepStrictEqual(run('preview', ...inputs), { decision: 'preview' })
  assert.partialDeepStrictEqual(run('generate', ...inputs), { decision: 'automate' })
  const project = join(workspace, 'loja-api')
  const readback = renderPortugueseApi(readbackRule, readbackScript, V3_API)
  save(join(project, 'tests/preferencias/ativar-avisos.spec.ts'), readback.spec)
  save(join(project, 'src/clientes/preferencias/ativar-avisos.ts'), readback.helper)
  const facade = join(project, 'node_modules/@playwright/test')
  save(join(facade, 'package.json'), '{"type":"module","exports":"./index.mjs"}')
  const runner = JSON.stringify(import.meta.resolve('playwright/test'))
  save(join(facade, 'index.mjs'), 'export * from ' + runner)
  // The optional proof reporter imports the compiler at runtime as well as for its types.
  if (flags.includes('--with-data')) {
    const manifest: unknown = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8'))
    assert.partialDeepStrictEqual(manifest, { devDependencies: { typescript: '^5.9.3' } })
    symlinkSync(
      join(repository, 'node_modules/typescript'),
      join(project, 'node_modules/typescript'),
      'junction',
    )
  }
  return project
}

function typeErrors(project: string) {
  const config = ts.parseJsonConfigFileContent(
    JSON.parse(readFileSync(join(project, 'tsconfig.json'), 'utf8')),
    ts.sys,
    project,
  )
  const installed = join(repository, 'node_modules/playwright')
  const program = ts.createProgram({
    rootNames: config.fileNames,
    options: {
      ...config.options,
      typeRoots: [join(repository, 'node_modules/@types')],
      paths: {
        '@playwright/test': [join(installed, 'test.d.ts')],
        '@playwright/test/reporter': [join(installed, 'types/testReporter.d.ts')],
      },
    },
  })
  return ts
    .getPreEmitDiagnostics(program)
    .map((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n'))
}

function listedTests(project: string) {
  const manifest = fileURLToPath(import.meta.resolve('playwright/package.json'))
  return execFileSync(process.execPath, [join(dirname(manifest), 'cli.js'), 'test', '--list'], {
    cwd: project,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, QA_BASE_URL: 'http://127.0.0.1:9' },
  })
}

for (const flags of [[], ['--with-data']])
  test(`a V3 suite compiles strictly and is discovered ${flags.join()}`, (context) => {
    const project = suite(context, flags)
    assert.deepEqual(typeErrors(project), [])
    const listed = listedTests(project)
    assert.match(listed, /\[FRETE-01\]/)
    assert.match(listed, /\[AVISOS-01\]/)
  })
