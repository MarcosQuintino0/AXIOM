import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import { auditCommand } from '../../src/modules/automation/audit/index.js'

const identity = {
  project: 'delivery-api',
  product: 'delivery',
  profile: 'api',
  productVersion: '1.0',
  testRevision: 'tests-1',
}
const caseId = 'DELIVERY-01'
const requiredId = 'DELIVERY-02'
const spec = 'tests/delivery/quote.spec.ts'
const rule = 'docs/delivery.md'
const stages = ['configuration', 'types', 'lint', 'execution'] as const
const active = { id: caseId, owner: 'QA', reason: 'Schedule exception', expiresOn: '9999-12-31' }

function reference(root: string, path: string, text: string) {
  writeFileSync(join(root, path), text)
  return { path, sha256: digest(text) }
}

function manifests(context: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'qa-audit-reasons-')))
  context.after(() => rmSync(root, { force: true, recursive: true }))
  const suite = join(root, 'suite')
  mkdirSync(join(suite, 'tests', 'delivery'), { recursive: true })
  mkdirSync(join(suite, 'docs'))
  reference(
    suite,
    '.qa-automation-project.json',
    JSON.stringify({
      schema: 1,
      name: identity.project,
      product: identity.product,
      profile: identity.profile,
    }),
  )
  reference(suite, 'README.md', '# Delivery suite\n\nUse `npm test`.\n')
  const configs = [
    reference(
      suite,
      'package.json',
      JSON.stringify({
        scripts: { lint: 'eslint .', typecheck: 'tsc --noEmit', test: 'playwright test' },
      }),
    ),
    reference(suite, 'tsconfig.json', '{"compilerOptions":{"strict":true}}'),
    reference(suite, 'eslint.config.mjs', 'export default []'),
    reference(suite, 'playwright.config.ts', 'export default { forbidOnly: true }'),
  ]
  const source = reference(suite, rule, '## Delivery quotes\n\nThe endpoint returns a quote.\n')
  const specRef = reference(
    suite,
    spec,
    `
    // Scope: Delivery quotes
    // Limit: Read-only operation
    // Source: "${rule}#delivery-quotes"
    import { test, expect } from '@playwright/test'
    test.describe('Delivery quotes', () => {
      test('Returns a delivery quote [${caseId}]', async ({ request }) => {
        const response = await request.get('/delivery/quote')
        expect(response.status()).toBe(200)
      })
      test('Returns a delivery estimate [${requiredId}]', async ({ request }) => {
        const response = await request.get('/delivery/estimate')
        expect(response.status()).toBe(200)
      })
    })
  `,
  )
  const plan = {
    schema: 1,
    ...identity,
    specs: [specRef],
    configs,
    cases: [caseId, requiredId].map((id) => ({
      id,
      spec,
      required: id === requiredId,
      source: { ...source, anchor: 'delivery-quotes' },
    })),
    exceptions: [active],
  }
  const checks = Object.fromEntries(
    stages.map((name) => [
      name,
      { exitCode: 0, artifact: reference(root, name + '.log', name + ' finished') },
    ]),
  )
  const results = [
    { id: caseId, status: 'skipped' },
    { id: requiredId, status: 'passed' },
  ]
  function audit() {
    const { sha256 } = reference(root, 'plan.json', JSON.stringify(plan))
    reference(
      root,
      'receipt.json',
      JSON.stringify({
        schema: 1,
        ...identity,
        planSha256: sha256,
        checks,
        results,
      }),
    )
    return auditCommand(root, [suite, 'plan.json', 'receipt.json'])
  }
  return { root, plan, checks, results, audit }
}

function finding(report: ReturnType<typeof auditCommand>, rule: string, code: string) {
  assert.equal(report.status, 'blocked')
  assert.equal(report.summary.consistentPassRecords, 0)
  const item = report.findings.find((entry) => entry.rule === rule && entry.code === code)
  assert.ok(item, JSON.stringify(report.findings))
  return item
}

test('identifies required cases, missing exceptions, and duplicate exceptions on skipped cases', (context) => {
  const { plan, audit } = manifests(context)
  const valid = audit()
  assert.equal(valid.status, 'review-pending', JSON.stringify(valid.findings))
  assert.equal(valid.summary.exceptedSkips, 1)

  plan.exceptions = []
  assert.match(finding(audit(), 'QA-14', 'unapproved-skip').message, /has no skip exception/)

  const [planned] = plan.cases
  assert.ok(planned)
  planned.required = true
  assert.match(finding(audit(), 'QA-14', 'unapproved-skip').message, /the case is mandatory/)

  planned.required = false
  plan.exceptions = [active, active]
  const duplicate = audit()
  assert.match(finding(duplicate, 'QA-14', 'unapproved-skip').message, /invalid skip exception/)
  assert.match(finding(duplicate, 'QA-29', 'invalid-exception').message, /more than one/)
})

test('links expired and malformed exceptions only to confirmed skips of the identified case', (context) => {
  const { plan, results, audit } = manifests(context)
  plan.exceptions = [{ ...active, expiresOn: '2000-01-01' }]
  const expired = audit()
  assert.match(finding(expired, 'QA-14', 'unapproved-skip').message, /expired skip exception/)
  finding(expired, 'QA-29', 'exception-expired')
  assert.equal(expired.summary.exceptedSkips, 0)

  plan.exceptions = [{ ...active, owner: '' }]
  const invalid = audit()
  assert.match(finding(invalid, 'QA-14', 'unapproved-skip').message, /invalid skip exception/)
  finding(invalid, 'QA-29', 'exception-missing-owner')

  results.splice(0, 1, { id: caseId, status: 'passed' })
  assert.ok(audit().findings.every(({ code }) => code !== 'unapproved-skip'))
})

test('distinguishes missing evidence, changed bytes, reuse, and empty evidence', (context) => {
  const { root, checks, audit } = manifests(context)
  rmSync(join(root, 'types.log'))
  writeFileSync(join(root, 'lint.log'), 'changed since receipt')
  const reuse = checks.configuration
  assert.ok(reuse)
  checks.execution = { ...reuse, artifact: { ...reuse.artifact, path: 'copy.log' } }
  writeFileSync(join(root, 'copy.log'), readFileSync(join(root, 'configuration.log')))
  const report = audit()
  assert.match(finding(report, 'QA-25', 'types-invalid-artifact').message, /file is missing/)
  assert.match(finding(report, 'QA-25', 'lint-invalid-artifact').message, /hash differs/)
  assert.match(
    finding(report, 'QA-25', 'execution-invalid-artifact').message,
    /reused by another check/,
  )

  checks.execution = { exitCode: 0, artifact: reference(root, 'empty.log', ' \n\t') }
  assert.match(
    finding(audit(), 'QA-25', 'execution-invalid-artifact').message,
    /no non-whitespace content/,
  )
})

test('reports unsafe declarations and unreadable paths with sanitized coordinates', (context) => {
  const { root, checks, audit } = manifests(context)
  const types = checks.types
  assert.ok(types)
  checks.types = { ...types, artifact: { ...types.artifact, path: '../private-value.log' } }
  const invalid = audit()
  const detail = finding(invalid, 'QA-25', 'types-invalid-artifact')
  assert.match(detail.message, /relative and confined/)
  assert.equal(detail.file, 'receipt.json')
  assert.doesNotMatch(JSON.stringify(invalid.findings), /private-value/)
  finding(invalid, 'QA-25', 'invalid-receipt')

  mkdirSync(join(root, 'actual'))
  symlinkSync(join(root, 'actual'), join(root, 'linked'), 'junction')
  checks.types = { ...types, artifact: { ...types.artifact, path: 'linked/types.log' } }
  const linked = finding(audit(), 'QA-25', 'types-invalid-artifact')
  assert.match(linked.message, /path is invalid or inaccessible/)
  assert.ok(!linked.message.includes(root))
})
