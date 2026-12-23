import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { gateOracle, oracleCommand } from '../../src/modules/automation/oracle/index.js'

type Item = Record<string, unknown>

const SPEC =
  "import { test } from '@playwright/test'\n" +
  "import { total } from '../src/total.ts'\n" +
  "test('total is rounded [P-01]', async () => total)\n"
const HELPER = 'export const total = 1\n'
const RULE = 'Total is rounded.\n'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const subject = { stage: 'api', target: 'response', field: 'total' } as const

const FILES = [
  { path: 'tests/total.spec.ts', sha256: hash(SPEC), role: 'spec' },
  { path: 'src/total.ts', sha256: hash(HELPER), role: 'helper' },
  { path: 'contract.md', sha256: hash(RULE), role: 'rule' },
]
const LOADED = FILES.slice(0, 2).map(({ path, sha256 }) => ({ path, sha256 }))
const COMPARISON = { assertion: 'A1', subject, matcher: 'equals' }

const assertion: Item = {
  id: 'A1',
  criterion: 'P-04',
  case: 'P-01',
  spec: 'tests/total.spec.ts',
  rule: { id: 'P-04', revision: '1' },
  expectation: 'total',
  target: 'body.total',
  purpose: 'acceptance',
  origin: 'approved-rule',
  comparison: { operator: 'equals' },
  expected: 10,
}

const rule: Item = {
  id: 'P-04',
  revision: '1',
  status: 'approved',
  approvedBy: 'owner',
  source: { reference: 'Price contract' },
  expectations: [{ id: 'total', target: 'body.total', outcome: { equals: 10 } }],
}

const execution = {
  scope: {
    organization: 'qa',
    product: 'store',
    environment: 'local',
    project: 'prices',
    profile: 'api',
    testRevision: 't1',
  },
  binding: 'B1',
  testRevision: 't1',
  run: '1',
  caseId: 'P-01',
  project: 'prices',
  delivery: 'd1',
  attempt: { run: 'r1', repeat: 0, retry: 0 },
  effect: { subject, expected: 10 },
  observations: [{ subject, value: 10 }],
}

const reading: Item = {
  criterion: 'total',
  subject,
  expected: 10,
  actual: 10,
  outcome: 'match',
}

interface Capture {
  environment?: string
  readings?: Item[]
  run?: string
  delivery?: string
  testRevision?: string
  retry?: number
  status?: string
}

function capture({ readings = [reading], retry = 0, status = 'passed', ...change }: Capture = {}) {
  const { run = 'r1', delivery = 'd1', testRevision = 't1' } = change
  const identity = { caseId: 'P-01', retry, repeat: 0 }
  const packet = { nativeId: 'n1', ...identity, readings, phases: [] }
  const scope = { organization: 'qa', product: 'store', environment: change.environment ?? 'local' }
  return {
    schema: 1,
    scope: { ...scope, project: 'prices', profile: 'api', testRevision },
    delivery,
    run,
    status: 'passed',
    globalError: false,
    attempts: [
      {
        id: 'n1',
        project: '',
        ...identity,
        status,
        expectedStatus: 'passed',
        errorCount: 0,
        assertionToken: null,
        lifecycleError: false,
        packets: [JSON.stringify(packet)],
      },
    ],
  }
}

function executed(change: Item = {}) {
  const identity = { project: 'prices', testRevision: 't1', delivery: 'd1', run: 'r1' }
  return { schema: 1, ...identity, complete: true, files: LOADED, ...change }
}

interface Scenario {
  pins?: Item | undefined
  assertion?: Item
  rule?: Item
  subject?: Item
  captures?: unknown[]
  lists?: unknown[]
  run?: Item
}

const pins = { files: FILES, comparisons: [COMPARISON] }

function setup(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-oracle-links-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const save = (name: string, value: unknown) => {
    const file = join(root, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
    return name
  }
  const restore = () => {
    save('suite/tests/total.spec.ts', SPEC)
    save('suite/src/total.ts', HELPER)
    save('contract.md', RULE)
  }
  restore()

  async function seal(scenario: Scenario) {
    const { captures = [capture()], lists = [executed()] } = scenario
    const names = (prefix: string, items: unknown[]) =>
      items.map((item, index) => save(prefix + index + '.json', item))
    const captureNames = names('capture', captures)
    const listNames = names('executed', lists)
    save('request.json', {
      schema: 1,
      project: 'suite',
      profile: 'playwright',
      manifest: 'manifest.json',
      authority: 'authority.json',
      reviews: 'reviews.json',
      ...(captureNames.length && { captures: captureNames }),
      ...(listNames.length && { executedFiles: listNames }),
    })
    const declared = scenario.assertion ?? assertion
    save('manifest.json', { schema: 1, author: 'author', assertions: [declared] })
    save('authority.json', { schema: 1, rules: [scenario.rule ?? rule] })
    const digests = (await oracleCommand(root, ['digest', 'request.json'])) as {
      assertions: { digest: string }[]
    }
    save('reviews.json', {
      schema: 1,
      reviews: [
        {
          assertion: 'A1',
          reviewer: 'reviewer',
          decision: 'approve',
          digest: digests.assertions[0]?.digest,
          reason: 'Matches the contract',
          execution: {
            project: 'prices',
            testRevision: 't1',
            subject: scenario.subject ?? subject,
          },
        },
      ],
      initial: { reviewer: 'reviewer', reason: 'First set' },
      ...(scenario.pins && { pins: scenario.pins }),
    })
    const sealed = (await oracleCommand(root, ['seal', 'request.json'])) as { seal: string }
    return sealed.seal
  }

  async function gate(scenario: Scenario, key?: string) {
    const required = [{ id: 'P-04', binding: 'B1', testRevision: 't1', runs: ['1'] }]
    const executions = [{ ...execution, ...scenario.run }] as (typeof execution)[]
    const given = key ?? (await seal(scenario))
    return gateOracle(root, 'request.json', given, { required, executions })
  }

  const codes = async (scenario: Scenario) =>
    (await gate(scenario)).findings
      .filter((item) => item.severity === 'blocker')
      .map((item) => item.code)

  return { root, save, restore, seal, gate, codes }
}

test('links reviewed files and comparisons to the executed run', async (context) => {
  const report = await setup(context).gate({ pins })
  assert.equal(report.passed, true)
  assert.deepEqual(report.findings, [])
  assert.deepEqual(
    [report.link.files, report.link.comparisons, report.link.captures],
    ['linked', 'linked', 'not-linked'],
  )
  assert.deepEqual(report.link.limits, ['Capture reports are not fixed by the seal.'])
})

test('keeps the legacy verdict and states what is not linked', async (context) => {
  const space = setup(context)
  const report = await space.gate({ captures: [], lists: [] })
  assert.equal(report.passed, true)
  assert.equal(report.link.files, 'not-linked')
  assert.equal(report.link.limits.length, 3)
  const unused = await space.codes({})
  assert.deepEqual(unused, ['evidence-not-pinned', 'evidence-not-pinned'])
})

test('blocks files swapped, unreviewed, unexecuted or unknown', async (context) => {
  const space = setup(context)
  const [spec, helper] = LOADED
  assert.ok(spec && helper)
  const other = { path: helper.path, sha256: 'a'.repeat(64) }
  const extra = { path: 'src/extra.ts', sha256: hash('x') }
  const cases: [unknown[], string[]][] = [
    [[executed({ files: [spec, other] })], ['executed-file-differs']],
    [[executed({ files: [spec, helper, extra] })], ['unreviewed-file-executed']],
    [[executed({ files: [spec] })], ['reviewed-file-not-executed']],
    [[executed({ complete: false })], ['files-incomplete']],
    [[executed(), executed()], ['files-duplicated']],
    [[executed({ run: 'r2' })], ['files-missing', 'evidence-foreign']],
    [[executed(), executed({ delivery: 'd2' })], ['evidence-foreign']],
  ]
  for (const [lists, expected] of cases) {
    const found = await space.codes({ pins, lists })
    for (const code of expected) assert.ok(found.includes(code as (typeof found)[number]), code)
  }
  assert.deepEqual(await space.codes({ pins, lists: [] }), [
    'files-missing',
    'reviewed-file-not-executed',
    'reviewed-file-not-executed',
  ])
  await assert.rejects(
    space.gate({ pins, lists: [executed({ files: [spec, spec] })] }),
    /Repeated entry in executed files/,
  )
})

test('blocks a pinned file changed or removed after the review', async (context) => {
  const space = setup(context)
  const key = await space.seal({ pins })
  space.save('suite/src/total.ts', 'export const total = 2\n')
  const changed = await space.gate({ pins }, key)
  assert.equal(changed.passed, false)
  assert.ok(changed.findings.some((item) => item.code === 'reviewed-file-changed'))
  rmSync(join(space.root, 'contract.md'))
  const removed = await space.gate({ pins }, key)
  assert.ok(removed.findings.some((item) => item.code === 'reviewed-file-unavailable'))
})

test('blocks pins edited after sealing', async (context) => {
  const space = setup(context)
  const key = await space.seal({ pins })
  await space.seal({ pins: { files: FILES } })
  const report = await space.gate({ pins }, key)
  assert.equal(report.passed, false)
  assert.ok(report.findings.some((item) => item.code === 'seal-mismatch'))
})

test('blocks omitted, moved, weakened, duplicated or foreign comparisons', async (context) => {
  const space = setup(context)
  const moved = { ...reading, subject: { ...subject, stage: 'persistence' } }
  const otherField = { ...reading, subject: { ...subject, field: 'tax' } }
  const weaker = { ...reading, expected: 9, actual: 9 }
  const cases: [Capture, string][] = [
    [{ readings: [otherField] }, 'comparison-omitted'],
    [{ readings: [moved] }, 'comparison-moved'],
    [{ readings: [weaker] }, 'comparison-weakened'],
    [{ readings: [reading, reading] }, 'comparison-duplicated'],
    [{ environment: 'unrelated' }, 'capture-missing'],
    [{ run: 'r2' }, 'capture-missing'],
    [{ delivery: 'd2' }, 'capture-missing'],
    [{ testRevision: 't0' }, 'capture-missing'],
    [{ retry: 1 }, 'capture-missing'],
    [{ status: 'timedOut' }, 'capture-not-passed'],
  ]
  for (const [change, code] of cases) {
    const found = await space.codes({ pins, captures: [capture(change)] })
    assert.ok(found.includes(code as (typeof found)[number]), code + ': ' + found.join())
  }
  const twice = await space.codes({ pins, captures: [capture(), capture()] })
  assert.deepEqual(twice, ['capture-duplicated'])
  const unknown = { files: FILES, comparisons: [{ ...COMPARISON, assertion: 'A9' }] }
  assert.deepEqual(await space.codes({ pins: unknown }), ['pinned-assertion-unreviewed'])
  const unproven = await space.codes({ pins, run: { delivery: undefined, attempt: undefined } })
  assert.ok(unproven.includes('capture-missing') && unproven.includes('files-missing'))
})

test('fixes capture reports when the seal pins them', async (context) => {
  const space = setup(context)
  const body = JSON.stringify(capture())
  const captured = { ...pins, captures: [{ path: 'capture0.json', sha256: hash(body) }] }
  assert.equal((await space.gate({ pins: captured })).passed, true)
  const wrong = { ...pins, captures: [{ path: 'capture0.json', sha256: 'b'.repeat(64) }] }
  assert.deepEqual(await space.codes({ pins: wrong }), ['capture-pin-mismatch'])
})

test('proves absence only with a readable presence proof', async (context) => {
  const space = setup(context)
  const absent = {
    ...assertion,
    target: 'body.cpf',
    comparison: { operator: 'absent' },
    expected: undefined,
  }
  const absence = {
    ...rule,
    expectations: [{ id: 'total', target: 'body.cpf', outcome: { presence: 'absent' } }],
  }
  const verdict = (label: string, expected: unknown, actual: unknown) => {
    const proof = { stage: 'api', target: 'response', field: 'cpf ' + label }
    const pin = { assertion: 'A1', subject: { ...proof, field: 'cpf' }, matcher: 'absent' }
    const outcome = actual === expected ? 'match' : 'mismatch'
    const token = '00000000-0000-0000-0000-000000000000'
    const read = { criterion: 'cpf', subject: proof, expected, actual, outcome }
    return space.codes({
      assertion: absent,
      rule: absence,
      subject: proof,
      pins: { comparisons: [pin] },
      lists: [],
      captures: [capture({ readings: [outcome === 'match' ? read : { ...read, token }] })],
      run: {
        effect: { subject: proof, expected },
        observations: [{ subject: proof, value: actual }],
      },
    })
  }
  assert.deepEqual(await verdict('(estado)', 'absent', 'absent'), [])
  assert.deepEqual(await verdict('(presente)', false, false), [])
  for (const [expected, actual] of [
    ['null', 'null'],
    ['absent', 'unreadable'],
  ]) {
    const found = await verdict('(estado)', expected, actual)
    assert.ok(found.includes('captured-divergence'), String(actual))
  }
})
