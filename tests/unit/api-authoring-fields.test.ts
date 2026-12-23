import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { authoringFiles, suiteSource } from '../../src/modules/automation/api/authoring/index.js'
import {
  type Captura,
  type Conferencia,
  conferirCampos,
  lerCampo,
  lerEConferir,
} from '../../src/modules/automation/api/authoring/suite/conferencia.js'
import {
  apiCaptureFiles,
  convertApiCapture,
} from '../../src/modules/automation/api/capture/index.js'
import type {
  Assertion,
  CaptureReport,
} from '../../src/modules/automation/api/capture/runner/api-capture-model.js'

function fake() {
  const calls: Assertion[] = []
  const phases: string[] = []
  let running = false
  const captura: Captura = {
    bindEntity: () => undefined,
    equal: (comparison) => {
      assert.equal(running, false, 'comparisons happen outside phases')
      calls.push(comparison)
      if (comparison.actual !== comparison.expected) throw new Error('mismatch')
    },
    phase: async (phase, action) => {
      phases.push(phase)
      running = true
      try {
        return await action()
      } finally {
        running = false
      }
    },
  }
  return { captura, calls, phases }
}

const body = {
  id: 'r-1',
  reserva: { situacao: 'CANCELADA', motivo: null },
  itens: [{ preco: 10 }],
}

const base: Conferencia = {
  criterio: 'reserva.cancelar',
  etapa: 'persistence',
  alvo: 'reserva.apos',
  corpo: body,
  campos: { 'reserva.situacao': 'CANCELADA' },
}

test('records one scalar reading per field, in declared order, with the entity', () => {
  const { captura, calls } = fake()
  const checked = conferirCampos(captura, {
    ...base,
    campos: { 'reserva.situacao': 'CANCELADA', 'itens.length': 1, 'itens.0.preco': 10 },
    ausentes: ['reserva.cpf', 'itens.1'],
    entidade: { apelido: 'reserva', campo: 'id' },
  })
  const fields = ['reserva.situacao', 'itens.length', 'itens.0.preco', 'reserva.cpf', 'itens.1']
  assert.deepEqual(checked, fields)
  assert.deepEqual(
    calls.map(({ subject }) => subject.field),
    [...fields.slice(0, 3), 'reserva.cpf (presente)', 'itens.1 (presente)'],
  )
  for (const call of calls) {
    assert.equal(call.criterion, 'reserva.cancelar')
    assert.deepEqual(call.entity, { alias: 'reserva', field: 'id', actual: 'r-1' })
  }
  assert.deepEqual(
    calls.slice(3).map(({ actual, expected }) => [actual, expected]),
    [
      [false, false],
      [false, false],
    ],
  )
})

test('reads only own properties and refuses unsafe paths', () => {
  assert.equal(lerCampo(body, 'itens.0.preco'), 10)
  assert.equal(lerCampo(body, 'reserva.motivo'), null)
  assert.equal(lerCampo(body, 'reserva.toString'), undefined)
  assert.equal(lerCampo(body, 'id.length'), undefined)
  assert.equal(lerCampo(null, 'id'), undefined)
  for (const path of ['', 'a..b', '.a', 'a.', '__proto__', 'a.constructor', 'a.prototype', 'a\tb'])
    assert.throws(() => lerCampo(body, path), /Caminho de campo inválido/, path)
})

test('leaves a missing field undefined and stops at the first divergence', () => {
  const { captura, calls } = fake()
  assert.throws(
    () => conferirCampos(captura, { ...base, campos: { 'reserva.data': null, id: 'r-1' } }),
    /^Error: mismatch$/,
  )
  assert.equal(calls.length, 1)
  assert.equal(calls[0]?.actual, undefined)
})

test('refuses authoring mistakes before the first comparison without echoing values', () => {
  const invalid: Array<[string, Record<string, unknown>]> = [
    ['nothing to check', { campos: {} }],
    ['empty lists', { campos: {}, ausentes: [] }],
    ['undefined', { campos: { id: 'r-1', x: undefined } }],
    ['object', { campos: { id: 'r-1', x: {} } }],
    ['list', { campos: { id: 'r-1', x: [] } }],
    ['function', { campos: { id: 'r-1', x: () => 1 } }],
    ['NaN', { campos: { id: 'r-1', x: Number.NaN } }],
    ['negative zero', { campos: { id: 'r-1', x: -0 } }],
    ['map', { campos: new Map([['id', 'r-1']]) }],
    ['array', { campos: ['r-1'] }],
    ['null', { campos: null }],
    ['unsafe path', { campos: { id: 'r-1', 'a.__proto__': 1 } }],
    ['unsafe absent path', { ausentes: ['constructor'] }],
    ['repeated absent', { ausentes: ['a', 'a'] }],
    ['repeated across', { ausentes: ['reserva.situacao'] }],
    ['entity compared', { campos: { id: 'r-1' }, entidade: { apelido: 'reserva', campo: 'id' } }],
    ['entity absent', { ausentes: ['id'], entidade: { apelido: 'reserva', campo: 'id' } }],
    ['unsafe entity', { entidade: { apelido: 'reserva', campo: 'prototype' } }],
    ['pending body', { corpo: Promise.resolve(body) }],
  ]
  for (const [name, change] of invalid) {
    const { captura, calls } = fake()
    assert.throws(
      () => conferirCampos(captura, { ...base, ...change } as Conferencia),
      (error: Error) =>
        /Erro de autoria|Caminho de campo inválido/.test(error.message) &&
        !error.message.includes('r-1') &&
        !error.message.includes('CANCELADA'),
      name,
    )
    assert.equal(calls.length, 0, name)
  }
  assert.throws(
    () => conferirCampos(fake().captura, { ...base, campos: { x: Number.NaN } }),
    /critério "reserva.cancelar", alvo "reserva.apos", caminho "x"/,
  )
})

test('accepts absent fields alone when the containing object exists', () => {
  const { captura, calls } = fake()
  conferirCampos(captura, { ...base, campos: {}, ausentes: ['cpf'] })
  assert.equal(calls.length, 1)
})

test('does not treat an unreadable parent as proof of absence', () => {
  const cases: Array<[unknown, string]> = [
    [body, 'cliente.cpf'],
    [body, 'reserva.motivo.codigo'],
    [body, 'itens.preco'],
    [null, 'cpf'],
    ['text', 'cpf'],
    [new Map(), 'cpf'],
  ]
  for (const [corpo, path] of cases) {
    const { captura, calls } = fake()
    assert.throws(
      () => conferirCampos(captura, { ...base, corpo, campos: {}, ausentes: [path] }),
      /mismatch/,
      path,
    )
    assert.equal(calls[0]?.actual, undefined, path)
  }
  const { captura, calls } = fake()
  assert.throws(
    () => conferirCampos(captura, { ...base, campos: {}, ausentes: ['reserva.motivo'] }),
    /mismatch/,
  )
  assert.equal(calls[0]?.actual, true, 'a null field is still present')
})

test('does not swallow capture errors', () => {
  const failure = new Error('limit exceeded')
  const captura: Captura = {
    ...fake().captura,
    equal: () => {
      throw failure
    },
  }
  assert.throws(() => conferirCampos(captura, base), failure)
})

test('reads inside the phase, compares after it and returns the body', async () => {
  const { captura, calls, phases } = fake()
  const { corpo: _corpo, ...check } = base
  const result = await lerEConferir(captura, {
    ...check,
    fase: 'readback',
    ler: () => Promise.resolve(body),
  })
  assert.equal(result, body)
  assert.deepEqual(phases, ['readback'])
  assert.equal(calls.length, 1)

  let read = false
  await assert.rejects(
    lerEConferir(captura, {
      ...check,
      campos: {},
      fase: 'transport',
      ler: () => {
        read = true
        return Promise.resolve(body)
      },
    }),
    /Erro de autoria/,
  )
  assert.equal(read, false, 'authoring mistakes are refused before the operation')
})

async function assertRefusedEarly(name: string, change: Record<string, unknown>, label: unknown) {
  const { captura, calls, phases } = fake()
  const { corpo: _corpo, ...check } = base
  let read = false
  const reading = {
    ...check,
    fase: 'readback',
    ler: () => {
      read = true
      return Promise.resolve(body)
    },
    ...change,
  }
  const refused = (error: Error) => {
    assert.match(error.message, /^Erro de autoria/, name)
    if (typeof label !== 'string' || label === '') return true
    for (const echo of [label, JSON.stringify(label).slice(1, -1)])
      assert.ok(!error.message.includes(echo), name)
    return true
  }
  await assert.rejects(
    lerEConferir(captura, reading as Parameters<typeof lerEConferir>[1]),
    refused,
  )
  if (!('fase' in change))
    assert.throws(
      () => conferirCampos(captura, { ...base, ...change } as Conferencia),
      refused,
      name,
    )
  assert.equal(read, false, name)
  assert.deepEqual(phases, [], name)
  assert.equal(calls.length, 0, name)
}

test('refuses invalid labels before reading, opening a phase or comparing', async () => {
  const invalid: Array<[string, unknown]> = [
    ['missing', undefined],
    ['not a string', 42],
    ['empty', ''],
    ['leading space', ' padded'],
    ['trailing space', 'padded '],
    ['tab', 'a\tb'],
    ['line break', 'a\nb'],
    ['carriage return', 'a\rb'],
    ['too long', 'x'.repeat(501)],
  ]
  for (const [name, label] of invalid) {
    await assertRefusedEarly('criterion ' + name, { criterio: label }, label)
    await assertRefusedEarly('target ' + name, { alvo: label }, label)
    await assertRefusedEarly('alias ' + name, { entidade: { apelido: label, campo: 'id' } }, label)
    await assertRefusedEarly('absent path ' + name, { ausentes: [label] }, label)
    await assertRefusedEarly('stage ' + name, { etapa: label }, label)
    await assertRefusedEarly('phase ' + name, { fase: label }, label)
  }
  for (const stage of ['transport', 'API'])
    await assertRefusedEarly('stage ' + stage, { etapa: stage }, stage)
  for (const phase of ['preparation', 'runner', 'cleanup'])
    await assertRefusedEarly('phase ' + phase, { fase: phase }, phase)
  for (const path of [' padded', 'a\nb', 'x'.repeat(501)])
    await assertRefusedEarly('field path', { campos: { [path]: Number.NaN } }, path)
  const absent = 'x'.repeat(490)
  await assertRefusedEarly('suffixed absent label', { ausentes: [absent] }, absent)
})

test('accepts labels at the 500 character limit', async () => {
  const { captura, calls } = fake()
  const { corpo: _corpo, ...check } = base
  const limit = 'x'.repeat(500)
  const absent = 'y'.repeat(500 - ' (presente)'.length)
  await lerEConferir(captura, {
    ...check,
    criterio: limit,
    alvo: limit,
    entidade: { apelido: limit, campo: 'id' },
    ausentes: [absent],
    fase: 'transport',
    ler: () => Promise.resolve(body),
  })
  assert.equal(calls.length, 2)
  assert.equal(calls[1]?.subject.field.length, 500)
})

test('rewrites template imports and refuses any that would break in the suite', () => {
  const rewritten = suiteSource(
    [
      "import { test } from '../../capture/runner/api-capture.js'\r",
      "import type { Scalar } from '../../capture/runner/api-capture-model.js'",
      "import { conferirCampos } from './conferencia.js'",
      "import { expect } from 'playwright/test'",
    ].join('\n'),
  )
  assert.equal(
    rewritten,
    [
      "import { test } from '../../tools/core/api-capture.ts'",
      "import type { Scalar } from '../../tools/core/api-capture-model.ts'",
      "import { conferirCampos } from './conferencia.ts'",
      "import { expect } from '@playwright/test'",
    ].join('\n'),
  )
  for (const source of [
    "import { x } from '../shared/x.js'",
    "const x = await import('../../core/x.js')",
    "import '../side-effect.js'",
  ])
    assert.throws(() => suiteSource(source), /Unrewritten suite template import/, source)
})

test('distributes the four helpers with the shape the standards checker recognizes', () => {
  const files = authoringFiles()
  assert.deepEqual(
    Object.keys(files),
    ['conferencia', 'teste', 'exposicao', 'efeitos'].map((name) => 'src/suporte/' + name + '.ts'),
  )
  const helper = files['src/suporte/teste.ts'] ?? ''
  assert.match(
    helper,
    /^import \{ test as captura \} from '\.\.\/\.\.\/tools\/core\/api-capture\.ts'$/m,
  )
  assert.match(helper, /^export const test = captura\.extend</m)
})

function write(root: string, path: string, source: string) {
  const target = join(root, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, source, 'utf8')
}

function suite(context: TestContext, spec: string) {
  const root = mkdtempSync(join(tmpdir(), 'qa-authoring-fields-'))
  context.after(() => rmSync(root, { force: true, recursive: true }))
  for (const [file, source] of Object.entries(apiCaptureFiles())) write(root, file, source)
  for (const name of ['conferencia', 'teste']) {
    const template = new URL(
      `../../src/modules/automation/api/authoring/suite/${name}.ts`,
      import.meta.url,
    )
    write(root, `src/suporte/${name}.ts`, suiteSource(readFileSync(template, 'utf8')))
  }
  const facade = 'node_modules/@playwright/test/'
  write(root, facade + 'package.json', '{"type":"module","exports":"./index.mjs"}')
  write(
    root,
    facade + 'index.mjs',
    'export * from ' + JSON.stringify(import.meta.resolve('playwright/test')),
  )
  write(root, 'package.json', '{"type":"module"}')
  write(
    root,
    'playwright.config.ts',
    [
      'import { defineConfig } from "@playwright/test"',
      'export default defineConfig({ testDir: "./tests", workers: 1, timeout: 4000,',
      '  use: { baseURL: process.env.QA_BASE_URL },',
      '  reporter: [["./tools/core/api-capture-reporter.ts",',
      '    { project: "reservas-api", product: "reservas-sinteticas" }]],',
      '})',
    ].join('\n'),
  )
  write(root, 'tests/api/reservas.spec.ts', spec)
  return root
}

const spec = String.raw`
import { test } from '../../src/suporte/teste.ts'

const check = { criterio: 'reserva.cancelar', etapa: 'persistence' as const, alvo: 'reserva.apos' }

test('Divergent field is reported [divergent]', async ({ request, capture, lerEConferir }) => {
  capture.bindEntity('reserva', 'r-1')
  await lerEConferir({
    ...check,
    fase: 'readback',
    ler: async () => (await request.get('/reservas/r-1')).json(),
    campos: { 'itens.length': 1, 'reserva.situacao': 'CANCELADA', 'itens.0.preco': 10 },
    entidade: { apelido: 'reserva', campo: 'id' },
  })
})
test('Absent field is reported as missing [missing]', async ({ request, conferir }) => {
  const corpo: unknown = await (await request.get('/reservas/r-1')).json()
  conferir({ ...check, corpo, campos: { 'reserva.canceladaEm': null } })
})
test('Unreadable parent does not prove absence [parent]', async ({ request, conferir }) => {
  const corpo: unknown = await (await request.get('/reservas/r-1')).json()
  conferir({ ...check, corpo, campos: {}, ausentes: ['cliente.cpf'] })
})
`

async function listening(context: TestContext) {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(
      JSON.stringify({ id: 'r-1', reserva: { situacao: 'ATIVA' }, itens: [{ preco: 10 }] }),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  context.after(() => new Promise<void>((resolve) => void server.close(() => resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return 'http://127.0.0.1:' + address.port
}

test('publishes each field as its own reading in a native Playwright run', async (context) => {
  const baseURL = await listening(context)
  const root = suite(context, spec)
  const cli = join(dirname(fileURLToPath(import.meta.resolve('playwright/package.json'))), 'cli.js')
  const scope = {
    organization: 'qa',
    product: 'reservas-sinteticas',
    environment: 'local',
    project: 'reservas-api',
    profile: 'api',
    testRevision: 'spec-rev1',
  }
  await assert.rejects(
    promisify(execFile)(process.execPath, [cli, 'test'], {
      cwd: root,
      timeout: 30000,
      env: {
        ...process.env,
        QA_BASE_URL: baseURL,
        QA_API_CAPTURE_REPORT: 'capture.json',
        QA_DELIVERY: 'control',
        QA_RUN: 'control-run',
        QA_ORGANIZATION: scope.organization,
        QA_ENVIRONMENT: scope.environment,
        QA_TEST_REVISION: scope.testRevision,
      },
    }),
  )
  const report = JSON.parse(readFileSync(join(root, 'capture.json'), 'utf8')) as CaptureReport
  const result = convertApiCapture({
    schema: 1,
    scope,
    delivery: 'control',
    expected: ['divergent', 'missing', 'parent'].map((caseId) => ({
      run: 'control-run',
      caseId,
      repeat: 0,
      retry: 0,
    })),
    report,
  })
  const readings = new Map(
    result.attempts.map(({ attempt, checkpoints, terminal }) => [
      attempt.caseId,
      {
        terminal: terminal.kind,
        fields: checkpoints.map((reading) => [
          reading.subject.field,
          reading.outcome,
          reading.outcome === 'entity-mismatch' ? undefined : reading.actual,
        ]),
      },
    ]),
  )
  assert.deepEqual(readings.get('divergent'), {
    terminal: 'failed',
    fields: [
      ['itens.length', 'match', 1],
      ['reserva.situacao', 'mismatch', 'ATIVA'],
    ],
  })
  assert.deepEqual(readings.get('missing'), {
    terminal: 'failed',
    fields: [['reserva.canceladaEm', 'mismatch', { kind: 'missing' }]],
  })
  assert.deepEqual(readings.get('parent'), {
    terminal: 'failed',
    fields: [['cliente.cpf (presente)', 'mismatch', { kind: 'missing' }]],
  })
})
