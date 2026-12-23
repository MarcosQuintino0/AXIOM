import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { standardsCommand } from '../../src/modules/automation/standards/index.js'
import { inventoryCases } from '../../src/modules/automation/standards/inventory.js'

const HEADER = '// Scope: rounding\n// Limit: synthetic\n// Source: docs/rounding.md\n'
const RUNNER = "import { test } from '@playwright/test'\n"
const IMPORT = "import { rows } from './dados/round.dados.ts'\n"
const SPEC = 'tests/price/round.spec.ts'
const DATA = 'tests/price/dados/round.dados.ts'
const ROWS =
  "export const rows = [\n  { titulo: 'Rounds up [P-1]', n: 1 },\n  { titulo: 'Rounds down [P-2]', n: 2 },\n] as const\n"
const LOOP = 'for (const item of rows) {\n  test(item.titulo, async () => {})\n}\n'

function setup(context: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'qa-parameters-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const save = (name: string, text: string) => {
    const file = join(base, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  const spec = (body: string, imports = IMPORT) =>
    save(SPEC, HEADER + RUNNER + imports + "test.describe('Price', () => {\n" + body + '})\n')
  const run = async () => {
    const options = { path: '.', profile: 'playwright' }
    const args = ['check', '--project', '.', '--profile', 'playwright']
    const report = await standardsCommand(base, args)
    const found = report.findings.map(({ code }) => code)
    const codes = found.filter((code) => code !== 'missing-readme')
    return { report, codes, inventory: inventoryCases(base, options) }
  }
  return { save, spec, run }
}

test('expands an imported list into one inventoried case for each item', async (context) => {
  const { save, spec, run } = setup(context)
  save(DATA, "throw new Error('never executed')\n" + ROWS)
  spec(LOOP)
  const { codes, inventory, report } = await run()
  assert.deepEqual(codes, [])
  assert.equal(report.summary.identifiedCases, 2)
  assert.deepEqual(
    inventory.cases.map(({ id, file, data }) => [id, file, data?.file, data?.line]),
    [
      ['P-1', SPEC, DATA, 3],
      ['P-2', SPEC, DATA, 4],
    ],
  )
  assert.deepEqual(inventory.problems, [])
})

test('expands local lists, aliases, destructuring, templates and surrounding exclusions', async (context) => {
  const { save, spec, run } = setup(context)
  save(DATA, ROWS)
  spec(
    "const local = [{ name: 'Keeps cents', id: 'P-3' }] satisfies readonly object[]\n" +
      'for (const { name, id } of local) test.skip(`${name} [${id}]`, async () => {})\n' +
      'for (const { titulo } of other) test(titulo, async () => {})\n',
    "import { rows as other } from './dados/round.dados.ts'\n",
  )
  const { inventory } = await run()
  assert.deepEqual(
    inventory.cases.map(({ id, excluded }) => [id, excluded]),
    [
      ['P-3', true],
      ['P-1', false],
      ['P-2', false],
    ],
  )
})

test('refuses lists and loops that static analysis cannot prove', async (context) => {
  const { save, spec, run } = setup(context)
  const bad: [string, string][] = [
    ["export const rows = [...base, { titulo: 'A [P-1]' }]\n", 'case-data-property'],
    ["export const rows = [{ ...base, titulo: 'A [P-1]' }]\n", 'case-data-property'],
    ["export const rows = [{ titulo: 'A [P-1]' }, { other: 1 }]\n", 'case-data-property'],
    ["export const rows = make([{ titulo: 'A [P-1]' }])\n", 'unproven-case-list'],
    ["export let rows = [{ titulo: 'A [P-1]' }]\n", 'unproven-case-list'],
    [ROWS + "rows.push({ titulo: 'B [P-3]' })\n", 'unproven-case-list'],
    [ROWS + "rows[0] = { titulo: 'B [P-3]' }\n", 'unproven-case-list'],
    ["export { rows } from './other.dados.ts'\n", 'unproven-case-list'],
    ['export const rows = [\n', 'invalid-case-data-syntax'],
    ['export const rows = [] as const\n', 'empty-case-list'],
  ]
  spec(LOOP)
  for (const [data, code] of bad) {
    save(DATA, data)
    const { codes, inventory } = await run()
    assert.ok(codes.includes(code), data + codes.join())
    assert.deepEqual(inventory.cases, [], data)
    assert.ok(
      inventory.problems.some((problem) => problem.code === code),
      data,
    )
  }
  save(DATA, ROWS)
  for (const body of [
    'for (const item of rows) {\n  if (item.n) continue\n  test(item.titulo, async () => {})\n}\n',
    'rows.forEach((item) => {\n  test(item.titulo, async () => {})\n})\n',
    'if (process.env.CI) {\n' + LOOP + '}\n',
    'for (const item of rows.filter(Boolean)) test(item.titulo, async () => {})\n',
    "rows.push({ titulo: 'C [P-9]', n: 3 })\n" + LOOP,
  ]) {
    spec(body)
    const { inventory, codes } = await run()
    assert.deepEqual(inventory.cases, [], body)
    assert.ok(
      codes.some((code) => /case-(?:list|loop)/.test(code)),
      body + codes.join(),
    )
  }
})

test('refuses default imports and data outside the dados folder', async (context) => {
  const { save, spec, run } = setup(context)
  save('tests/price/round.dados.ts', ROWS)
  spec(LOOP, "import { rows } from './round.dados.ts'\n")
  assert.deepEqual((await run()).codes, ['unproven-case-list'])
  spec(LOOP, "import rows from './dados/round.dados.ts'\n")
  assert.deepEqual((await run()).codes, ['unproven-case-list'])
})

test('validates item titles and detects duplicates against literal cases', async (context) => {
  const { save, spec, run } = setup(context)
  save(DATA, "export const rows = [{ titulo: 'Rounds up [P-1]' }, { titulo: 'No id' }]\n")
  spec(LOOP + "test('Rounds up [P-1]', async () => {})\n")
  const { report, codes } = await run()
  assert.equal(codes.filter((code) => code === 'duplicate-id').length, 2)
  assert.equal(codes.filter((code) => code === 'duplicate-title').length, 2)
  assert.equal(report.findings.find(({ code }) => code === 'case-id')?.file, DATA)
})
