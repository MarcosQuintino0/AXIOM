import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

const entry = fileURLToPath(new URL('../../src/cli.ts', import.meta.url))
const checkout = fileURLToPath(new URL('../../', import.meta.url))
const delivery = 'qa1-' + 'a'.repeat(64)
const calculatedQuote = 'calculated-shipping-amount'
const priorQuote = 'original-shipping-amount'
const differentQuote = 'different-shipping-amount'
const independentRationale = 'Rechecked the approved formula using the same input.'
const correctionRationale = 'Identified and corrected the omitted rate.'
const rule = {
  kind: 'contract',
  ref: 'docs/shipping.md#quote',
  revision: '7',
  status: 'approved',
  reviewer: 'contract-owner',
  expected: calculatedQuote,
  expectedOrigin: 'derived',
}
const facts = {
  id: 'QUOTE-07',
  product: 'store',
  criterion: 'quote-total',
  revision: rule.revision,
  layer: 'backend',
  subject: 'shipping.cost',
  authorization: 'lab',
  feasibility: 'repeatable',
  value: 'recurring',
  sources: [rule],
}
const script = {
  domain: 'shipping',
  behavior: 'calculate-quote',
  suite: 'Shipping quotes',
  title: 'Calculates shipping for a registered order',
  scope: 'Returns the quote for the synthetic cart',
  limit: 'Covers one request for the calculation',
  request: { method: 'GET', path: '/shipping/quote', status: 200 },
}

function hash(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

function cliFixture(context: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'qa-project-cli-correction-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'qa')
  const workspace = join(base, 'automation')
  const projectName = 'reviewed-quotes'
  const project = join(workspace, projectName)
  mkdirSync(root)
  const run = (...args: string[]) =>
    spawnSync(
      process.execPath,
      ['--import', 'tsx', entry, '--root', root, 'automation', 'project', ...args],
      { cwd: checkout, encoding: 'utf8', timeout: 15000 },
    )
  const output = <T = unknown>(...args: string[]): T => {
    const result = run(...args)
    assert.equal(result.status, 0, result.stderr || result.error?.message)
    return JSON.parse(result.stdout)
  }
  const save = (name: string, value: unknown) =>
    writeFileSync(join(root, name), JSON.stringify(value))
  output('init', workspace)
  output('create', workspace, 'api', projectName, facts.product, delivery, 'reviewed')
  save('facts.json', facts)
  save('script.json', script)
  const args = [workspace, projectName, 'facts.json', 'script.json']
  const emit = ['generate', ...args, 'batch.json']
  return { output, run, save, args, emit, project }
}

function documents(scenarioToken: string) {
  const acceptance = Buffer.from(
    JSON.stringify(
      {
        schema: 1,
        scenarioToken,
        source: rule.ref,
        revision: rule.revision,
        reviewer: 'business-owner',
        expected: priorQuote,
      },
      null,
      2,
    ) + '\r\n',
  )
  const correction = Buffer.from(
    JSON.stringify({
      schema: 1,
      scenarioToken,
      acceptanceHash: hash(acceptance),
      source: rule.ref,
      revision: rule.revision,
      independent: {
        reviewer: 'independent-owner',
        expected: calculatedQuote,
        rationale: independentRationale,
      },
      correction: {
        reviewer: 'business-owner',
        expected: calculatedQuote,
        rationale: correctionRationale,
      },
    }) + '\n',
  )
  return { acceptance, correction }
}

test('the project CLI generates only after a valid correction and matching control evidence', (context) => {
  const { output, run, save, args, emit, project } = cliFixture(context)
  const view = output<{
    decision: string
    scenarioToken: string
    probe: {
      caseId: string
      subject: unknown
      product: string
      project: string
      profile: string
    }
  }>('preview', ...args)
  assert.equal(view.decision, 'preview')
  const {
    scenarioToken,
    probe: { caseId, subject, product, project: projectName, profile },
  } = view
  const attempt = { caseId, run: 'control', repeat: 0, retry: 0 }
  const scope = {
    organization: 'qa',
    environment: 'lab',
    product,
    project: projectName,
    profile,
    testRevision: scenarioToken,
  }
  const capture = (value: string, target = product) => {
    const captured = { ...scope, product: target }
    const events = [{ kind: 'observation', sequence: 1, subject, value }]
    save('batch.json', {
      scope: captured,
      delivery,
      expected: [attempt],
      traces: [{ scope: captured, attempt, delivery, events, terminal: { kind: 'passed' } }],
    })
  }
  const directory = join(project, 'docs', 'acceptance')
  const acceptanceFile = join(directory, scenarioToken + '.json')
  const correctionFile = join(directory, scenarioToken + '.correction.json')
  mkdirSync(directory, { recursive: true })
  const { acceptance, correction } = documents(scenarioToken)
  writeFileSync(acceptanceFile, acceptance)

  capture(calculatedQuote)
  assert.partialDeepStrictEqual(output(...emit), {
    decision: 'clarify',
    reason: 'acceptance-disagrees',
  })
  writeFileSync(correctionFile, correction)

  capture(calculatedQuote, 'other-store')
  assert.partialDeepStrictEqual(output(...emit), {
    decision: 'blocked',
    reason: 'control-scenario-mismatch',
  })

  capture(differentQuote)
  assert.partialDeepStrictEqual(output(...emit), {
    decision: 'investigate',
    reason: 'control-contradicts-rule',
  })

  capture(calculatedQuote)
  save('facts.json', { ...facts, product: 'other-store' })
  const wrongProduct = run(...emit)
  assert.equal(wrongProduct.status, 1, wrongProduct.stderr || wrongProduct.error?.message)
  assert.equal(wrongProduct.stdout, '')
  assert.deepEqual(JSON.parse(wrongProduct.stderr), {
    error: 'Approved facts belong to a different product',
  })

  save('facts.json', {
    ...facts,
    sources: [rule, { ...rule, ref: 'docs/revised-quote.md', expected: priorQuote }],
  })
  assert.partialDeepStrictEqual(output(...emit), {
    decision: 'clarify',
    reason: 'conflicting-expectations',
  })
  assert.deepEqual(readdirSync(join(project, 'tests')), ['.gitkeep'])

  save('facts.json', facts)
  const generated = output<{ path: string }>(...emit)
  assert.partialDeepStrictEqual(generated, {
    decision: 'automate',
    draft: true,
    control: {
      reason: 'control-matches-rule',
      scenarioToken,
      controlToken: delivery,
      acceptanceHash: hash(acceptance),
      correctionHash: hash(correction),
    },
  })
  for (const privateText of [
    priorQuote,
    calculatedQuote,
    differentQuote,
    independentRationale,
    correctionRationale,
  ]) {
    assert.equal(JSON.stringify(generated).includes(privateText), false)
  }
  const source = readFileSync(generated.path, 'utf8')
  assert.ok(source.includes(calculatedQuote))
  assert.ok(!source.includes(priorQuote))
  assert.deepEqual(readFileSync(acceptanceFile), acceptance)
  assert.deepEqual(readFileSync(correctionFile), correction)
})
