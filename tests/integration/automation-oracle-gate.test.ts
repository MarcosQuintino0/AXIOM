import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { automationCommand } from '../../src/modules/automation/index.js'
import {
  contrastCase,
  declare,
  publish,
  receipts,
  withCleanup,
  withPlan,
  workspace,
} from '../support/promotion-fixtures.js'

type Item = Record<string, unknown>

interface Verdict {
  passed: boolean
  status: string
  criteria: { criterion: string; attempts: { case?: string; accepted: string[] }[] }[]
  findings: { code: string; severity: string; assertion?: string }[]
}

interface Gate {
  passed: boolean
  cleanup?: { matched: boolean }
  oracle?: Verdict
}

const subject = { stage: 'api', target: 'response', field: 'quantity' }
const execution = { project: 'warehouse-api', testRevision: 't1', subject }

/** Assertion of criterion C{number}, executed by case A{number}, with a rule that expects eight. */
function assertionOf(number: number, change: Item = {}): Item {
  return {
    id: 'E' + number,
    criterion: 'C' + number,
    case: 'A' + number,
    spec: 'tests/stock.spec.ts',
    rule: { id: 'C' + number, revision: '1' },
    expectation: 'quantity',
    target: 'body.quantity of A' + number,
    purpose: 'acceptance',
    origin: 'approved-rule',
    comparison: { operator: 'equals' },
    expected: 8,
    ...change,
  }
}

function ruleOf(number: number, outcome: Item = { equals: 8 }): Item {
  return {
    id: 'C' + number,
    revision: '1',
    status: 'approved',
    approvedBy: 'owner',
    source: { reference: 'Stock rules' },
    expectations: [{ id: 'quantity', target: 'body.quantity of A' + number, outcome }],
  }
}

interface Review {
  assertions?: Item[]
  rules?: Item[]
  executions?: Record<string, Item | undefined>
  baseline?: Item[]
  changes?: Item[]
}

/** One reviewed, executed read of case A1, with the oracle files of its suite. */
async function setup(context: TestContext, mode: 'read' | 'write' = 'read') {
  const space = workspace(context)
  const { root, save } = space
  const item = declare(await contrastCase(space, 1, 'response'), mode, 'response')
  const documents = publish(space, [item])
  if (mode === 'write') receipts(space, [item])
  const spec = (name: string, cases: string[]) => {
    mkdirSync(join(root, 'folder', 'tests'), { recursive: true })
    const body = cases.map((id) => `test('stock [${id}]', async () => {})\n`).join('')
    writeFileSync(
      join(root, 'folder', 'tests', name + '.spec.ts'),
      "import { test } from '@playwright/test'\n" + body,
    )
  }
  spec('stock', ['A1', 'A2'])

  async function seal(review: Review = {}) {
    const { assertions = [assertionOf(1)], rules = [ruleOf(1)], executions, baseline } = review
    save('request', {
      schema: 1,
      project: 'folder',
      profile: 'api',
      manifest: 'manifest.json',
      authority: 'authority.json',
      reviews: 'reviews.json',
      ...(baseline && { baseline: 'preserved.json' }),
    })
    save('manifest', { schema: 1, author: 'author', assertions })
    save('authority', { schema: 1, rules })
    if (baseline) save('preserved', { schema: 1, author: 'author', assertions: baseline })
    const oracle = (operation: string) =>
      automationCommand(root, ['oracle', operation, 'request.json'])
    const digests = (await oracle('digest')) as { assertions: { id: string; digest: string }[] }
    save('reviews', {
      schema: 1,
      reviews: digests.assertions.map(({ id, digest }) => ({
        assertion: id,
        reviewer: 'reviewer',
        decision: 'approve',
        digest,
        reason: 'Matches the rule',
        execution: executions ? executions[id] : execution,
      })),
      changes: review.changes ?? [],
      initial: { reviewer: 'reviewer', reason: 'First set' },
    })
    return ((await oracle('seal')) as { seal: string }).seal
  }

  async function gate(...extra: string[]) {
    const [route, options] =
      mode === 'write' ? [['api', 'gate'], withCleanup] : [['gate'], withPlan]
    const args = [...route, 'catalog.json', 'scope.json', ...options, ...extra]
    return (await automationCommand(root, args)) as Gate
  }

  const judge = async (review?: Review) =>
    gate('--oracle', 'request.json', '--seal', await seal(review))
  return { root, save, spec, documents, seal, gate, judge }
}

function blockers({ oracle }: Gate) {
  return oracle?.findings.filter((item) => item.severity === 'blocker').map((item) => item.code)
}

/** The delivery passes on its own; only the oracle blocks it, for the stated reasons. */
async function refuses(
  { gate, judge }: Awaited<ReturnType<typeof setup>>,
  review: Review,
  expected: string[],
) {
  const result = await judge(review)
  assert.equal((await gate()).passed, true)
  assert.deepEqual([result.passed, result.oracle?.passed], [false, false])
  assert.equal(result.oracle?.status, 'blocked')
  assert.deepEqual(blockers(result), expected)
}

test('passes with a review linked to the executed case, project and revision', async (context) => {
  const { judge, gate } = await setup(context)
  const result = await judge()
  assert.equal(result.passed, true)
  assert.deepEqual(result.oracle?.findings, [])
  assert.partialDeepStrictEqual(result.oracle.criteria, [
    { criterion: 'C1', attempts: [{ case: 'A1', project: 'warehouse-api', accepted: ['E1'] }] },
  ])
  const legacy = await gate()
  assert.deepEqual([legacy.passed, 'oracle' in legacy], [true, false])
})

test('passes the API gate with cleanup receipts and the oracle together', async (context) => {
  const space = await setup(context, 'write')
  const result = await space.judge()
  assert.deepEqual(
    [result.passed, result.cleanup?.matched, result.oracle?.passed],
    [true, true, true],
  )
  await refuses(space, { executions: { E1: { ...execution, testRevision: 't0' } } }, [
    'execution-not-reviewed',
  ])
})

test('refuses a review of another case, suite or revision', async (context) => {
  const space = await setup(context)
  // The only review of the criterion belongs to A2, while A1 was executed.
  await refuses(space, { assertions: [assertionOf(1, { case: 'A2' })] }, ['execution-not-reviewed'])
  const elsewhere = [
    { ...execution, project: 'other-api' },
    // The request folder is not the logical project of the capture.
    { ...execution, project: 'folder' },
    { ...execution, testRevision: 't0' },
    undefined,
  ]
  for (const E1 of elsewhere)
    await refuses(space, { executions: { E1 } }, ['execution-not-reviewed'])
})

test('does not let one reviewed criterion cover another executed one', async (context) => {
  const space = await setup(context)
  const review = { assertions: [assertionOf(2, { case: 'A1' })], rules: [ruleOf(2)] }
  await refuses(space, review, ['execution-not-reviewed'])
})

test('requires every mandatory run and one spec for the executed case', async (context) => {
  const space = await setup(context)
  const { save, documents } = space
  const { review: _review, controlToken: _token, ...scope } = documents.scope
  save('scope', scope)
  assert.deepEqual(blockers(await space.judge()), ['missing-execution'])
  save('scope', documents.scope)
  space.spec('copy', ['A1'])
  await refuses(space, {}, ['case-ambiguous', 'execution-not-reviewed'])
})

test('compares the reviewed value with the capture and not with the declaration', async (context) => {
  const space = await setup(context)
  const nine = { expected: 9 }
  const rules = [ruleOf(1, { equals: 9 })]
  const diverged = ['captured-expected-mismatch', 'captured-divergence']
  await refuses(space, { assertions: [assertionOf(1, nine)], rules }, diverged)
  // Declaring the approved value as observed does not hide what the trace holds.
  await refuses(space, { assertions: [assertionOf(1, { ...nine, observed: 9 })], rules }, [
    ...diverged,
    'observed-mismatch',
  ])
  await refuses(
    space,
    {
      assertions: [
        assertionOf(1, { comparison: { operator: 'range' }, expected: { min: 1 }, observed: 7 }),
      ],
      rules: [ruleOf(1, { range: { min: 1 } })],
    },
    ['observed-mismatch'],
  )
  assert.equal((await space.judge({ assertions: [assertionOf(1, { observed: 8 })] })).passed, true)
})

test('blocks missing evidence for the reviewed effect and secondary subjects', async (context) => {
  const space = await setup(context)
  const tax = { ...execution, subject: { ...subject, field: 'tax' } }
  await refuses(space, { executions: { E1: tax } }, ['not-captured', 'effect-not-reviewed'])
  const extra = assertionOf(1, { id: 'E9', target: 'body.tax', expectation: 'tax' })
  const [base] = [ruleOf(1)]
  const expectations = [
    ...(base.expectations as Item[]),
    { id: 'tax', target: 'body.tax', outcome: { equals: 8 } },
  ]
  const result = await space.judge({
    assertions: [assertionOf(1), extra],
    rules: [{ ...base, expectations }],
    executions: { E1: execution, E9: tax },
  })
  assert.equal(result.passed, false)
  assert.partialDeepStrictEqual(result.oracle?.findings, [
    { code: 'not-captured', severity: 'blocker', assertion: 'E9' },
  ])
})

test('does not round a raw external trace into agreement with the approved number', async (context) => {
  const space = await setup(context)
  const path = join(space.root, 'good-1.json')
  const trace = readFileSync(path, 'utf8')
  const changed = trace.replace('"value":8', '"value":8.0000000000000001')
  assert.notEqual(changed, trace)
  writeFileSync(path, changed)
  await assert.rejects(space.judge(), /Inexact JSON number/)
})

test('blocks a removal disguised as characterization beside an accepted assertion', async (context) => {
  const space = await setup(context)
  const kept = assertionOf(1)
  const second = assertionOf(2)
  const rules = [ruleOf(1), ruleOf(2)]
  const baseline = [kept, second]
  const demoted = { ...second, purpose: 'characterization' }
  const moved = { ...demoted, target: 'body.note', rule: { id: 'none', revision: '0' } }
  for (const item of [demoted, { ...demoted, origin: 'observation' }, moved]) {
    const changes = [{ assertion: 'E2', kind: 'changed', reviewer: 'reviewer', reason: 'Tidy' }]
    const result = await space.judge({ assertions: [kept, item], rules, baseline, changes })
    assert.equal(result.passed, false)
    assert.ok(blockers(result)?.includes('unjustified-relaxation'))
  }
  const renamed = { ...moved, id: 'E3' }
  const result = await space.judge({ assertions: [kept, renamed], rules, baseline })
  assert.deepEqual(blockers(result), ['unjustified-removal'])
})

test('binds a gated delivery to the pinned files and capture of the run', async (context) => {
  const space = await setup(context)
  const { root, save } = space
  const spec = join(root, 'folder', 'tests', 'stock.spec.ts')
  const sha256 = createHash('sha256').update(readFileSync(spec)).digest('hex')
  const seal = await space.seal()
  const reviews = JSON.parse(readFileSync(join(root, 'reviews.json'), 'utf8')) as Item
  const file = { path: 'tests/stock.spec.ts', sha256 }
  save('reviews', { ...reviews, pins: { files: [{ ...file, role: 'spec' }] } })
  const request = JSON.parse(readFileSync(join(root, 'request.json'), 'utf8')) as Item
  const trace = JSON.parse(readFileSync(join(root, 'good-1.json'), 'utf8')) as {
    scope: { testRevision: string; project: string }
    delivery: string
    attempt: { run: string }
  }
  const { project, testRevision } = trace.scope
  const identity = { project, testRevision, delivery: trace.delivery, run: trace.attempt.run }
  const gate = async (files: Item[]) => {
    save('executed', { schema: 1, ...identity, complete: true, files })
    save('request', { ...request, executedFiles: ['executed.json'] })
    const sealed = await automationCommand(root, ['oracle', 'seal', 'request.json'])
    return space.gate('--oracle', 'request.json', '--seal', (sealed as { seal: string }).seal)
  }
  assert.equal((await gate([file])).passed, true)
  const swapped = await gate([{ ...file, sha256: 'a'.repeat(64) }])
  assert.deepEqual([swapped.passed, blockers(swapped)], [false, ['executed-file-differs']])
  // The seal taken before the pins existed no longer accepts the edited review.
  const stale = await space.gate('--oracle', 'request.json', '--seal', seal)
  assert.ok(blockers(stale)?.includes('seal-mismatch'))
})

test('keeps the reviewed link under the seal', async (context) => {
  const space = await setup(context)
  const kept = await space.seal({ executions: { E1: { ...execution, testRevision: 't0' } } })
  await space.seal()
  const result = await space.gate('--oracle', 'request.json', '--seal', kept)
  assert.equal(result.passed, false)
  assert.deepEqual(blockers(result), ['seal-mismatch'])
})
