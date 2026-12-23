import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { auditProject } from '../../src/modules/automation/audit/project.js'
import { standardsCommand } from '../../src/modules/automation/standards/index.js'
import { inventoryCases } from '../../src/modules/automation/standards/inventory.js'
import type { Finding } from '../../src/modules/automation/standards/model.js'

const HEADER = '// Scope: bookings\n// Limit: synthetic contract\n// Source: docs/bookings.md\n'
const SPEC = 'tests/bookings/create-slot.spec.ts'
const FIXTURE = 'src/suporte/teste.ts'
const LOCAL = '../../src/suporte/teste.ts'
const CAPTURE = '../../tools/core/api-capture.ts'
const BASE = "import { test as b } from '" + CAPTURE + "'\n"
// The throw proves that the inspected module is parsed and never imported.
const MODULE =
  BASE +
  "throw new Error('synthetic fixture module must never run')\n" +
  'export const test = b.extend<{ slot: string }>({ slot: async ({}, use) => use("a") })\n'
const IMPORT = "import { test } from '" + LOCAL + "'"

function setup(context: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'qa-fixtures-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const save = (name: string, text: string) => {
    const file = join(base, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
    return file
  }
  const check = (profile = 'api') =>
    standardsCommand(base, ['check', '--project', '.', '--profile', profile])
  const inventory = (profile = 'api') => inventoryCases(base, { path: '.', profile })
  return { base, save, check, inventory }
}

function spec(imports: string, body = "  test('creates a slot [SLOT-1]', async () => {})\n") {
  return HEADER + imports + "\ntest.describe('Bookings', () => {\n" + body + '})\n'
}

type Report = Awaited<ReturnType<typeof standardsCommand>>

function codes(report: Report) {
  return report.findings.map(({ code }) => code)
}

function assertUnrecognized(report: Report, inventory: ReturnType<typeof inventoryCases>) {
  assert.equal(report.summary.identifiedCases, 0)
  assert.equal(report.summary.declarations, 0)
  const note = report.findings.find(({ code }) => code === 'no-recognized-cases')
  assert.equal(note?.severity, 'review')
  assert.deepEqual(inventory.cases, [])
}

test('recognizes a suite fixture that extends the local capture runner', async (context) => {
  const { save, check, inventory } = setup(context)
  save(FIXTURE, MODULE)
  save(SPEC, spec(IMPORT))
  const report = await check()
  assert.equal(report.summary.identifiedCases, 1)
  assert.ok(!codes(report).includes('no-recognized-cases'))
  assert.deepEqual(
    inventory().cases.map(({ id, excluded }) => [id, excluded]),
    [['SLOT-1', false]],
  )
})

const ACCEPTED = [
  { profile: 'api', body: MODULE.replace('use("a") })', 'use("a") }).extend({}).extend({})') },
  {
    profile: 'api',
    body:
      "import * as capture from '" + CAPTURE + "'\nexport const test = capture.test.extend({})\n",
  },
  { profile: 'api', body: BASE + 'const x = b.extend({})\nexport { x as test }\n' },
  {
    profile: 'playwright',
    body: "import { test as b } from '@playwright/test'\nexport const test = b.extend({})\n",
  },
  {
    profile: 'playwright',
    body: "import * as pw from 'playwright/test'\nexport const check = pw.test.extend({})\n",
    imports: "import { check as test } from '" + LOCAL + "'",
  },
]

test('accepts chains, local export lists, namespaces and aliased spec imports', async (context) => {
  const { save, check, inventory } = setup(context)
  for (const { profile, body, imports = IMPORT } of ACCEPTED) {
    save(FIXTURE, body)
    save(SPEC, spec(imports))
    assert.equal((await check(profile)).summary.identifiedCases, 1, body)
    assert.equal(inventory(profile).cases.length, 1, body)
  }
})

test('applies the same controls to cases declared through a local fixture', async (context) => {
  const { save, check, inventory } = setup(context)
  save(FIXTURE, MODULE + "export { expect } from '@playwright/test'\n")
  save(
    SPEC,
    spec(
      "import { test, expect } from '" + LOCAL + "'",
      "  test.only('focused [SLOT-2]', async ({ page }) => {\n" +
        '    await page.waitForTimeout(5)\n' +
        '    expect(1).toBe(1)\n' +
        '  })\n' +
        "  test.skip('skipped [SLOT-3]', async () => {})\n" +
        "  test('positional [SLOT-4]', async (slot) => {})\n" +
        "  test('same id [SLOT-2]', async () => {})\n",
    ),
  )
  const found = codes(await check())
  for (const code of [
    'focused-test',
    'excluded-test',
    'fixed-wait',
    'self-comparison',
    'invalid-fixture-parameter',
    'duplicate-id',
  ])
    assert.ok(found.includes(code), code)
  assert.deepEqual(
    inventory().cases.map(({ id, excluded }) => [id, excluded]),
    [
      ['SLOT-2', false],
      ['SLOT-3', true],
      ['SLOT-4', false],
      ['SLOT-2', false],
    ],
  )
})

test('ignores expect that the local module does not re-export directly from Playwright', async (context) => {
  const { save, check } = setup(context)
  save(FIXTURE, MODULE + "import { expect } from '@playwright/test'\nexport { expect }\n")
  save(
    SPEC,
    spec(
      "import { test, expect } from '" + LOCAL + "'",
      "  test('creates a slot [SLOT-1]', async () => {\n    expect(1).toBe(1)\n  })\n",
    ),
  )
  const report = await check()
  assert.equal(report.summary.identifiedCases, 1)
  assert.ok(!codes(report).includes('self-comparison'))
})

const EXTENDED = 'export const test = b.extend({})\n'
const REFUSED_MODULES = {
  'reexport from another module': "export { test } from './other.ts'\n",
  'reexport of a trusted runner': "export { test } from '@playwright/test'\n",
  'star export': "export * from './other.ts'\n",
  'default export': BASE + 'export default b.extend({})\n',
  'let binding': BASE + 'export let test = b.extend({})\n',
  'var binding': BASE + 'export var test = b.extend({})\n',
  reassignment: BASE + EXTENDED + 'test = b\n',
  'ambient declaration': BASE + 'export declare const test: typeof b\n',
  'wrapper function': BASE + 'const wrap = (x: any) => x\nexport const test = wrap(b.extend({}))\n',
  condition: BASE + 'export const test = process.env.X ? b.extend({}) : b\n',
  mergeTests:
    BASE + "import { mergeTests } from '@playwright/test'\nexport const test = mergeTests(b)\n",
  'plain alias': BASE + 'export const test = b\n',
  'type-only import': BASE.replace('import', 'import type') + EXTENDED,
  'type-only specifier': BASE.replace('{ test', '{ type test') + EXTENDED,
  'type-only export': BASE + 'const test = b.extend({})\nexport type { test }\n',
  'foreign extend': "import { test as b } from 'vitest'\n" + EXTENDED,
  'local object': 'const b = { extend: (x: unknown) => x }\n' + EXTENDED,
  'other capture path': BASE.replace('core', 'custom') + EXTENDED,
  'escaping capture path': BASE.replace('../../', '../../../') + EXTENDED,
  'locally declared test': 'const test = { extend: () => 1 }\nexport const b = test.extend()\n',
  'redeclared name':
    "import { test } from '" + CAPTURE + "'\nexport const test = test.extend({})\n",
  'nested declaration': BASE + 'export namespace inner {\n  ' + EXTENDED + '}\n',
  'syntax error': BASE + EXTENDED + 'const broken = (\n',
}

for (const [name, body] of Object.entries(REFUSED_MODULES)) {
  test('does not recognize a local fixture built with: ' + name, async (context) => {
    const { save, check, inventory } = setup(context)
    save(FIXTURE, body)
    save(SPEC, spec(IMPORT))
    assertUnrecognized(await check(), inventory())
  })
}

test('does not recognize unsupported spec imports of a valid module', async (context) => {
  const { save, check, inventory } = setup(context)
  save(FIXTURE, MODULE)
  save('src/suporte/index.ts', MODULE)
  save('src/suporte/teste.d.ts', MODULE)
  for (const imports of [
    "import type { test } from '" + LOCAL + "'",
    "import { type test } from '" + LOCAL + "'",
    "import test from '" + LOCAL + "'",
    "import * as fixtures from '" + LOCAL + "'\nconst test = fixtures.test",
    "import { test } from '../../src/suporte/teste'",
    "import { test } from '../../src/suporte/teste.js'",
    "import { test } from '../../src/suporte/teste.d.ts'",
    "import { test } from '../../src/suporte'",
    "import { test } from '../../src/suporte/missing.ts'",
    "import { test } from 'src/suporte/teste.ts'",
    "import { other as test } from '" + LOCAL + "'",
    'const test = Object.assign(() => {}, { describe: (a: string, b: () => void) => b() })',
  ]) {
    save(SPEC, spec(imports))
    assertUnrecognized(await check(), inventory())
  }
})

test('does not follow an imported name that the spec shadows', async (context) => {
  const { save, check, inventory } = setup(context)
  save(FIXTURE, MODULE)
  const body = "function run(test: any) {\n  test('shadowed [S-1]', async () => {})\n}\n"
  save(SPEC, HEADER + IMPORT + '\n' + body)
  assertUnrecognized(await check(), inventory())
})

test('never trusts the capture runner outside the api profile or a lookalike module', async (context) => {
  const { save, check, inventory } = setup(context)
  save(FIXTURE, MODULE)
  save(SPEC, spec(IMPORT))
  assertUnrecognized(await check('playwright'), inventory('playwright'))
  save('src/tools/core/api-capture.ts', 'export const test = () => {}\n')
  save(SPEC, spec("import { test } from '../../src/tools/core/api-capture.ts'"))
  assertUnrecognized(await check(), inventory())
})

test('does not read fixtures outside the project or inside excluded directories', async (context) => {
  const { base, save } = setup(context)
  const valid = "import { test as b } from '@playwright/test'\n" + EXTENDED
  const project = join(base, 'project')
  save('outside/teste.ts', valid)
  save('project/node_modules/kit/teste.ts', valid)
  for (const path of ['../../../outside/teste.ts', '../../node_modules/kit/teste.ts']) {
    save('project/' + SPEC, spec("import { test } from '" + path + "'"))
    assertUnrecognized(
      await standardsCommand(project, ['check', '--project', '.', '--profile', 'api']),
      inventoryCases(project, { path: '.', profile: 'api' }),
    )
  }
})

test('refuses oversized modules and modules behind a linked directory', async (context) => {
  const { base, save, check, inventory } = setup(context)
  save(SPEC, spec(IMPORT))
  save(FIXTURE, MODULE + '//' + 'x'.repeat(1024 * 1024))
  assertUnrecognized(await check(), inventory())

  rmSync(join(base, 'src'), { recursive: true })
  save('real/teste.ts', MODULE)
  mkdirSync(join(base, 'src'))
  symlinkSync(join(base, 'real'), join(base, 'src/suporte'), 'junction')
  assertUnrecognized(await check(), inventory())
})

test('refuses a fixture module that is a symbolic link', async (context) => {
  const { base, save, check, inventory } = setup(context)
  save(SPEC, spec(IMPORT))
  const real = save('real/teste.ts', MODULE)
  mkdirSync(join(base, 'src/suporte'), { recursive: true })
  try {
    symlinkSync(real, join(base, FIXTURE), 'file')
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EPERM')) throw error
    context.skip('The operating system denies file symbolic links')
    return
  }
  assertUnrecognized(await check(), inventory())
})

test('keeps a spec without any call as empty even when its fixture is ambiguous', async (context) => {
  const { save, check } = setup(context)
  save(FIXTURE, "export * from './other.ts'\n")
  save(SPEC, HEADER + IMPORT + '\nexport {}\n')
  assert.ok(codes(await check()).includes('empty-spec'))
})

test('audit sees the cases and skips declared through a local fixture', (context) => {
  const { base, save } = setup(context)
  save(
    '.qa-automation-project.json',
    JSON.stringify({ schema: 1, name: 'slots', product: 'agenda', profile: 'api' }),
  )
  save(FIXTURE, MODULE)
  save(
    SPEC,
    spec(
      IMPORT,
      "  test('creates a slot [SLOT-1]', async () => {})\n" +
        "  test.skip('cancels a slot [SLOT-2]', async () => {})\n",
    ),
  )
  const source = { path: 'docs/bookings.md', anchor: 'rule', sha256: '0'.repeat(64) }
  const notes: Finding[] = []
  const result = auditProject(
    base,
    '.',
    {
      project: 'slots',
      product: 'agenda',
      profile: 'api',
      productVersion: '1',
      testRevision: '1',
      documents: [],
      specs: [],
      configs: [],
      cases: ['slot-1', 'slot-2'].map((id) => ({ id, spec: SPEC, required: true, source })),
      exceptions: [],
    },
    notes,
  )
  assert.deepEqual([...result.staticSkips], ['slot-2'])
  const found = notes.map(({ code }) => code)
  for (const code of ['no-recognized-cases', 'undiscovered-planned-case', 'missing-case'])
    assert.ok(!found.includes(code), code)
})
