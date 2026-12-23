import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { gateOracle, oracleCommand } from '../../src/modules/automation/oracle/index.js'

const SPEC =
  "import { test, expect } from '@playwright/test'\n" +
  "test('total is rounded [P-01]', async () => {\n  expect(1).toBe(1)\n})\n"
const SOURCE = 'Total is rounded to two places.\n'

type Item = Record<string, unknown>

const assertion: Item = {
  id: 'A1',
  criterion: 'P-04',
  case: 'P-01',
  spec: 'tests/total.spec.ts',
  rule: { id: 'P-04', revision: '3' },
  expectation: 'total',
  target: 'body.total',
  purpose: 'acceptance',
  origin: 'approved-rule',
  comparison: { operator: 'equals' },
  expected: '10.01',
}

const rule: Item = {
  id: 'P-04',
  revision: '3',
  status: 'approved',
  approvedBy: 'owner',
  source: {
    reference: 'Price contract',
    path: 'contract.md',
    sha256: createHash('sha256').update(SOURCE).digest('hex'),
  },
  expectations: [{ id: 'total', target: 'body.total', outcome: { equals: '10.01' } }],
}

const subject = { stage: 'api', target: 'response', field: 'total' } as const
const attempt = { binding: 'B1', testRevision: 't1' }
const execution = {
  ...attempt,
  run: '1',
  caseId: 'P-01',
  project: 'prices',
  effect: { subject, expected: '10.01' },
  observations: [{ subject, value: '10.01' }],
}

function setup(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-oracle-binding-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const save = (name: string, value: unknown) => {
    const file = join(root, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
  }
  save('suite/tests/total.spec.ts', SPEC)
  save('contract.md', SOURCE)
  const run = <T>(...args: string[]) => oracleCommand(root, args) as Promise<T>
  const digest = async (item: Item, authority: Item, baseline?: Item) => {
    save('request.json', {
      schema: 1,
      project: 'suite',
      profile: 'playwright',
      manifest: 'manifest.json',
      authority: 'authority.json',
      reviews: 'reviews.json',
      ...(baseline && { baseline: 'baseline.json' }),
    })
    save('manifest.json', { schema: 1, author: 'author', assertions: [item] })
    save('authority.json', { schema: 1, rules: [authority] })
    if (baseline) save('baseline.json', { schema: 1, author: 'author', assertions: [baseline] })
    const result = await run<{ assertions: { digest: string }[] }>('digest', 'request.json')
    return result.assertions[0]?.digest
  }
  async function review(item: Item, authority: Item, baseline?: Item, changes: Item[] = []) {
    const approved = await digest(item, authority, baseline)
    save('reviews.json', {
      schema: 1,
      reviews: [
        {
          assertion: 'A1',
          reviewer: 'reviewer',
          decision: 'approve',
          digest: approved,
          reason: 'Matches the contract',
          execution: { project: 'prices', testRevision: 't1', subject },
        },
      ],
      changes,
      initial: { reviewer: 'reviewer', reason: 'First set' },
    })
    return (await run<{ seal: string }>('seal', 'request.json')).seal
  }
  return { root, digest, review }
}

test('accepts only the criterion that the rule authorizes', async (context) => {
  const { root, review } = setup(context)
  const verdict = async (claimed: string, authority: Item) => {
    const seal = await review({ ...assertion, criterion: claimed }, authority)
    const required = [{ ...attempt, id: claimed, runs: ['1'] }]
    return gateOracle(root, 'request.json', seal, { required, executions: [execution] })
  }
  assert.equal((await verdict('P-04', rule)).passed, true)
  assert.equal((await verdict('E-01', { ...rule, criterion: 'E-01' })).passed, true)
  for (const [claimed, authority] of [
    ['E-01', rule],
    ['P-04', { ...rule, criterion: 'R1' }],
  ] as const) {
    const report = await verdict(claimed, authority)
    assert.equal(report.passed, false)
    assert.equal(report.status, 'blocked')
    assert.deepEqual(report.criteria[0]?.attempts[0]?.accepted, [])
    assert.deepEqual(
      report.findings.map((item) => [item.code, item.severity, item.message]),
      [
        ['criterion-mismatch', 'blocker', 'The rule does not authorize this criterion'],
        [
          'execution-not-reviewed',
          'blocker',
          'No accepted assertion is linked to this case, project and test revision',
        ],
      ],
    )
  }
})

test('binds the authorized criterion to the review digest', async (context) => {
  const { digest } = setup(context)
  const implicit = await digest(assertion, rule)
  assert.equal(await digest(assertion, { ...rule, criterion: 'P-04' }), implicit)
  assert.notEqual(await digest(assertion, { ...rule, criterion: 'E-01' }), implicit)
})

test('blocks a demotion to characterization without a relaxation review', async (context) => {
  const { root, review } = setup(context)
  const demoted = { ...assertion, purpose: 'characterization' }
  const changed = { assertion: 'A1', kind: 'changed', reviewer: 'reviewer', reason: 'Green' }
  const own = { ...changed, kind: 'relaxed', reviewer: 'author' }
  for (const changes of [[], [changed], [own]]) {
    for (const item of [demoted, { ...demoted, observed: '10.00' }]) {
      const seal = await review(item, rule, assertion, changes)
      const report = await gateOracle(root, 'request.json', seal, { required: [], executions: [] })
      assert.equal(report.passed, false)
      assert.equal(report.status, 'blocked')
      assert.ok(report.findings.some((found) => found.code === 'unjustified-relaxation'))
    }
  }
})
