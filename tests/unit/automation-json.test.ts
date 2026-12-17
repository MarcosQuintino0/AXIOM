import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { automationCommand } from '../../src/modules/automation/index.js'
import { strictJson } from '../../src/modules/automation/json.js'
import { deliveryIdentity } from '../../src/modules/automation/link.js'

const repeatedField = { name: 'SyntaxError', message: 'Repeated automation JSON field' }
const invalidJson = { name: 'SyntaxError', message: 'Invalid automation JSON' }
const emptySuite = ['.gitkeep']
const facts = {
  id: 'QUOTE-1',
  product: 'store',
  criterion: 'shipping-quote',
  revision: '1',
  layer: 'backend',
  subject: 'cost',
  authorization: 'lab',
  feasibility: 'repeatable',
  value: 'recurring',
  sources: [
    {
      kind: 'contract',
      ref: 'docs/shipping.md',
      revision: '1',
      status: 'approved',
      reviewer: 'Business owner',
      expected: 2,
    },
  ],
  observed: 2,
}
const delivery = deliveryIdentity({
  organization: 'qa',
  product: facts.product,
  version: 'reference',
  environment: 'lab',
  profile: 'standard',
  components: { api: '1' },
})
const script = {
  domain: 'shipping',
  behavior: 'quote',
  title: 'Calculates shipping for two items',
  suite: 'Shipping',
  scope: 'Synthetic order',
  limit: 'Quoted price',
  request: {
    method: 'POST',
    path: '/shipping/quote',
    status: 200,
    data: {
      items: [{ id: 'one' }, { id: 'two' }],
      note: 'São Paulo: "quote" \\ { } [ ] \t\n',
    },
  },
}

function fixture(context: TestContext) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'qa-automation-json-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'inputs')
  mkdirSync(root)
  const workspace = join(base, 'suites')
  const project = 'shipping-api'
  const results = join(workspace, project, 'tests')
  const run = (...args: string[]) => automationCommand(root, args)
  const write = (file: string, text: string) => writeFileSync(join(root, file), text)
  const preview = () => run('project', 'preview', workspace, project, 'facts.json', 'script.json')
  const generate = () =>
    run('project', 'generate', workspace, project, 'facts.json', 'script.json', 'control.json')
  write('facts.json', JSON.stringify(facts))
  write('script.json', JSON.stringify(script))
  return { run, write, workspace, project, results, preview, generate }
}

async function createControlledProject(files: ReturnType<typeof fixture>) {
  const { run, workspace, project } = files
  await run('project', 'init', workspace)
  await run('project', 'create', workspace, 'api', project, facts.product, delivery.token)
}

test('decide rejects repeated observations, gaps and escaped names in nested sources', async (context) => {
  const { run, write } = fixture(context)
  const source = JSON.stringify(facts)
  const ambiguousFacts = [
    source.replace('"observed":2', '"observed":3,"observed":2'),
    source.replace('"observed":2', '"gaps":["observation"],"gaps":[],"observed":2'),
    source.replace('"expected":2', String.raw`"expected":3,"\u0065xpected":2`),
  ]
  for (const input of ambiguousFacts) {
    write('facts.json', input)
    await assert.rejects(run('decide', 'facts.json'), repeatedField)
  }
  write('facts.json', source)
  assert.partialDeepStrictEqual(await run('decide', 'facts.json'), { decision: 'automate' })
})

test('preview and generate reject ambiguous facts and nested script fields before writing', async (context) => {
  const files = fixture(context)
  const { write, preview, generate, results } = files
  const source = JSON.stringify(facts)
  const operations = JSON.stringify(script)
  await createControlledProject(files)
  write('facts.json', source.replace('"observed":2', '"observed":3,"observed":2'))
  await assert.rejects(preview(), repeatedField)
  await assert.rejects(generate(), repeatedField)

  write('facts.json', source)
  write('script.json', operations.replace('"status":200', '"status":409,"status":200'))
  await assert.rejects(preview(), repeatedField)
  await assert.rejects(generate(), repeatedField)
  assert.deepEqual(readdirSync(results), emptySuite)
})

test('unambiguous captures permit generation with reused names in separate objects and escaped text', async (context) => {
  const files = fixture(context)
  const { project, write, preview, generate, results } = files
  await createControlledProject(files)
  const previewResult = await preview()
  assert.ok(previewResult && typeof previewResult === 'object' && 'scenarioToken' in previewResult)
  assert.partialDeepStrictEqual(previewResult, {
    probe: { operation: { request: script.request } },
  })
  const scope = {
    organization: delivery.delivery.organization,
    environment: delivery.delivery.environment,
    product: facts.product,
    project,
    profile: 'api',
    testRevision: previewResult.scenarioToken,
  }
  const attempt = { caseId: facts.id, run: 'measure-1', repeat: 0, retry: 0 }
  const trace = {
    scope,
    delivery: delivery.token,
    attempt,
    events: [
      {
        kind: 'observation',
        sequence: 1,
        subject: { stage: 'api', target: 'response', field: facts.subject },
        value: 2,
      },
    ],
    terminal: { kind: 'passed' },
  }
  const capture = JSON.stringify({
    scope,
    delivery: delivery.token,
    expected: [attempt],
    traces: [trace],
  })
  write('control.json', capture.replace('"value":2', '"value":3,"value":2'))
  await assert.rejects(generate(), repeatedField)
  assert.deepEqual(readdirSync(results), emptySuite)

  write('control.json', capture)
  assert.partialDeepStrictEqual(await generate(), { decision: 'automate', draft: true })
})

test('syntax errors use a fixed message at each automation input', async (context) => {
  const files = fixture(context)
  const { run, write, preview, generate } = files
  await createControlledProject(files)
  const malformed = '{"observed":unquoted-synthetic-value}'
  write('facts.json', malformed)
  await assert.rejects(run('decide', 'facts.json'), invalidJson)
  await assert.rejects(preview(), invalidJson)
  write('facts.json', JSON.stringify(facts))
  write('script.json', malformed)
  await assert.rejects(preview(), invalidJson)
  write('script.json', JSON.stringify(script))
  write('control.json', malformed)
  await assert.rejects(generate(), invalidJson)
})

test('the duplicate detection walks deep objects and arrays without recursion', () => {
  const prefix = '{"entries":['.repeat(15_000)
  const suffix = ']}'.repeat(15_000)
  assert.doesNotThrow(() => strictJson(prefix + '{"item":1}' + suffix))
  assert.throws(() => strictJson(prefix + '{"item":1,"item":2}' + suffix), repeatedField)
})
