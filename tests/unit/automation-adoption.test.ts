import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import { adoptCommand } from '../../src/modules/automation/adopt.js'
import { auditCommand } from '../../src/modules/automation/audit/index.js'
import { CHECK_NAMES } from '../../src/modules/automation/audit/model.js'
import { initializeWorkspace } from '../../src/modules/automation/project/workspace.js'
import { standardsCommand } from '../../src/modules/automation/standards/index.js'
import { PROJECT } from '../../src/modules/automation/toolkit/release.js'

const specRoot = 'cypress/e2e'
const spec = specRoot + '/checkout/free-shipping.cy.js'
const rule = 'docs/shipping.md'
const runnerConfig = 'cypress.config.js'
const support = 'cypress/support/e2e.js'
const fixture = 'cypress/fixtures/checkout.json'
const identity = {
  project: 'store-e2e',
  product: 'store',
  profile: 'cypress',
  productVersion: '3.1',
  testRevision: 'suite-4',
}

function save(root: string, path: string, content: string | object) {
  const location = join(root, path)
  mkdirSync(dirname(location), { recursive: true })
  writeFileSync(location, typeof content === 'string' ? content : JSON.stringify(content))
}

function setup(t: TestContext) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'qa-adoption-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'qa')
  const source = join(base, 'existing')
  const workspace = join(base, 'copies')
  mkdirSync(root)
  initializeWorkspace(root, workspace)
  save(source, 'package.json', { scripts: { test: 'cypress run' } })
  save(source, 'README.md', '# Checkout\n\nRun `npm test`.\n')
  save(source, rule, '## Free shipping\n\nOrders of 200 have free shipping.\n')
  save(source, runnerConfig, 'module.exports = { e2e: {} }\n')
  save(source, support, '// Local checkout support\n')
  save(source, fixture, { total: 200 })
  writeSpec(source, spec)
  return {
    root,
    source,
    args: [workspace, source, identity.profile, identity.project, identity.product],
  }
}

function writeSpec(root: string, path: string, id = 'SHIP-01') {
  save(
    root,
    path,
    [
      '// Scope: Quote an order at the free shipping threshold',
      '// Limit: Shipping quote only',
      '// Source: "' + rule + '#free-shipping"',
      "describe('Checkout quote', () => {",
      "  it('Quotes free shipping at the threshold [" + id + "]', () => {",
      "    cy.request('/quote?total=200').its('body.shipping').should('eq', 0)",
      '  })',
      '})',
    ].join('\n'),
  )
}

function stage({ root, args }: ReturnType<typeof setup>) {
  const preview = adoptCommand(root, args)
  assert.equal(preview.status, 'preview')
  assert.equal(adoptCommand(root, [...args, preview.fingerprint]).status, 'staged')
  return preview
}

function ref(root: string, path: string) {
  return { path, sha256: digest(readFileSync(join(root, path))) }
}

function auditInputs(root: string, copy: string, path = spec) {
  const configs = [
    PROJECT,
    'package.json',
    runnerConfig,
    support,
    fixture,
    'tools/core/eslint.config.mjs',
    'tools/core/package.json',
    'tools/core/report.ts',
    'tools/manifest.json',
  ]
  const plan = {
    schema: 1,
    ...identity,
    specs: [ref(copy, path)],
    configs: configs.map((name) => ref(copy, name)),
    cases: [
      {
        id: 'SHIP-01',
        required: true,
        spec: path,
        source: { ...ref(copy, rule), anchor: 'free-shipping' },
      },
    ],
    exceptions: [],
  }
  const checks = Object.fromEntries(
    CHECK_NAMES.map((name) => {
      const artifact = 'logs/' + name + '.log'
      save(root, artifact, name + ': synthetic result\n')
      return [name, { exitCode: 0, artifact: ref(root, artifact) }]
    }),
  )
  const receipt = { schema: 1, ...identity, results: [{ id: 'SHIP-01', status: 'passed' }], checks }
  return { plan, receipt }
}

function audit(root: string, copy: string, { plan, receipt }: ReturnType<typeof auditInputs>) {
  save(root, 'plan.json', plan)
  save(root, 'receipt.json', { ...receipt, planSha256: ref(root, 'plan.json').sha256 })
  return auditCommand(root, [copy, 'plan.json', 'receipt.json'])
}

function expectBlocked(result: ReturnType<typeof audit>, code: string, file?: string) {
  assert.equal(result.status, 'blocked')
  assert.equal(result.summary.consistentPassRecords, 0)
  const finding = result.findings.find(
    (note) => note.code === code && (!file || note.file === file),
  )
  assert.ok(finding, JSON.stringify(result.findings))
  return finding
}

test('stages and audits the native Cypress JavaScript layout with its real configuration', async (t) => {
  const input = setup(t)
  const original = [spec, 'package.json', runnerConfig].map((path) => ref(input.source, path))
  const { copy } = stage(input)
  for (const value of original) {
    assert.deepEqual(ref(input.source, value.path), value)
    assert.deepEqual(ref(copy, value.path), value)
  }
  assert.equal(existsSync(join(input.source, PROJECT)), false)
  const staticResult = await standardsCommand(input.root, ['check', '--project', copy])
  assert.equal(staticResult.specRoot, specRoot)
  assert.equal(staticResult.summary.identifiedCases, 1)
  assert.equal(staticResult.status, 'review-pending', JSON.stringify(staticResult.findings))

  const result = audit(input.root, copy, auditInputs(input.root, copy))
  assert.equal(result.status, 'review-pending', JSON.stringify(result.findings))
  assert.equal(result.summary.consistentPassRecords, 1)
})

test('requires Cypress configuration, support, fixtures, execution controls and discovered cases', (t) => {
  const input = setup(t)
  const { copy } = stage(input)
  const manifests = auditInputs(input.root, copy)
  const missingFiles = [PROJECT, runnerConfig, support, fixture]
  manifests.plan.configs = manifests.plan.configs.filter(({ path }) => !missingFiles.includes(path))
  const missing = audit(input.root, copy, manifests)
  for (const path of missingFiles)
    assert.equal(expectBlocked(missing, 'missing-config', path).rule, 'QA-19')
  for (const path of [support, fixture]) {
    assert.equal(expectBlocked(missing, 'missing-auxiliary', path).rule, 'QA-19')
  }

  const staleAuxiliary = auditInputs(input.root, copy)
  save(copy, support, '// Changed checkout support\n')
  const stale = audit(input.root, copy, staleAuxiliary)
  assert.equal(expectBlocked(stale, 'auxiliary-hash-mismatch', support).rule, 'QA-19')
  assert.equal(expectBlocked(stale, 'config-hash-mismatch', support).rule, 'QA-25')

  const missingControl = auditInputs(input.root, copy)
  delete missingControl.receipt.checks.types
  expectBlocked(audit(input.root, copy, missingControl), 'invalid-receipt')

  writeSpec(copy, spec, 'SHIP-02')
  const undiscovered = audit(input.root, copy, auditInputs(input.root, copy))
  expectBlocked(undiscovered, 'undiscovered-planned-case', spec)
  expectBlocked(undiscovered, 'missing-case', spec)
})

test('binds an explicitly declared relative spec root for the same adopted suite in standards and audit', async (t) => {
  const input = setup(t)
  const customRoot = 'qa/flows'
  const customSpec = customRoot + '/checkout/free-shipping.cy.ts'
  rmSync(join(input.source, spec))
  writeSpec(input.source, customSpec)
  const { copy } = stage(input)
  expectBlocked(
    audit(input.root, copy, auditInputs(input.root, copy, customSpec)),
    'empty-inventory',
  )

  const marker = {
    schema: 1,
    name: identity.project,
    product: identity.product,
    profile: identity.profile,
    adoption: { specRoot: customRoot },
  }
  save(copy, PROJECT, marker)
  const standards = await standardsCommand(input.root, ['check', '--project', copy])
  assert.equal(standards.specRoot, customRoot)
  assert.equal(standards.summary.identifiedCases, 1)
  const manifests = auditInputs(input.root, copy, customSpec)
  const result = audit(input.root, copy, manifests)
  assert.equal(result.status, 'review-pending', JSON.stringify(result.findings))
  save(copy, PROJECT, JSON.stringify(marker) + '\n')
  expectBlocked(audit(input.root, copy, manifests), 'config-hash-mismatch', PROJECT)

  marker.adoption.specRoot = '../qa/flows'
  save(copy, PROJECT, marker)
  await assert.rejects(
    standardsCommand(input.root, ['check', '--project', copy]),
    /without traversal/,
  )
  expectBlocked(audit(input.root, copy, manifests), 'unreadable-project', PROJECT)
})

test('uses the Cypress tests fallback when the native root has no supported specs', async (t) => {
  const input = setup(t)
  const fallbackSpec = 'tests/checkout/free-shipping.cy.ts'
  rmSync(join(input.source, spec))
  writeSpec(input.source, fallbackSpec)
  const { copy } = stage(input)
  const standards = await standardsCommand(input.root, ['check', '--project', copy])
  assert.equal(standards.specRoot, 'tests')
  assert.equal(standards.summary.identifiedCases, 1)
})

for (const location of ['tools', 'tools/config', 'tools/core', 'tools/custom']) {
  test('reports a file at ' + location + ' as a preview conflict before creating the copy', (t) => {
    const input = setup(t)
    save(input.source, location, 'Reserved toolkit directory already occupied')
    const preview = adoptCommand(input.root, input.args)
    assert.equal(preview.status, 'blocked')
    assert.ok(preview.conflicts.includes(location))
    assert.equal(adoptCommand(input.root, [...input.args, preview.fingerprint]).status, 'blocked')
    assert.equal(existsSync(preview.copy), false)
  })
}
