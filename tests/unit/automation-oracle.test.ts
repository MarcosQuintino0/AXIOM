import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { automationCommand } from '../../src/modules/automation/index.js'
import { calculate } from '../../src/modules/automation/oracle/calculation.js'
import { oracleCommand } from '../../src/modules/automation/oracle/index.js'

const SPEC =
  "import { test, expect } from '@playwright/test'\n" +
  "test('total is rounded [P-01]', async () => {\n  expect(1).toBe(1)\n})\n"
const SOURCE = 'Total is rounded to two places.\n'

interface Report {
  passed: boolean
  status: string
  verification: string
  assertions: { id: string; disposition: string; reasons: string[] }[]
  findings: { code: string; severity: string }[]
}

type Item = Record<string, unknown>

const assertion: Item = {
  id: 'A1',
  criterion: 'R1',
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
  criterion: 'R1',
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

interface Scenario {
  assertions?: Item[]
  rules?: Item[]
  baseline?: Item[]
  changes?: Item[]
  reviewer?: string
  initial?: boolean
}

function setup(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-oracle-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const save = (name: string, value: unknown) => {
    const file = join(root, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
  }
  save('suite/tests/total.spec.ts', SPEC)
  save('contract.md', SOURCE)
  const run = <T>(...args: string[]) => oracleCommand(root, args) as Promise<T>
  async function prepare(scenario: Scenario = {}) {
    const { assertions = [assertion], rules = [rule], baseline, changes } = scenario
    const reviewer = scenario.reviewer ?? 'reviewer'
    save('request.json', {
      schema: 1,
      project: 'suite',
      profile: 'playwright',
      manifest: 'manifest.json',
      authority: 'authority.json',
      reviews: 'reviews.json',
      ...(baseline && { baseline: 'baseline.json' }),
    })
    save('manifest.json', { schema: 1, author: 'author', assertions })
    save('authority.json', { schema: 1, rules })
    if (baseline) save('baseline.json', { schema: 1, author: 'author', assertions: baseline })
    const { assertions: digests } = await run<{ assertions: { id: string; digest: string }[] }>(
      'digest',
      'request.json',
    )
    save('reviews.json', {
      schema: 1,
      reviews: digests.map(({ id, digest }) => ({
        assertion: id,
        reviewer,
        decision: 'approve',
        digest,
        reason: 'Matches the contract',
      })),
      ...(changes && { changes }),
      ...(scenario.initial !== false && { initial: { reviewer, reason: 'First set' } }),
    })
    const { seal } = await run<{ seal: string }>('seal', 'request.json')
    return seal
  }
  const verify = (seal?: string) =>
    run<Report>('check', 'request.json', ...(seal ? ['--seal', seal] : []))
  const judge = async (scenario?: Scenario) => verify(await prepare(scenario))
  return { root, save, prepare, verify, judge }
}

function reasons(report: Report, id = 'A1') {
  return report.assertions.find((item) => item.id === id)?.reasons ?? []
}

function codes(report: Report) {
  return report.findings.map((item) => item.code)
}

function withOutcome(outcome: Item) {
  return { ...rule, expectations: [{ id: 'total', target: 'body.total', outcome }] }
}

test('renaming the author does not legitimize self-approval', async (context) => {
  const { prepare, save, verify } = setup(context)
  const seal = await prepare({ reviewer: 'author' })
  save('manifest.json', { schema: 1, author: 'new author', assertions: [assertion] })
  const changed = await verify(seal)
  assert.equal(changed.passed, false)
  assert.ok(reasons(changed).includes('stale-review'))
})

test('the reviewed case must stay unique in its suite', async (context) => {
  const { prepare, save, verify } = setup(context)
  const seal = await prepare()
  save('suite/tests/duplicate.spec.ts', SPEC)
  const changed = await verify(seal)
  assert.equal(changed.passed, false)
  assert.ok(reasons(changed).includes('case-ambiguous'))
})

test('rejects rounding of a raw numeric literal, including underflow', async (context) => {
  const { prepare, verify, save } = setup(context)
  const seal = await prepare()
  const raw = JSON.stringify({ schema: 1, author: 'author', assertions: [assertion] })
  for (const token of ['10.0100000000000000001', '1e-400']) {
    save('manifest.json', raw.replace('"10.01"', token))
    await assert.rejects(verify(seal), /Inexact JSON number/)
  }
  save('manifest.json', raw.replace('"10.01"', '1.001E1'))
  assert.ok(reasons(await verify(seal)).includes('stale-review'))
})

test('requires decimal text for integers that JSON numbers can collapse', async (context) => {
  const { prepare, judge } = setup(context)
  const exact = '9007199254740993'
  const value = Number(exact)
  await assert.rejects(prepare({ rules: [withOutcome({ equals: value })] }), /Unsafe integer/)
  await assert.rejects(
    prepare({ rules: [withOutcome({ range: { min: value } })] }),
    /Unsafe integer/,
  )
  const calculation = { premises: { x: exact }, formula: { premise: 'x' }, result: 'number' }
  assert.throws(() => calculate(calculation), /Unsafe integer/)
  const report = await judge({
    rules: [withOutcome({ equals: exact })],
    assertions: [{ ...assertion, expected: '9007199254740992' }],
  })
  assert.equal(report.passed, false)
})

test('accepts an approved rule with a conforming product and requires the seal', async (context) => {
  const { prepare, verify } = setup(context)
  const seal = await prepare({ assertions: [{ ...assertion, observed: '10.01' }] })
  const report = await verify(seal)
  assert.equal(report.passed, true)
  assert.equal(report.assertions[0]?.disposition, 'accepted')
  const unsealed = await verify()
  assert.deepEqual([unsealed.passed, unsealed.verification], [false, 'unsealed'])
  const wrong = await verify('qo1-other')
  assert.deepEqual([wrong.passed, wrong.verification], [false, 'seal-mismatch'])
})

test('keeps the expected value and asks to investigate a diverging product', async (context) => {
  const { judge } = setup(context)
  for (const observed of ['10.00', 10.01, null]) {
    const report = await judge({ assertions: [{ ...assertion, observed }] })
    assert.equal(report.assertions[0]?.disposition, 'investigate')
    assert.deepEqual(reasons(report), ['product-divergence'])
    assert.equal(report.passed, false)
  }
})

test('asks for clarification about a field that the rule does not state', async (context) => {
  const { judge } = setup(context)
  const extra = { ...assertion, id: 'A2', expectation: 'tax', target: 'body.tax' }
  const report = await judge({ assertions: [assertion, extra] })
  assert.deepEqual(reasons(report, 'A2'), ['beyond-rule'])
  assert.equal(report.passed, false)
})

test('never accepts a value copied from the backend', async (context) => {
  const { judge } = setup(context)
  for (const origin of ['observation', 'implementation']) {
    const report = await judge({ assertions: [{ ...assertion, origin }] })
    assert.equal(report.assertions[0]?.disposition, 'characterization')
    assert.equal(report.status, 'blocked')
  }
  const inferred = await judge({ assertions: [{ ...assertion, origin: 'inference' }] })
  assert.equal(inferred.assertions[0]?.disposition, 'clarify')
})

test('does not rely on superseded, draft or changed documents', async (context) => {
  const { judge, save } = setup(context)
  for (const status of ['superseded', 'draft']) {
    const report = await judge({ rules: [{ ...rule, status }] })
    assert.deepEqual(reasons(report), [status + '-rule'])
  }
  save('contract.md', SOURCE + 'edited')
  assert.deepEqual(reasons(await judge()), ['source-changed'])
})

test('asks for clarification when approved sources disagree', async (context) => {
  const { judge } = setup(context)
  const revision = { ...rule, revision: '4' }
  const other = { ...withOutcome({ equals: '10.00' }), id: 'P-09' }
  for (const second of [revision, other]) {
    const report = await judge({ rules: [rule, second] })
    assert.ok(reasons(report).includes('conflicting-rules'))
    assert.equal(report.passed, false)
  }
})

test('accepts a corrected old test only with a reviewer justification', async (context) => {
  const { judge } = setup(context)
  const baseline = [{ ...assertion, expected: '10.00' }]
  const silent = await judge({ baseline })
  assert.deepEqual(reasons(silent), ['unjustified-change'])
  const changes = [{ assertion: 'A1', kind: 'changed', reviewer: 'reviewer', reason: 'Was wrong' }]
  const justified = await judge({ baseline, changes })
  assert.deepEqual(reasons(justified), ['corrected-to-authority'])
  assert.equal(justified.passed, true)
})

test('blocks a new expected value that the same rule revision does not support', async (context) => {
  const { judge } = setup(context)
  const changes = [{ assertion: 'A1', kind: 'changed', reviewer: 'reviewer', reason: 'Green' }]
  const report = await judge({
    assertions: [{ ...assertion, expected: '10.00' }],
    baseline: [assertion],
    changes,
  })
  assert.ok(reasons(report).includes('expected-changed-without-revision'))
  assert.equal(report.passed, false)
})

test('respects the approved alternatives', async (context) => {
  const { judge } = setup(context)
  const rules = [withOutcome({ oneOf: ['10.01', '10.02'] })]
  const all = { ...assertion, comparison: { operator: 'one-of' }, expected: ['10.02', '10.01'] }
  assert.equal((await judge({ rules, assertions: [all] })).passed, true)
  assert.deepEqual(reasons(await judge({ rules })), ['narrower-than-rule'])
})

test('detects a removed assertion and an expect removed from the spec', async (context) => {
  const { judge, prepare, verify, save } = setup(context)
  const second = { ...assertion, id: 'A2' }
  const removed = await judge({ baseline: [assertion, second] })
  assert.ok(codes(removed).includes('unjustified-removal'))
  assert.equal(removed.passed, false)
  const seal = await prepare()
  save('suite/tests/total.spec.ts', SPEC.replace('  expect(1).toBe(1)\n', ''))
  assert.deepEqual(reasons(await verify(seal)), ['stale-review'])
  save('suite/tests/total.spec.ts', SPEC.replace('test(', 'test.skip('))
  assert.ok(reasons(await verify(seal)).includes('case-excluded'))
})

test('blocks a reviewed assertion dropped without a baseline', async (context) => {
  const { prepare, verify, save } = setup(context)
  const seal = await prepare({ assertions: [assertion, { ...assertion, id: 'A2' }] })
  save('manifest.json', { schema: 1, author: 'author', assertions: [assertion] })
  const report = await verify(seal)
  assert.ok(codes(report).includes('orphan-review'))
  assert.deepEqual([report.passed, report.status], [false, 'blocked'])
})

test('keeps characterization visible without counting it as an asserted rule', async (context) => {
  const { judge } = setup(context)
  const known = { purpose: 'characterization', origin: 'observation' }
  const unruled = {
    ...assertion,
    ...known,
    id: 'A2',
    rule: { id: 'none', revision: '0' },
    target: 'body.note',
  }
  const beside = await judge({ assertions: [assertion, unruled] })
  assert.deepEqual(reasons(beside, 'A2'), ['expected-from-observation'])
  assert.equal(beside.passed, true)

  const alone = await judge({ assertions: [{ ...assertion, ...known }] })
  assert.ok(codes(alone).includes('unasserted-expectation'))
  assert.equal(alone.passed, false)

  const hidden = { ...unruled, target: 'body.total', expected: '10.00' }
  const evasive = await judge({ assertions: [assertion, hidden] })
  assert.ok(reasons(evasive, 'A2').includes('missing-rule'))
  assert.equal(evasive.passed, false)
})

test('expires the review when an unlisted case data file changes', async (context) => {
  const { prepare, verify, save } = setup(context)
  const rows = (value: string) =>
    `export const totais = [{ titulo: 'Total [P-02]', esperado: '${value}' }] as const\n`
  save('suite/tests/precos/dados/total.dados.ts', rows('10.01'))
  save(
    'suite/tests/precos/total.spec.ts',
    "import { test } from '@playwright/test'\n" +
      "import { totais } from './dados/total.dados.ts'\n" +
      'for (const cenario of totais) {\n  test(cenario.titulo, () => {})\n}\n',
  )
  const seal = await prepare({
    assertions: [{ ...assertion, case: 'P-02', spec: 'tests/precos/total.spec.ts' }],
  })
  assert.equal((await verify(seal)).passed, true)
  save('suite/tests/precos/dados/total.dados.ts', rows('10.00'))
  assert.deepEqual(reasons(await verify(seal)), ['stale-review'])
})

test('rejects a loosened comparison and a demoted purpose', async (context) => {
  const { judge } = setup(context)
  const loose: Item[] = [
    { comparison: { operator: 'present' }, expected: undefined },
    { comparison: { operator: 'one-of' }, expected: ['10.01', '10.00'] },
    { comparison: { operator: 'tolerance', tolerance: '0.5' } },
    { comparison: { operator: 'range' }, expected: { min: '0', max: '99' } },
  ]
  for (const change of loose) {
    const report = await judge({
      assertions: [{ ...assertion, ...change }],
      baseline: [assertion],
    })
    assert.equal(report.assertions[0]?.disposition, 'rejected')
    assert.ok(reasons(report).includes('weaker-than-rule'))
  }
  const demoted = await judge({
    assertions: [{ ...assertion, purpose: 'characterization' }],
    baseline: [assertion],
  })
  assert.ok(reasons(demoted).includes('unjustified-relaxation'))
})

test('blocks self approval, a missing initial review and an unread rule', async (context) => {
  const { judge } = setup(context)
  assert.deepEqual(reasons(await judge({ reviewer: ' Author ' })), ['self-approval'])
  const initial = await judge({ initial: false })
  assert.deepEqual([initial.passed, initial.status], [false, 'review'])
  const more = {
    ...rule,
    expectations: [
      { id: 'total', target: 'body.total', outcome: { equals: '10.01' } },
      { id: 'tax', target: 'body.tax', outcome: { presence: 'absent' } },
    ],
  }
  assert.ok(codes(await judge({ rules: [more] })).includes('unasserted-expectation'))
})

test('rounds in the middle of a calculation with exact arithmetic', async (context) => {
  const calculation = {
    premises: { price: '3.335', quantity: '3' },
    result: 'string',
    formula: {
      op: 'multiply',
      args: [
        { op: 'round', arg: { premise: 'price' }, scale: 2, mode: 'half-up' },
        { premise: 'quantity' },
      ],
    },
  }
  assert.equal(calculate(calculation), '10.02')
  const { judge } = setup(context)
  const rules = [withOutcome({ calculation })]
  const report = await judge({ rules, assertions: [{ ...assertion, expected: '10.02' }] })
  assert.equal(report.passed, true)
  assert.deepEqual(reasons(await judge({ rules })), ['different-from-rule'])
})

test('rounds by each mode and refuses impossible calculations', () => {
  const round = (value: string, mode: string) =>
    calculate({
      premises: { value },
      result: 'number',
      formula: { op: 'round', arg: { premise: 'value' }, scale: 0, mode },
    })
  assert.deepEqual(
    ['half-up', 'half-even', 'down', 'up'].map((mode) => round('-2.5', mode)),
    [-3, -2, -2, -3],
  )
  const divide = (b: string) => ({
    premises: { a: '1', b },
    result: 'string',
    formula: { op: 'divide', args: [{ premise: 'a' }, { premise: 'b' }] },
  })
  assert.throws(() => calculate(divide('0')), /divides by zero/)
  assert.throws(() => calculate(divide('3')), /not representable/)
})

test('refuses unknown and repeated JSON fields', async (context) => {
  const { prepare, verify, save } = setup(context)
  await assert.rejects(prepare({ assertions: [{ ...assertion, note: 'x' }] }), /unknown field/)
  await prepare()
  save('manifest.json', '{"schema":1,"schema":1}')
  await assert.rejects(verify(), /Repeated automation JSON field/)
})

test('adds the oracle verdict to the gate only when requested', async (context) => {
  const { root, save, prepare } = setup(context)
  const seal = await prepare()
  const delivery = {
    organization: 'QA',
    product: 'prices',
    environment: 'local',
    profile: 'day',
    version: '1',
    components: { service: 'a' },
  }
  const criterion = {
    id: 'R1',
    revision: '1',
    layer: 'backend',
    module: 'Prices',
    area: 'Total',
    expected: 'Total is rounded',
    source: 'contract',
    authority: 'approved',
    reviewer: 'owner',
    mode: 'automated',
    risk: 'high',
  }
  save('catalog.json', {
    schema: 1,
    delivery,
    criteria: [criterion],
    bindings: [],
    observations: [],
  })
  const planned = { id: 'R1', revision: '1', layer: 'backend', binding: 'B1', testRevision: 't1' }
  save('scope.json', { delivery, required: [{ ...planned, runs: ['1'] }] })
  const gate = async (...extra: string[]) =>
    (await automationCommand(root, ['gate', 'catalog.json', 'scope.json', ...extra])) as {
      passed: boolean
      oracle?: Report & { criteria: unknown[] }
    }
  assert.equal((await gate()).oracle, undefined)
  const checked = await gate('--oracle', 'request.json', '--seal', seal)
  assert.equal(checked.passed, false)
  assert.ok(checked.oracle)
  assert.deepEqual([checked.oracle.passed, checked.oracle.status], [false, 'blocked'])
  assert.deepEqual(codes(checked.oracle), ['missing-execution'])
  assert.deepEqual(checked.oracle.criteria, [
    {
      criterion: 'R1',
      binding: 'B1',
      testRevision: 't1',
      attempts: [{ run: '1', accepted: [] }],
      catalogValue: 'unlinked',
    },
  ])
  await assert.rejects(gate('--oracle', 'request.json'), /--seal/)
  await assert.rejects(gate('--oracle=request.json', '--seal', seal), /Use --oracle followed/)
})
