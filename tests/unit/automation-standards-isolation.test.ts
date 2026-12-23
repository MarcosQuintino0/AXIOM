import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

import { syntax } from '../../src/modules/automation/standards/ast.js'
import { checkStandards } from '../../src/modules/automation/standards/check.js'
import { checkIsolation } from '../../src/modules/automation/standards/isolation.js'
import type { Finding } from '../../src/modules/automation/standards/model.js'

function codes(body: string) {
  const text = "import { test, expect } from '@playwright/test'\n" + body
  const notes: Finding[] = []
  checkIsolation(syntax({ file: 'tests/a/b.spec.ts', text }), 'playwright', notes)
  assert.ok(notes.every(({ severity }) => severity === 'review'))
  return notes.map(({ code }) => code)
}

const inTest = (body: string) => "test('a [A-1]', async ({ request }) => {\n" + body + '\n})\n'
const CHECK = 'const r = await request.get(`/x?n=${n}`)\n expect(r.status()).toBe(400)'

test('flags variations grouped inside one test', () => {
  assert.deepEqual(codes(inTest('for (const n of [1, 2]) {\n' + CHECK + '\n}')), [
    'grouped-variations',
  ])
  assert.deepEqual(codes(inTest('[1, 2].forEach(async (n) => {\n' + CHECK + '\n})')), [
    'grouped-variations',
  ])
})

test('ignores sequences, waiting, field checks and data preparation', () => {
  for (const body of [
    "for (const n of [1, 2]) await test.step('s' + n, async () => {\n" + CHECK + '\n})',
    'for (const n of [1, 2]) {\n' + CHECK + '\n if (r.ok()) break\n}',
    'for (const n of [1, 2]) {\n const r = await request.get("/x")\n expect(r.status()).toBe(400)\n}',
    'const r = await request.get("/x")\n for (const k of ["a", "b"]) expect(r).toHaveProperty(k)',
    'for (const n of [1, 2]) {\n const r = await request.post("/x", { data: n })\n expect(r.status()).toBe(201)\n}',
  ])
    assert.deepEqual(codes(inTest(body)), [], body)
})

test('flags state that moves from one test or one-time hook into another', () => {
  const read = "test('b [A-2]', async () => { expect(id).toBe(1) })\n"
  assert.deepEqual(codes("let id\ntest('a [A-1]', async () => { id = 1 })\n" + read), [
    'shared-state',
  ])
  assert.deepEqual(codes('let id\ntest.beforeAll(async () => { id = 1 })\n' + read), [
    'shared-state',
  ])
  assert.deepEqual(
    codes(
      "const ids: number[] = []\ntest('a [A-1]', async () => { ids.push(1) })\ntest('b [A-2]', async () => { expect(ids).toEqual([1]) })\n",
    ),
    ['shared-state'],
  )
})

test('accepts state reset before each test or local to one test', () => {
  const tests =
    "test('a [A-1]', async () => { id = 2 })\ntest('b [A-2]', async () => { expect(id).toBe(1) })\n"
  assert.deepEqual(codes('let id\ntest.beforeEach(() => { id = 1 })\n' + tests), [])
  assert.deepEqual(
    codes(
      "let id\ntest.afterEach(() => { expect(id).toBe(1) })\ntest('a [A-1]', async () => { id = 1 })\n",
    ),
    [],
  )
  assert.deepEqual(
    codes(
      "let id\ntest('a [A-1]', async () => { id = 1 })\ntest('b [A-2]', async () => { id = 2\n expect(id).toBe(2) })\n",
    ),
    [],
  )
})

test('follows project helpers from the varied action into its verification', () => {
  const quote = 'laboratorio.precos.cotar({ quantidade: n })'
  const check = 'conferirResposta(capture, r, { status: 400 })'
  for (const body of [
    `const r = await ${quote}\n ${check}`,
    `const r = await capture.phase('act', () => ${quote})\n ${check}`,
    `let r\n await capture.phase('act', async () => { r = await ${quote} })\n ${check}`,
    `await capture.phase('p', async () => { const r = await ${quote}\n ${check}\n return r })`,
    `await test.step('q' + n, async () => { const r = await ${quote}\n ${check} })`,
    `conferirResposta(capture, await ${quote}, { status: 400 })`,
  ])
    assert.deepEqual(
      codes(inTest(`for (const n of [9, 10]) {\n ${body}\n }`)),
      ['grouped-variations'],
      body,
    )
})

test('ignores dependent cycles, readbacks, preparation and field loops', () => {
  for (const body of [
    'let id = 0\n for (const n of [9, 10]) { const r = await api.avancar(id, n)\n conferirResposta(c, r, {})\n id = r.id }',
    'for (const n of [9, 10]) { const r = await lab.ler(id)\n conferirResposta(c, r, { n }) }',
    'for (const n of [9, 10]) { const r = await lab.criar(n)\n conferirResposta(c, r, { status: 201 }) }',
    'const r = await lab.ler()\n for (const k of ["a", "b"]) conferirCampo(r, k)',
    'for (const k of ["a", "b"]) { const v = await page.getByTestId(k).textContent()\n expect(v).toBe("x") }',
    'for (const n of [9, 10]) { await lab.preparar(n) }',
  ])
    assert.deepEqual(codes(inTest(body)), [], body)
})

test('does not treat accumulation in beforeEach as a reset', () => {
  const tests =
    "test('a [A-1]', async () => { ids.push(1) })\ntest('b [A-2]', async () => { expect(ids).toContain(1) })\n"
  const run = (hook: string) => codes(`let ids = []\ntest.beforeEach(() => { ${hook} })\n${tests}`)
  for (const hook of ['ids.push(0)', 'ids = [...ids, 0]', 'ids.splice(0, 1)'])
    assert.deepEqual(run(hook), ['shared-state'], hook)
  for (const hook of ['ids = []', 'ids.length = 0', 'ids.splice(0)', 'ids.splice(0, ids.length)'])
    assert.deepEqual(run(hook), [], hook)
  assert.deepEqual(codes(`const ids = new Set()\ntest.beforeEach(() => ids.clear())\n${tests}`), [])
})

test('asks for the reason of serial suites', () => {
  assert.deepEqual(codes("test.describe.configure({ mode: 'serial' })\n"), ['serial-suite'])
  assert.deepEqual(codes("test.describe.serial('s', () => {})\n"), ['serial-suite'])
  assert.deepEqual(codes("test.describe.configure({ mode: 'parallel' })\n"), [])
})

test('flags agent guides and prompt folders but keeps suite documents and capture code', (context) => {
  const project = mkdtempSync(join(tmpdir(), 'qa-guides-'))
  context.after(() => rmSync(project, { recursive: true, force: true }))
  for (const name of [
    'CLAUDE.md',
    'AGENTS.md',
    '.cursorrules',
    'prompts/x.md',
    'docs/pareceres/x.md',
    'README.md',
    'docs/REGRAS.md',
    'docs/COBERTURA.md',
    'tools/infra/capture.ts',
  ]) {
    mkdirSync(dirname(join(project, name)), { recursive: true })
    writeFileSync(join(project, name), 'synthetic\n')
  }
  const report = checkStandards({ project, profile: 'api', specRoot: 'tests', generated: false })
  const found = report.findings.filter(({ code }) => code === 'agent-working-document')
  assert.deepEqual(
    found.map(({ file, severity }) => [file, severity]).sort(),
    ['.cursorrules', 'AGENTS.md', 'CLAUDE.md', 'docs/pareceres', 'prompts'].map((file) => [
      file,
      'review',
    ]),
  )
})
