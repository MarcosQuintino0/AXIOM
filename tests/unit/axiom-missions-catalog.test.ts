import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { catalog } from '../../src/modules/axiom/missions/catalog.js'
import { openLaboratory } from '../../src/modules/axiom/missions/laboratory.js'
import type { CaseTools, Laboratory } from '../../src/modules/axiom/missions/model.js'

function fresh(context: TestContext, version: string) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-catalog-'))
  const lab = openLaboratory(folder, { latency: 1 })
  context.after(() => {
    lab.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  lab.install('A', version)
  return lab
}

const toolsFor = (lab: Laboratory, prefix: string): CaseTools => ({
  lab: lab.reader('A'),
  act: (step, requests) =>
    Promise.all(
      requests.map((request, index) =>
        lab.execute('A', { ...request, key: `${prefix}-${step}-${index}` }),
      ),
    ),
})

async function failures(lab: Laboratory, round: number) {
  const failed: string[] = []
  for (const { number } of catalog.tickets) {
    for (const spec of catalog.plans(number).at(-1)?.cases ?? []) {
      const scenario = catalog.scenario(number, spec.id) ?? assert.fail()
      const evidence = await scenario.run(toolsFor(lab, `${round}-${number}-${spec.id}`))
      if (!evidence.matches) failed.push(`${number} ${spec.id}`)
    }
  }
  return failed
}

for (const [version, expected] of [
  ['4.18.2', ['4521 CT-06', '4527 CT-02']],
  ['4.18.3', ['4527 CT-02']],
] as const) {
  test(`every scenario gives the intended result in ${version}`, async (context) => {
    const lab = fresh(context, version)

    assert.deepEqual(await failures(lab, 1), expected)
    assert.deepEqual(await failures(lab, 2), expected)
  })
}

test('the concurrent scenario reports two requests and only one credit', async (context) => {
  const lab = fresh(context, '4.18.2')
  const scenario = catalog.scenario('4521', 'CT-06') ?? assert.fail()

  const evidence = await scenario.run(toolsFor(lab, 'ct06'))

  assert.equal(evidence.subject, 'Venda V-104')
  assert.equal(evidence.expected, '1 solicitação de R$ 150')
  assert.equal(evidence.observed, '2 solicitações de R$ 150')
  assert.match(evidence.timeline[1]?.text ?? '', /E-41 e E-42 para o pagamento P-77/)
  assert.match(evidence.caution ?? '', /um único crédito/)
})

test('the impact of ticket 4521 is computed from commits and module map', () => {
  const impact = catalog.impact('4521')

  assert.equal(impact.score, 8)
  assert.equal(impact.priority, 'high')
  assert.deepEqual(
    impact.factors.map((factor) => factor.points),
    [4, 2, 2],
  )
  assert.deepEqual(
    impact.items.map((item) => `${item.from}/${item.to} ${item.reach}`),
    [
      'Cancelamento/Pagamento direct',
      'Pagamento/Saldo direct',
      'Saldo/Conciliação indirect',
      'Relatório mensal/ outside',
    ],
  )
})

test('the retry commit adds a sixth scenario in a second plan', () => {
  const [first, second, ...rest] = catalog.plans('4521')

  assert.equal(first?.cases.length, 5)
  assert.equal(second?.cases.length, 6)
  assert.equal(second?.cases[0]?.id, 'CT-06')
  assert.deepEqual(rest, [])
  assert.equal(catalog.plans('4522').length, 1)
})

test('sources are synthetic and consistent with the tickets', () => {
  assert.equal(catalog.tickets.length, 10)
  assert.deepEqual(catalog.manifest('1.0.0').commits, [])
  assert.match(catalog.releaseText('4521'), /mais de uma solicitação de estorno/)
  assert.equal(catalog.question('4526')?.id, 'ramal')
  for (const { number } of catalog.tickets) {
    const known = new Set(catalog.rules(number).map((rule) => rule.id))
    for (const spec of catalog.plans(number).at(-1)?.cases ?? [])
      assert.ok(known.has(spec.rule), `${number} ${spec.rule}`)
  }
})
