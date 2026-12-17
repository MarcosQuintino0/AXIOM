import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test, type TestContext } from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import { auditCommand } from '../../src/modules/automation/audit/index.js'
import { projectCommand } from '../../src/modules/automation/project/index.js'

const rule = 'docs/frete.md'
const spec = 'tests/frete/gratuidade.spec.ts'
const optionalSpec = 'tests/frete/prazo.spec.ts'
const identity = {
  project: 'loja-api',
  product: 'loja',
  profile: 'api',
  productVersion: '2.4.1',
  testRevision: 'api-7',
}

function json(root: string, name: string, value: unknown) {
  const text = JSON.stringify(value)
  writeFileSync(join(root, name), text)
  return digest(text)
}

function reference(root: string, path: string) {
  return { path, sha256: digest(readFileSync(join(root, path))) }
}

function files(root: string, folder: string) {
  return readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== '.gitkeep')
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .sort()
}

function setup(context: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'qa-audit-')))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const project = join(root, 'suite')
  mkdirSync(join(project, 'tests', 'frete'), { recursive: true })
  mkdirSync(join(project, 'docs'))
  json(project, '.qa-automation-project.json', {
    schema: 1,
    name: identity.project,
    product: identity.product,
    profile: identity.profile,
  })
  json(project, 'package.json', {
    scripts: { lint: 'eslint .', typecheck: 'tsc --noEmit', test: 'playwright test' },
  })
  json(project, 'tsconfig.json', { compilerOptions: { strict: true } })
  writeFileSync(join(project, 'playwright.config.ts'), 'export default { forbidOnly: true }')
  writeFileSync(join(project, 'eslint.config.mjs'), 'export default []')
  writeFileSync(join(project, 'README.md'), '# Suíte de frete\n\nUse `npm test`.\n')
  writeFileSync(
    join(project, rule),
    '## Limite de gratuidade\n\nCompra de 200 reais tem frete zero.\n',
  )
  writeSpec(project, spec, 'FRETE-01')
  return { root, project }
}

function writeSpec(project: string, path: string, id: string, kind = '') {
  writeFileSync(
    join(project, path),
    `
 // Scope: Cotação no limite
 // Limit: Só consulta
 // Source: "${rule}#limite-de-gratuidade"
 import { test, expect } from '@playwright/test'
 test.describe('Cotação', () => {
   test${kind}('Confere o valor do frete [${id}]', async ({ request }) => {
     const quote = await request.get('/cotacao')
     expect((await quote.json()).shipping).toBe(0)
   })
 })
  `,
  )
}

function source(project: string) {
  return { ...reference(project, rule), anchor: 'limite-de-gratuidade' }
}

function manifests(root: string, project: string, optional = false) {
  const specs = files(project, 'tests').filter((path) => path.endsWith('.spec.ts'))
  const configFiles = ['package.json', 'tsconfig.json', 'eslint.config.mjs', 'playwright.config.ts']
  for (const folder of ['src', 'tools', 'tests']) {
    try {
      configFiles.push(...files(project, folder).filter((path) => !specs.includes(path)))
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error
    }
  }
  const plan = {
    schema: 1,
    ...identity,
    specs: specs.map((path) => reference(project, path)),
    documents: undefined as
      { kind: 'rule' | 'supplement'; path: string; sha256: string }[] | undefined,
    configs: configFiles.map((path) => reference(project, path)),
    cases: [{ id: 'FRETE-01', spec, required: true, source: source(project) }],
    exceptions: optional
      ? [
          {
            id: 'FRETE-02',
            owner: 'equipe QA',
            reason: 'Validação do prazo em manutenção',
            expiresOn: '9999-12-31',
          },
        ]
      : [],
  }
  const results = [{ id: 'FRETE-01', status: 'passed' }]
  if (optional) {
    plan.cases.push({
      id: 'FRETE-02',
      spec: optionalSpec,
      required: false,
      source: source(project),
    })
    results.push({ id: 'FRETE-02', status: 'skipped' })
  }
  const stages = ['configuration', 'types', 'lint', 'execution'] as const
  const checks = Object.fromEntries(
    stages.map((stage) => {
      const log = stage + '.log'
      writeFileSync(join(root, log), stage + ': exit 0\n')
      return [stage, { exitCode: 0, artifact: reference(root, log) }]
    }),
  )
  return { plan, receipt: { schema: 1, ...identity, checks, results } }
}

function run(root: string, project: string, { plan, receipt }: ReturnType<typeof manifests>) {
  const planSha256 = json(root, 'plan.json', plan)
  json(root, 'receipt.json', { ...receipt, planSha256 })
  return auditCommand(root, [project, 'plan.json', 'receipt.json'])
}

function blocked(result: ReturnType<typeof auditCommand>, ruleId: string, code: string) {
  assert.equal(result.status, 'blocked')
  assert.equal(result.controlsPassed, false)
  assert.equal(result.summary.consistentPassRecords, 0)
  assert.ok(
    result.findings.some((finding) => finding.rule === ruleId && finding.code === code),
    JSON.stringify(result.findings),
  )
}

test('audits a complete marked suite while keeping review pending', (context) => {
  const { root, project } = setup(context)
  const result = run(root, project, manifests(root, project))
  assert.equal(result.status, 'review-pending', JSON.stringify(result.findings))
  assert.equal(result.controlsPassed, true)
  assert.deepEqual(result.summary, {
    reportedPassed: 1,
    consistentPassRecords: 1,
    exceptedSkips: 0,
  })
  assert.ok(result.pendingReviews.some(({ rules }) => rules.includes('QA-09')))
})

test('compares every spec, case, hash and exact product identity', (context) => {
  const { root, project } = setup(context)
  const input = manifests(root, project)
  input.plan.product = 'unrelated'
  input.receipt.productVersion = '2.4.2'
  writeSpec(project, optionalSpec, 'FRETE-02')
  const first = input.plan.specs[0]
  assert.ok(first)
  first.sha256 = 'f'.repeat(64)
  input.plan.specs.push({ ...first, path: 'tests/frete/removed.spec.ts' })
  const result = run(root, project, input)
  for (const code of [
    'project-identity-mismatch',
    'spec-hash-mismatch',
    'extra-spec',
    'missing-spec',
  ]) {
    blocked(result, 'QA-19', code)
  }
  blocked(result, 'QA-13', 'missing-case')
  blocked(result, 'QA-20', 'receipt-identity-mismatch')
})

test('rejects a fenced pseudo-anchor and a real source the spec does not link', (context) => {
  const { root, project } = setup(context)
  writeFileSync(join(project, rule), '~~~md\n## Limite de gratuidade\n~~~\n')
  const input = manifests(root, project)
  blocked(run(root, project, input), 'QA-22', 'invalid-rule-source')
  writeFileSync(join(project, rule), '## Frete atualizado\nCompra de 200 reais tem frete zero.')
  const planned = input.plan.cases[0]
  assert.ok(planned)
  planned.source = { ...reference(project, rule), anchor: 'frete-atualizado' }
  blocked(run(root, project, input), 'QA-22', 'unlinked-rule-source')
})

test('requires distinct current artifacts and passing terminal outcomes', (context) => {
  const { root, project } = setup(context)
  const input = manifests(root, project)
  writeFileSync(join(root, 'types.log'), 'changed after receipt')
  for (const check of Object.values(input.receipt.checks)) check.exitCode = 1
  input.receipt.results = [
    { id: 'FRETE-01', status: 'failed' },
    { id: 'absent', status: 'passed' },
  ]
  const result = run(root, project, input)
  for (const code of [
    'types-invalid-artifact',
    'configuration-failed',
    'execution-failed',
    'failed-case',
  ]) {
    blocked(result, 'QA-25', code)
  }
  blocked(result, 'QA-13', 'extra-or-duplicate-result')
})

test('allows an explicit optional skip without credit and blocks invalid or mandatory exceptions', (context) => {
  const { root, project } = setup(context)
  writeSpec(project, optionalSpec, 'FRETE-02', '.skip')
  const input = manifests(root, project, true)
  const result = run(root, project, input)
  assert.equal(result.status, 'review-pending', JSON.stringify(result.findings))
  assert.deepEqual(result.summary, {
    reportedPassed: 1,
    consistentPassRecords: 1,
    exceptedSkips: 1,
  })
  const exception = input.plan.exceptions[0]
  assert.ok(exception)
  exception.expiresOn = '2024-02-30'
  blocked(run(root, project, input), 'QA-29', 'exception-invalid-date')
  exception.id = 'FRETE-01'
  exception.expiresOn = '9999-12-31'
  blocked(run(root, project, input), 'QA-29', 'invalid-exception')
  const first = input.receipt.results[0]
  assert.ok(first)
  first.status = 'skipped'
  blocked(run(root, project, input), 'QA-14', 'unapproved-skip')
})

test('rejects unscoped exclusions and runs the same focused case standards as the standalone check', (context) => {
  const { root, project } = setup(context)
  writeSpec(project, spec, 'FRETE-01', '.only')
  const original = readFileSync(join(project, spec), 'utf8')
  writeFileSync(join(project, spec), original.replace('test.describe(', 'test.describe.skip('))
  const result = run(root, project, manifests(root, project))
  blocked(result, 'QA-14', 'unscoped-static-skip')
  blocked(result, 'QA-13', 'focused-test')
})

test('rejects links in the suite and refuses the QA-relative escape', (context) => {
  const { root, project } = setup(context)
  const input = manifests(root, project)
  const outside = join(root, 'separate-docs')
  renameSync(join(project, 'docs'), outside)
  symlinkSync(outside, join(project, 'docs'), 'junction')
  blocked(run(root, project, input), 'QA-22', 'invalid-rule-source')
  assert.throws(() => auditCommand(root, [project, '../plan.json', 'receipt.json']), /confined/)
})

test('accepts the actual API generator output and binds its generated helper files', (context) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'qa-audit-generated-')))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const qaRoot = join(root, 'qa')
  const workspace = join(root, 'workspace')
  mkdirSync(qaRoot)
  projectCommand(qaRoot, ['init', workspace])
  projectCommand(qaRoot, ['create', workspace, 'api', identity.project, identity.product])
  json(qaRoot, 'facts.json', {
    id: 'FRETE-01',
    product: identity.product,
    criterion: 'frete',
    revision: '1',
    layer: 'backend',
    subject: 'shipping',
    authorization: 'lab',
    feasibility: 'repeatable',
    value: 'recurring',
    sources: [
      {
        kind: 'requirement',
        ref: rule + '#limite-de-gratuidade',
        revision: '1',
        status: 'approved',
        reviewer: 'qa',
        expected: 0,
      },
    ],
  })
  json(qaRoot, 'script.json', {
    domain: 'frete',
    behavior: 'gratuidade',
    title: 'Confere frete gratuito',
    suite: 'Cotação',
    scope: 'Cotação de pedidos no limite',
    limit: 'Consulta somente',
    request: { method: 'GET', path: '/cotacao', status: 200 },
  })
  const generated = projectCommand(qaRoot, [
    'generate',
    workspace,
    identity.project,
    'facts.json',
    'script.json',
  ])
  assert.ok('path' in generated && generated.path && 'helper' in generated && generated.helper)
  const project = join(workspace, identity.project)
  mkdirSync(join(project, 'docs'))
  writeFileSync(join(project, rule), '## Limite de gratuidade\n\nFrete zero no limite.\n')
  const input = manifests(qaRoot, project)
  const valid = run(qaRoot, project, input)
  assert.equal(valid.status, 'review-pending', JSON.stringify(valid.findings))
  writeFileSync(generated.helper, 'export const changed = true')
  blocked(run(qaRoot, project, input), 'QA-25', 'config-hash-mismatch')
})

test('accepts a real explicit Markdown anchor and rejects reuse after the plan bytes change', (context) => {
  const { root, project } = setup(context)
  writeFileSync(
    join(project, rule),
    '<a id="limite-de-gratuidade"></a>\n\nCompra de 200 reais tem frete zero.\n',
  )
  const result = run(root, project, manifests(root, project))
  assert.equal(result.status, 'review-pending', JSON.stringify(result.findings))
  const path = join(root, 'plan.json')
  writeFileSync(path, readFileSync(path, 'utf8') + '\n')
  blocked(
    auditCommand(root, [project, 'plan.json', 'receipt.json']),
    'QA-19',
    'receipt-plan-hash-mismatch',
  )
})

test('identifies a planned case and terminal result missing from discovery with QA-13', (context) => {
  const { root, project } = setup(context)
  const input = manifests(root, project)
  const first = input.plan.cases[0]
  assert.ok(first)
  first.id = 'FRETE-99'
  input.receipt.results = []
  const result = run(root, project, input)
  blocked(result, 'QA-13', 'undiscovered-planned-case')
  blocked(result, 'QA-13', 'missing-result')
})

test('requires an exact inventory of independent documents inside source folders', (context) => {
  const { root, project } = setup(context)
  const input = manifests(root, project)
  mkdirSync(join(project, 'docs', 'examples'))
  const path = 'docs/examples/quote.txt'
  writeFileSync(join(project, path), 'A cotação de referência tem frete zero.')
  const missing = run(root, project, input)
  blocked(missing, 'QA-19', 'missing-document')
  assert.ok(missing.findings.some((finding) => finding.file === path))

  const supplement = reference(project, path)
  input.plan.specs.push(supplement)
  const incompatible = run(root, project, input)
  blocked(incompatible, 'QA-19', 'incompatible-document-kind')
  assert.ok(
    !incompatible.findings.some(({ code, file }) => code === 'missing-document' && file === path),
  )

  input.plan.specs.pop()
  input.plan.documents = [{ ...supplement, kind: 'supplement' }]
  const complete = run(root, project, input)
  assert.equal(complete.status, 'review-pending', JSON.stringify(complete.findings))

  writeFileSync(join(project, path), 'O documento complementar mudou.')
  blocked(run(root, project, input), 'QA-19', 'document-hash-mismatch')
})

test('distinguishes a changed rule hash from a missing anchor or source', (context) => {
  const { root, project } = setup(context)
  const input = manifests(root, project)
  writeFileSync(join(project, rule), '## Limite de gratuidade\n\nA regra mudou.\n')
  const stale = run(root, project, input)
  blocked(stale, 'QA-19', 'document-hash-mismatch')
  assert.ok(stale.findings.every(({ rule }) => rule !== 'QA-22'))

  renameSync(join(project, rule), join(root, 'outside.md'))
  const absent = run(root, project, input)
  blocked(absent, 'QA-22', 'invalid-rule-source')
  assert.ok(absent.findings.every(({ code }) => code !== 'document-hash-mismatch'))
})

test('rejects a normative source explicitly inventoried as a supplement', (context) => {
  const { root, project } = setup(context)
  const input = manifests(root, project)
  input.plan.documents = [{ ...reference(project, rule), kind: 'supplement' }]
  blocked(run(root, project, input), 'QA-19', 'incompatible-document-kind')
})

test('lists each mismatched receipt field separately from the exact plan hash', (context) => {
  const { root, project } = setup(context)
  const input = manifests(root, project)
  input.receipt.project = 'other-suite'
  input.receipt.product = 'other-product'
  input.receipt.profile = 'cypress'
  input.receipt.productVersion = '3.0'
  input.receipt.testRevision = 'other-test'
  const result = run(root, project, input)
  blocked(result, 'QA-20', 'receipt-identity-mismatch')
  const message = result.findings.find(({ rule }) => rule === 'QA-20')?.message
  assert.match(message ?? '', /project, product, profile, productVersion, testRevision$/)
  assert.ok(result.findings.every(({ code }) => code !== 'receipt-plan-hash-mismatch'))
})

test('reports expired, missing and malformed skip exceptions under QA-29', (context) => {
  const { root, project } = setup(context)
  writeSpec(project, optionalSpec, 'FRETE-02', '.skip')
  const input = manifests(root, project, true)
  const exception = input.plan.exceptions[0]
  assert.ok(exception)
  exception.expiresOn = '2001-01-01'
  blocked(run(root, project, input), 'QA-29', 'exception-expired')
  exception.expiresOn = '9999-02-29'
  blocked(run(root, project, input), 'QA-29', 'exception-invalid-date')

  const { owner, reason, ...remaining } = exception
  json(root, 'plan.json', {
    ...input.plan,
    exceptions: [{ ...remaining, expiresOn: '9999-12-31', reason }],
  })
  blocked(
    auditCommand(root, [project, 'plan.json', 'receipt.json']),
    'QA-29',
    'exception-missing-owner',
  )
  json(root, 'plan.json', {
    ...input.plan,
    exceptions: [{ ...remaining, expiresOn: '9999-12-31', owner }],
  })
  blocked(
    auditCommand(root, [project, 'plan.json', 'receipt.json']),
    'QA-29',
    'exception-missing-reason',
  )
})

test('reports an unknown outcome and a skip transcribed as passed under their own rules', (context) => {
  const { root, project } = setup(context)
  writeSpec(project, optionalSpec, 'FRETE-02', '.skip')
  const input = manifests(root, project, true)
  const optional = input.receipt.results[1]
  assert.ok(optional)
  optional.status = 'unexpected'
  blocked(run(root, project, input), 'QA-13', 'unknown-result-status')
  optional.status = 'passed'
  const contradiction = run(root, project, input)
  blocked(contradiction, 'QA-14', 'static-skip-result-mismatch')
  assert.ok(contradiction.findings.every(({ code }) => code !== 'unapproved-skip'))
})

test('audit refuses conflicting test outcomes even when the last status would pass', (context) => {
  const { root, project } = setup(context)
  const { plan, receipt } = manifests(root, project)
  const planSha256 = json(root, 'plan.json', plan)
  const conflict = JSON.stringify({ ...receipt, planSha256 }).replace(
    '"status":"passed"',
    '"status":"failed","st\\u0061tus":"passed"',
  )
  writeFileSync(join(root, 'receipt.json'), conflict)
  blocked(auditCommand(root, [project, 'plan.json', 'receipt.json']), 'QA-25', 'invalid-receipt')
})

test('audit refuses two required flags even with a receipt for the exact plan bytes', (context) => {
  const { root, project } = setup(context)
  const { plan, receipt } = manifests(root, project)
  const conflict = JSON.stringify(plan).replace(
    '"required":true',
    '"required":false,"required":true',
  )
  writeFileSync(join(root, 'plan.json'), conflict)
  json(root, 'receipt.json', { ...receipt, planSha256: digest(conflict) })
  blocked(auditCommand(root, [project, 'plan.json', 'receipt.json']), 'QA-19', 'invalid-plan')
})
