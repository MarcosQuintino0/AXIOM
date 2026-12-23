import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { standardsCommand } from '../../src/modules/automation/standards/index.js'

const PLAYWRIGHT = "import { test, expect } from '@playwright/test'\n"

function setup(context: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'qa-size-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const save = (name: string, text: string) => {
    const file = join(base, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
    return file
  }
  const size = (...args: string[]) =>
    standardsCommand(base, ['size', '--project', '.', '--profile', 'playwright', ...args])
  return { base, save, size }
}

const statements = (count: number) =>
  Array.from({ length: count }, (_, index) => `  const v${index} = ${index}`).join('\n')

const testCase = (id: string, lines: number) =>
  `test('Shows the total [${id}]', async () => {\n\n  // not counted\n${statements(lines)}\n})\n`

const helper = (name: string, lines: number) =>
  `export function ${name}() {\n  /* not\n     counted */\n${statements(lines)}\n}\n`

const exception = (entry: object) => ({ reason: 'Reviewed flow', reviewer: 'qa', ...entry })

test('grades test bodies only above each limit and ignores blank and comment lines', async (context) => {
  const { save, size } = setup(context)
  const cases = [20, 21, 35, 36].map((lines) => testCase('T-' + lines, lines))
  const path = save('tests/cart/total.spec.ts', PLAYWRIGHT + cases.join(''))
  const before = readFileSync(path, 'utf8')
  const report = await size()
  assert.deepEqual(
    report.specs[0]?.tests.map(({ id, lines }) => [id, lines]),
    [
      ['T-20', 20],
      ['T-21', 21],
      ['T-35', 35],
      ['T-36', 36],
    ],
  )
  assert.deepEqual(
    report.findings.map(({ metric, name, level, value, limit }) => [
      metric,
      name,
      level,
      value,
      limit,
    ]),
    [
      ['test-lines', 'T-21', 'attention', 21, 20],
      ['test-lines', 'T-35', 'attention', 35, 20],
      ['test-lines', 'T-36', 'high', 36, 35],
    ],
  )
  assert.equal(report.status, 'attention')
  assert.equal(report.advisory, true)
  assert.equal(report.specs[0]?.lines, 1 + 112 + 8)
  assert.ok(report.findings.every(({ guidance }) => guidance.includes('Preserve todas')))
  assert.equal(readFileSync(path, 'utf8'), before)
})

test('grades spec lines and case counts at their limits, counting parameterized cases', async (context) => {
  const { save, size } = setup(context)
  const rows = (count: number) =>
    Array.from({ length: count }, (_, index) => `{ title: 'Adds item [P-${count}-${index}]' }`)
  const table = (count: number) =>
    PLAYWRIGHT +
    `const rows = [${rows(count).join(',')}]\nfor (const row of rows) {\n  test(row.title, () => {})\n}\n`
  for (const count of [15, 16, 25, 26]) save(`tests/cart/c${count}.spec.ts`, table(count))
  for (const count of [150, 151, 200, 201])
    save(`tests/size/l${count}.spec.ts`, statements(count) + '\n')
  const report = await size()
  assert.deepEqual(
    report.findings.map(({ file, metric, level, value }) => [file, metric, level, value]),
    [
      ['tests/cart/c16.spec.ts', 'spec-cases', 'attention', 16],
      ['tests/cart/c25.spec.ts', 'spec-cases', 'attention', 25],
      ['tests/cart/c26.spec.ts', 'spec-cases', 'high', 26],
      ['tests/size/l151.spec.ts', 'spec-lines', 'attention', 151],
      ['tests/size/l200.spec.ts', 'spec-lines', 'attention', 200],
      ['tests/size/l201.spec.ts', 'spec-lines', 'high', 201],
    ],
  )
  assert.equal(report.summary.cases, 82)
  assert.deepEqual(report.specs[0]?.tests[0], {
    id: 'P-15-0',
    line: 4,
    lines: 0,
    comparisons: 0,
  })
})

test('counts direct comparisons without warning about their number', async (context) => {
  const { save, size } = setup(context)
  const many = Array.from({ length: 12 }, () => '  expect(1).toBe(1)').join('\n')
  save(
    'tests/cart/total.spec.ts',
    PLAYWRIGHT +
      `test('Shows totals [C-1]', async ({ captura, capture: record, other }) => {
  expect.soft(1).toBe(1)
  await expect.poll(() => 1).toBe(1)
  captura.equal('total', 1, 1)
  record.equal('total', 1, 1)
  other.equal(1, 1)
  expect.objectContaining({})
  await conferirCampos({})
  await checks.lerEConferir({})
})
test('Shows many totals [C-2]', () => {
${many}
})
`,
  )
  const report = await size()
  assert.deepEqual(
    report.specs[0]?.tests.map(({ comparisons }) => comparisons),
    [6, 12],
  )
  assert.deepEqual(report.findings, [])
  assert.equal(report.status, 'within-guidance')
  assert.ok(report.limitations.some((item) => item.includes('do not follow helpers')))
})

test('measures support files and functions, excluding declarations, spec root and dependencies', async (context) => {
  const { base, save, size } = setup(context)
  save(
    'src/a.ts',
    helper('short', 30) + helper('long', 31) + helper('max', 50) + helper('over', 51),
  )
  save('src/b.ts', statements(200))
  save('src/c.ts', statements(201))
  save('src/d.js', statements(301))
  save(
    'src/nested/e.ts',
    `export class Page {
  constructor() {}
  open() {
    const inner = () => {
      return 1
    }
    return inner
  }
}
export const api = { read: async () => 1, items: [1].map((item) => item) }
declare function ambient(): void
`,
  )
  save('src/types.d.ts', statements(400))
  save('src/node_modules/dep.ts', statements(400))
  save('src/notes.md', 'text')
  save('src/broken.ts', 'export function (')
  mkdirSync(join(base, 'outside'))
  symlinkSync(join(base, 'outside'), join(base, 'src', 'linked'), 'junction')
  const report = await size()
  assert.deepEqual(
    report.support.map(({ file }) => file),
    ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.js', 'src/nested/e.ts'],
  )
  assert.deepEqual(report.support.at(-1)?.functions, [
    { name: 'constructor', line: 2, lines: 0 },
    { name: 'open', line: 3, lines: 4 },
    { name: 'inner', line: 4, lines: 1 },
    { name: 'read', line: 10, lines: 1 },
    { name: '(anonymous)', line: 10, lines: 1 },
  ])
  assert.deepEqual(
    report.findings.map(({ file, metric, name, level, value }) => [
      file,
      metric,
      name,
      level,
      value,
    ]),
    [
      ['src/a.ts', 'function-lines', 'long', 'attention', 31],
      ['src/a.ts', 'function-lines', 'max', 'attention', 50],
      ['src/a.ts', 'function-lines', 'over', 'high', 51],
      ['src/c.ts', 'support-lines', undefined, 'attention', 201],
      ['src/d.js', 'support-lines', undefined, 'high', 301],
    ],
  )
  assert.deepEqual(
    report.problems.map(({ code, file }) => [code, file]),
    [
      ['linked-entry', 'src/linked'],
      ['invalid-support-syntax', 'src/broken.ts'],
    ],
  )
})

test('keeps justified findings listed and reports unused exceptions', async (context) => {
  const { save, size } = setup(context)
  save(
    'tests/cart/total.spec.ts',
    PLAYWRIGHT +
      testCase('T-1', 21) +
      `test.describe('Cart', () => {\n  ${helper('arrange', 31).replace('export ', '')}})\n`,
  )
  save(
    'exceptions.json',
    '\uFEFF' +
      JSON.stringify({
        schema: 1,
        exceptions: [
          exception({ file: 'tests/cart/total.spec.ts', metric: 'test-lines', name: 'T-1' }),
          exception({ file: 'tests/cart/total.spec.ts', metric: 'function-lines' }),
          exception({ file: 'tests/cart/total.spec.ts', metric: 'test-lines', name: 'T-9' }),
        ],
      }),
  )
  const report = await size('--exceptions', 'exceptions.json')
  assert.deepEqual(
    report.findings.map(({ metric, name, status }) => [metric, name, status]),
    [
      ['test-lines', 'T-1', 'justified'],
      ['function-lines', 'arrange', 'justified'],
    ],
  )
  const [first] = report.findings
  assert.ok(first && 'reason' in first)
  assert.equal(first.reason, 'Reviewed flow')
  assert.equal(report.status, 'within-guidance')
  assert.deepEqual(
    report.unusedExceptions.map(({ name }) => name),
    ['T-9'],
  )
  assert.equal(report.summary.justified, 2)
  assert.equal(report.summary.open, 0)
})

test('refuses malformed exceptions and unsupported options', async (context) => {
  const { base, save, size } = setup(context)
  const entry = exception({ file: 'tests/a.spec.ts', metric: 'spec-lines' })
  const refused: [string, RegExp][] = [
    ['{"schema":1,"schema":1,"exceptions":[]}', /Repeated/],
    ['{"schema":2,"exceptions":[]}', /schema must be 1/],
    ['{"schema":1,"exceptions":{}}', /must be a list/],
    [JSON.stringify({ schema: 1, exceptions: [{ ...entry, extra: 1 }] }), /unknown field: extra/],
    [JSON.stringify({ schema: 1, exceptions: [{ ...entry, metric: 'x' }] }), /must be one of/],
    [JSON.stringify({ schema: 1, exceptions: [{ ...entry, reason: 3 }] }), /reason must be/],
    [JSON.stringify({ schema: 1, exceptions: [{ ...entry, file: '../a' }] }), /relative path/],
  ]
  for (const [content, message] of refused) {
    save('exceptions.json', content)
    await assert.rejects(size('--exceptions', 'exceptions.json'), message)
  }
  await assert.rejects(size('--exceptions', '../exceptions.json'), /relative source path/)
  await assert.rejects(size('--new-option', 'value'), /standards size/)
  await assert.rejects(
    standardsCommand(base, ['check', '--project', '.', '--exceptions', 'exceptions.json']),
    /Expected standards check/,
  )
})

test('reports unparsed specs as problems and measures the Cypress profile', async (context) => {
  const { base, save } = setup(context)
  save('cypress/e2e/cart/broken.cy.js', 'describe(')
  save(
    'cypress/e2e/cart/total.cy.js',
    `describe('Cart', () => {
  it('Shows the total [C-1]', () => {
    expect(1).to.equal(1)
    cy.get('output').should('exist')
  })
  it('Is pending [C-2]')
  it(\`Shows \${unknown}\`, () => {})
})
`,
  )
  const report = await standardsCommand(base, ['size', '--project', '.', '--profile', 'cypress'])
  assert.equal(report.specRoot, 'cypress/e2e')
  assert.deepEqual(report.specs[0]?.tests, [
    { id: 'C-1', line: 2, lines: 2, comparisons: 1 },
    { id: 'C-2', line: 6, lines: 0, comparisons: 0 },
    { id: null, line: 7, lines: 0, comparisons: 0 },
  ])
  assert.deepEqual(
    report.problems.map(({ code }) => code),
    ['invalid-spec-syntax'],
  )
  assert.equal(report.status, 'attention')
  assert.equal(report.summary.specs, 1)
})
