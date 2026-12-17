import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { projectCommand } from '../../src/modules/automation/project/index.js'
import { standardsCommand } from '../../src/modules/automation/standards/index.js'

const HEADER =
  '// Scope: freight at checkout\n// Limit: shown during quotation\n// Source: docs/freight.md\n'
const PLAYWRIGHT = "import { test, expect } from '@playwright/test'\n"

function setup(context: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'qa-standards-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const save = (name: string, text: string) => {
    const file = join(base, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
    return file
  }
  const check = (...args: string[]) => standardsCommand(base, ['check', '--project', '.', ...args])
  return { base, save, check }
}

function codes(report: Awaited<ReturnType<typeof standardsCommand>>, severity: string) {
  return report.findings.filter((item) => item.severity === severity).map((item) => item.code)
}

test('accepts the actual generated Playwright browser, Playwright API and Cypress specs for static checks', async (context) => {
  const { base, save } = setup(context)
  const workspace = join(base, 'automation')
  const root = join(base, 'qa-intelligence')
  mkdirSync(root)
  projectCommand(root, ['init', workspace])
  const profiles = ['playwright', 'cypress', 'api'] as const
  for (const profile of profiles) {
    const api = profile === 'api'
    const facts = save(
      'qa-intelligence/facts.json',
      JSON.stringify({
        id: 'SHIP-01',
        product: 'store',
        criterion: 'C-01',
        revision: '1',
        layer: api ? 'backend' : 'frontend',
        subject: api ? 'shipping.rate' : 'shipping-result',
        authorization: 'lab',
        feasibility: 'repeatable',
        value: 'recurring',
        sources: [
          {
            kind: 'requirement',
            ref: 'docs/shipping.md#limit',
            revision: '1',
            status: 'approved',
            reviewer: 'qa',
            expected: api ? 0 : 'Free',
          },
        ],
      }),
    )
    const script = save(
      'qa-intelligence/script.json',
      JSON.stringify({
        domain: 'checkout',
        behavior: 'free-shipping',
        suite: 'Checkout · Shipping quote',
        title: 'Shows free shipping for coupon [P4] at the threshold',
        scope: 'Quote at the threshold',
        limit: 'Covers only the result of the quotation',
        ...(api
          ? { request: { method: 'GET', path: '/quote', status: 200 } }
          : { actions: [{ action: 'visit', path: '/checkout' }] }),
      }),
    )
    projectCommand(root, ['create', workspace, profile, profile, 'store'])
    projectCommand(root, ['generate', workspace, profile, facts, script])
    const report = await standardsCommand(root, ['check', '--project', join(workspace, profile)])
    assert.equal(report.status, 'review-pending')
    assert.deepEqual(report.findings, [])
    assert.deepEqual(report.summary, {
      specs: 1,
      parsed: 1,
      declarations: 1,
      identifiedCases: 1,
      blockers: 0,
      warnings: 0,
      reviews: 0,
    })
    assert.ok(report.pendingReviews.some((review) => review.rules.includes('QA-26')))
  }
})

test('blocks focused calls, trivial assertions and discarded Playwright promises without executing input', async (context) => {
  const { save, check } = setup(context)
  const path = save(
    'tests/cart/shipping.spec.ts',
    HEADER +
      `
import { test as scenario, expect as checkResult } from 'playwright/test'
import * as pw from '@playwright/test'
import 'this-package-must-not-be-loaded'
throw new Error('THIS SPEC MUST NEVER EXECUTE')

scenario.skip(({ browserName }) => browserName === 'webkit', 'Only used on other browsers')
scenario['describe'].only('Cart · Shipping', () => {
  pw.test.only('Shows free shipping [SHIP-01]', async ({ page: tab }) => {
    const fee = 0
    checkResult(fee).toBe(fee)
    pw.expect(0).toEqual(0)
    checkResult(tab.getByText('Free')).not.toBeHidden()
    void checkResult(tab.getByText('Free')).toHaveText('Free')
    await checkResult(tab.getByText('Free')).toHaveText('Free')
    checkResult(fee).not.toBe(fee)
    checkResult(200).toBe(200 + 0)
    await tab.waitForTimeout(1000)
    const message = 'scenario.only() and expect(x).toBe(x)'
  })
})
`,
  )
  const before = readFileSync(path, 'utf8')
  const report = await check('--profile', 'playwright')
  assert.equal(report.status, 'blocked')
  assert.equal(report.staticChecksPassed, false)
  assert.deepEqual(codes(report, 'blocker'), [
    'focused-test',
    'focused-test',
    'self-comparison',
    'self-comparison',
    'discarded-assertion',
    'discarded-assertion',
  ])
  assert.deepEqual(codes(report, 'warning'), ['fixed-wait'])
  assert.equal(report.summary.identifiedCases, 1)
  const focus = report.findings.find((item) => item.code === 'focused-test')
  assert.equal(focus?.line, 11)
  assert.ok(codes(report, 'review').includes('excluded-test'))
  assert.equal(focus?.column, 1)
  assert.equal(readFileSync(path, 'utf8'), before)
})

test('distinguishes Cypress queues and aliases from fixed waits, local bindings and exclusions', async (context) => {
  const { save, check } = setup(context)
  save(
    'cypress/e2e/cart/shipping.cy.js',
    HEADER +
      `
context('Cart · Shipping', () => {
  it('Shows free shipping [SHIP-01]', () => {
    cy.wait('@quote')
    cy.get('output').wait(1000)
    cy.get('output').should('have.text', 'Free')
    const fee = 0
    expect(fee).to.deep.equal(fee)
    expect(fee).not.to.equal(fee)
    // cy.wait(999)
    function local(cy, it, expect) {
      cy.wait(500)
      it.only('Local method')
      expect(fee).to.equal(fee)
    }
  })
  xit('Refreshes shipping [SHIP-02]', () => {})
  for (const amount of [100, 200]) {
    it(\`Shows shipping at \${amount}\`, () => {})
  }
})
`,
  )
  const report = await check('--profile', 'cypress')
  assert.equal(report.specRoot, 'cypress/e2e')
  assert.deepEqual(codes(report, 'warning'), ['fixed-wait'])
  assert.deepEqual(codes(report, 'blocker'), ['self-comparison'])
  assert.deepEqual(codes(report, 'review'), ['missing-readme', 'excluded-test', 'dynamic-title'])
  assert.equal(report.summary.declarations, 3)
  assert.equal(report.summary.identifiedCases, 2)
})

test('validates IDs and descriptions across specs while allowing repeated titles across distinct suites', async (context) => {
  const { save, check } = setup(context)
  save(
    'tests/cart/shipping.spec.ts',
    HEADER +
      PLAYWRIGHT +
      `
test.describe('Cart · Shipping', () => {
  test('Shows free shipping [SHIP-01]', () => {})
  test('Shows free shipping [SHIP-02]', () => {})
  test('TODO [SHIP-03]', () => {})
  test('Shows freight', () => {})
  test('Shows invalid ID [SHIP 05]', () => {})
  test('    ', () => {})
})
test.describe('Cart · Tax', () => {
  test('Shows free shipping [SHIP-06]', () => {})
})
`,
  )
  save(
    'tests/cart/payment.spec.ts',
    HEADER +
      PLAYWRIGHT +
      `
test.describe('Cart · Payment', () => {
  test('Shows settled amount [ship-01]', () => {})
})
`,
  )
  const report = await check('--profile', 'playwright')
  assert.deepEqual(codes(report, 'blocker'), [
    'duplicate-id',
    'duplicate-id',
    'duplicate-title',
    'duplicate-title',
    'placeholder-title',
    'case-id',
    'case-id',
    'empty-title',
  ])
  assert.equal(report.summary.identifiedCases, 5)
})

test('reports missing headers and malformed syntax and leaves custom runner bindings under review', async (context) => {
  const { save, check } = setup(context)
  save('cases/shipping.test.ts', PLAYWRIGHT + "test('Shows the quote [S-1]', () => {})")
  save('cases/cart/broken.spec.ts', HEADER + 'test.describe(')
  save(
    'cases/cart/custom.spec.ts',
    `
import { test } from './custom.ts'
/** Checkout totals. The price after payment is outside this test. */
test('Shows the total [TOTAL-1]', () => {})
`,
  )
  const report = await check('--profile', 'playwright', '--spec-root', 'cases')
  const findings = new Set(report.findings.map((item) => item.code))
  assert.deepEqual(
    findings,
    new Set([
      'missing-readme',
      'invalid-spec-syntax',
      'unstructured-header',
      'no-recognized-cases',
      'missing-header-fields',
      'spec-name',
      'missing-suite',
    ]),
  )
  assert.equal(report.summary.specs, 3)
  assert.equal(report.summary.parsed, 2)
})

test('checks literal README commands against the manifest without running package scripts', async (context) => {
  const { save, check } = setup(context)
  save(
    'tests/cart/shipping.spec.ts',
    HEADER +
      PLAYWRIGHT +
      `
test.describe('Cart · Shipping', () => {
  test('Shows the quote [S-1]', () => {})
})
`,
  )
  save('package.json', JSON.stringify({ scripts: { test: 'exit 126', typecheck: 'exit 127' } }))
  save(
    'README.md',
    [
      '# Run the suite',
      'Use `npm test` and `npm run typecheck`.',
      '<!-- `npm run commented` -->',
      'Use `npm run optional --if-present` when available.',
      '```sh',
      'npm run lint',
      '# npm run shell-comment',
      '```',
      '```js',
      'npm run example-only',
      '```',
    ].join('\n'),
  )
  const report = await check('--profile', 'api')
  assert.deepEqual(report.findings, [
    {
      rule: 'QA-22',
      code: 'missing-script',
      severity: 'blocker',
      message: 'README command refers to a missing npm script: lint',
      file: 'README.md',
      line: 6,
    },
  ])
})

test('rejects traversal and profile conflicts and exposes linked entries as incomplete inventory', async (context) => {
  const { base, save, check } = setup(context)
  const outside = join(base, 'outside')
  mkdirSync(outside)
  save(
    '.qa-automation-project.json',
    JSON.stringify({ schema: 1, profile: 'api', name: 'demo', product: 'store' }),
  )
  mkdirSync(join(base, 'tests'))
  symlinkSync(outside, join(base, 'tests', 'linked'), 'junction')
  await assert.rejects(check('--spec-root', '../outside'), /without traversal/)
  await assert.rejects(check('--profile', 'cypress'), /profile differs/)
  const report = await check()
  assert.deepEqual(codes(report, 'blocker'), ['empty-inventory', 'linked-entry'])
  await assert.rejects(check('--spec-root', 'tests/linked'), /Linked toolkit path/)
})

test('does not report approval for an empty existing suite or silently override invalid options', async (context) => {
  const { check } = setup(context)
  await assert.rejects(check(), /requires --profile/)
  await assert.rejects(check('--new-option', 'value'), /Expected standards check/)
  await assert.rejects(
    check('--profile', 'api', '--profile', 'playwright'),
    /Expected standards check/,
  )
  const report = await check('--profile', 'playwright')
  assert.equal(report.status, 'blocked')
  assert.deepEqual(codes(report, 'blocker'), ['empty-inventory'])
})

test('flags undiscoverable test files even when a different spec runs', async (context) => {
  const { save, check } = setup(context)
  const sample =
    HEADER + PLAYWRIGHT + "test.describe('Cart',()=>{test('Adds freight [SHIP-1]',()=>{})})"
  save('tests/cart/shipping.spec.ts', sample)
  save('tests/cart/restored.spec.ts.bak', sample)
  save('tests/cart/other.cy.ts', sample)
  save('tests/cart/fixture.ts', 'export const quantity = 1')
  const report = await check('--profile', 'playwright')
  assert.equal(report.summary.specs, 1)
  assert.deepEqual(codes(report, 'blocker'), ['undiscoverable-spec', 'undiscoverable-spec'])
  const moved = await check('--profile', 'playwright', '--spec-root', 'renamed')
  assert.ok(
    moved.findings.some((item) => item.rule === 'QA-01' && item.code === 'missing-spec-root'),
  )
})

test('empty specs cannot pass the inventory check, even next to valid tests', async (context) => {
  const { save, check } = setup(context)
  save('tests/cart/total.spec.ts', HEADER)
  let report = await check('--profile', 'playwright')
  assert.equal(report.status, 'blocked')
  assert.ok(codes(report, 'blocker').includes('empty-spec'))
  save('tests/cart/empty.spec.ts', HEADER + PLAYWRIGHT + "test.describe('Cart', () => {})")
  save(
    'tests/cart/full.spec.ts',
    HEADER +
      PLAYWRIGHT +
      "test.describe('Cart', () => { test('Prices the order [TOTAL-1]', () => {}) })",
  )
  save('tests/cart/custom.spec.ts', HEADER + "import { register } from './custom'\nregister()")
  save('tests/cart/imported.spec.ts', HEADER + "import './register-all'")
  report = await check('--profile', 'playwright')
  assert.equal(report.summary.declarations, 1)
  const empty = report.findings.filter((item) => item.code === 'empty-spec')
  assert.equal(empty.length, 2)
  assert.ok(empty.every((item) => item.severity === 'blocker'))
  assert.ok(codes(report, 'review').includes('no-recognized-cases'))
})

test('rejects a typed positional fixture parameter that Playwright cannot discover', async (context) => {
  const { save, check } = setup(context)
  const entry = 'tests/slots/booking.spec.ts'
  const declare = (parameter: string) =>
    save(
      entry,
      HEADER +
        "import { test } from '../../tools/core/api-capture.ts'\n" +
        "test('When the last slot is taken another booking fails [S-1]', async (" +
        parameter +
        ') => {})',
    )
  declare('fixtures: Fixtures, info')
  assert.ok(codes(await check('--profile', 'api'), 'blocker').includes('invalid-fixture-parameter'))
  for (const parameter of ['{ request: client, capture }, info', '']) {
    declare(parameter)
    assert.ok(
      !codes(await check('--profile', 'api'), 'blocker').includes('invalid-fixture-parameter'),
    )
  }
})
