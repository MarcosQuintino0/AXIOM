import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import ts from 'typescript'

import type { CaptureReport } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import { headerReferences } from '../../src/modules/automation/audit/sources.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import { scaffold } from '../../src/modules/automation/project/scaffold.js'

const repository = fileURLToPath(new URL('../../', import.meta.url))
const SPEC = 'tests/reservas/cancelar.spec.ts'

/** The published guide is the source of the spec, so the documented example cannot rot. */
function guideSpec() {
  const guide = readFileSync(join(repository, 'docs/automacao-api-autoria.md'), 'utf8')
  const examples = [...guide.replaceAll('\r\n', '\n').matchAll(/```ts\n([\s\S]*?)```/gu)]
  assert.equal(examples.length, 1, 'the guide has one complete example')
  const spec = String(examples[0]?.[1])
  const source = ts.createSourceFile(SPEC, spec, ts.ScriptTarget.Latest)
  assert.ok(headerReferences(source).has('docs/contrato.md#cancelamento'))
  return spec
}

const client = `import type { APIRequestContext, APIResponse } from '@playwright/test'

async function resultado(resposta: APIResponse) {
  const corpo: unknown = await resposta.json()
  return { status: resposta.status(), corpo }
}

export async function criarReserva(request: APIRequestContext) {
  return resultado(await request.post('/reservas'))
}

export async function buscarReserva(request: APIRequestContext, id: string) {
  return resultado(await request.get('/reservas/' + id))
}

export async function cancelarReserva(request: APIRequestContext, id: string) {
  return resultado(await request.post('/reservas/' + id + '/cancelamento'))
}
`

const manifest = {
  schema: 1,
  title: 'Regras da API de reservas',
  document: 'docs/REGRAS.md',
  rules: [
    {
      code: 'RES-01',
      description: 'Cancelar muda a situação para CANCELADA',
      source: { title: 'Contrato de reservas', revision: '3' },
      cases: [{ id: 'reservas.cancelar', spec: SPEC }],
    },
    {
      code: 'RES-02',
      description: 'Uma reserva encerrada não pode ser cancelada',
      source: { title: 'Contrato de reservas', revision: '3' },
      cases: [],
      gap: 'Falta massa com reserva encerrada',
    },
  ],
}

function newSuite(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-authoring-suite-'))
  context.after(() => rmSync(root, { force: true, recursive: true }))
  const facade = 'node_modules/@playwright/test/'
  const files = {
    ...scaffold('api', 'reservas-api', 'reservas-sinteticas', true),
    '.qa-automation-project.json': JSON.stringify({
      schema: 1,
      name: 'reservas-api',
      profile: 'api',
      product: 'reservas-sinteticas',
    }),
    'src/clientes/reservas.ts': client,
    [SPEC]: guideSpec(),
    'docs/regras.json': JSON.stringify(manifest),
    [facade + 'package.json']: '{"type":"module","exports":"./index.mjs"}',
    [facade + 'index.mjs']:
      'export * from ' + JSON.stringify(import.meta.resolve('playwright/test')),
  }
  for (const [path, source] of Object.entries(files)) {
    const target = join(root, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, source)
  }
  return root
}

function typeErrors(root: string) {
  const config = ts.parseJsonConfigFileContent(
    JSON.parse(readFileSync(join(root, 'tsconfig.json'), 'utf8')),
    ts.sys,
    root,
  )
  const program = ts.createProgram({
    rootNames: [join(root, SPEC), join(root, 'playwright.config.ts')],
    options: {
      ...config.options,
      typeRoots: [join(repository, 'node_modules/@types')],
      paths: { '@playwright/test': [join(repository, 'node_modules/playwright/test.d.ts')] },
    },
  })
  return ts
    .getPreEmitDiagnostics(program)
    .map((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n'))
}

async function laboratory(context: TestContext, persists: boolean) {
  let situacao = 'CONFIRMADA'
  const server = createServer((request, response) => {
    const cancel = request.url === '/reservas/r-1/cancelamento'
    if (cancel && persists) situacao = 'CANCELADA'
    const status = request.url === '/reservas' ? 201 : 200
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(
      JSON.stringify({ reserva: { id: 'r-1', situacao: cancel ? 'CANCELADA' : situacao } }),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  context.after(() => new Promise<void>((resolve) => void server.close(() => resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return 'http://127.0.0.1:' + address.port
}

async function runSuite(context: TestContext, root: string, persists: boolean) {
  const cli = join(dirname(fileURLToPath(import.meta.resolve('playwright/package.json'))), 'cli.js')
  const report = 'capture-' + String(persists) + '.json'
  const env = {
    ...process.env,
    QA_BASE_URL: await laboratory(context, persists),
    QA_API_CAPTURE_REPORT: report,
    QA_ORGANIZATION: 'qa',
    QA_ENVIRONMENT: 'local',
    QA_TEST_REVISION: 'rev-1',
    QA_DELIVERY: 'build-1',
    QA_RUN: 'run-1',
  }
  const options = { cwd: root, timeout: 30_000, env }
  const outcome = await promisify(execFile)(process.execPath, [cli, 'test'], options).then(
    ({ stdout }) => ({ passed: true, output: stdout }),
    (error: { stdout?: string; stderr?: string }) => ({
      passed: false,
      output: String(error.stdout) + String(error.stderr),
    }),
  )
  const capture = JSON.parse(readFileSync(join(root, report), 'utf8')) as CaptureReport
  return { ...outcome, capture: JSON.stringify(capture) }
}

test('the documented example type-checks and passes the standards of a new API suite', async (context) => {
  const root = newSuite(context)
  assert.deepEqual(typeErrors(root), [])
  const standards = (await automationCommand(root, ['standards', 'check', '--project', '.'])) as {
    findings: { severity: string; code: string }[]
  }
  assert.deepEqual(
    standards.findings.filter((finding) => finding.severity === 'blocker'),
    [],
  )
  const args = ['rules', 'render', '--project', '.', '--manifest', 'docs/regras.json']
  const catalog = (await automationCommand(root, args)) as {
    status: string
    markdown: string
    uncovered: string[]
    findings: { code: string }[]
  }
  assert.equal(catalog.status, 'attention')
  assert.deepEqual(catalog.uncovered, ['RES-02'])
  assert.deepEqual(
    catalog.findings.map((finding) => finding.code),
    ['uncovered-rule'],
  )
  assert.match(catalog.markdown, /\]\(\.\.\/tests\/reservas\/cancelar\.spec\.ts\)/)
})

test('the documented example passes a real run and fails when the write is not persisted', async (context) => {
  const root = newSuite(context)
  const control = await runSuite(context, root, true)
  assert.ok(control.passed, control.output)
  assert.match(control.capture, /reservas\.cancelar\.situacao/)
  assert.match(control.capture, /reservas\.cancelar\.resposta/)
  const defective = await runSuite(context, root, false)
  assert.equal(defective.passed, false)
  assert.match(defective.capture, /reservas\.cancelar\.situacao/)
  assert.doesNotMatch(defective.capture, /reservas\.cancelar\.resposta/)
})
