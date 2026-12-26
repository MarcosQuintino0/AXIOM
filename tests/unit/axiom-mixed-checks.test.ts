/* A case may mix an expectation that the rules refuse with a difference that they do prove. */
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import type {
  AgentCase,
  CaseProgram,
  ProgramCheck,
} from '../../src/modules/axiom/missions/agent-model.js'
import { findingOf } from '../../src/modules/axiom/views/case-findings.js'
import { readingsOf } from '../../src/modules/axiom/views/case-readings.js'
import { decisive } from '../../src/modules/axiom/views/case-shared.js'
import { checkedPoints } from '../../src/modules/axiom/views/mission-impact.js'
import { missionScreens } from '../../src/modules/axiom/views/mission-screens.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'
import { agentBench, double, investigate } from '../support/agents.js'
import { view } from '../support/missions.js'

const sale = 'venda1'
/** After a cancellation the rules ask for one request, so zero is refused. */
const refused: ProgramCheck = { check: 'refund-count', sale, expected: 0 }
const total: ProgramCheck = { check: 'refund-total', sale, expected: 15_000 }
const plain = (html: string) => html.replace(/<[^>]*>/g, '')

async function run(t: TestContext, checks: ProgramCheck[]) {
  const mixed: AgentCase = { ...double, checks }
  const { missions } = await agentBench(t, { plan: () => ({ summary: 'Um.', cases: [mixed] }) })
  const id = investigate(missions, 'light')
  await missions.idle()
  const attempt = view(missions, id)
  const [item] = attempt.cases
  const evidence = item && decisive(item)?.evidence
  assert.ok(evidence)
  const screen = missionScreens.get('mission')
  assert.ok(screen)
  const params = new URLSearchParams({ view: 'mission', id })
  const space = { options: { desk: missions } } as unknown as Workspace
  const html = screen({ space, key: 'csrf', view: 'mission', id, params, desk: missions })
  const split = html.indexOf('id="plan"')
  assert.ok(split > 0)
  return { item, evidence, result: html.slice(0, split), cases: html.slice(split) }
}

for (const checks of [
  [refused, total],
  [total, refused],
])
  test(`the proved difference is told with ${checks[0]?.check} first`, async (t) => {
    const { item, evidence, result, cases } = await run(t, checks)
    assert.equal(item.status, 'failed', 'the engine keeps the difference that the rules prove')
    const points = checkedPoints([item])
    assert.equal(points.has('Solicitações de estorno'), false)
    assert.equal(points.size, 1)
    assert.match(evidence.caution ?? '', /o esperado "0" não é o que as regras pedem/)

    const heading = plain(/<h2>.*?<\/h2>/s.exec(result)?.[0] ?? '')
    assert.match(
      heading,
      /A venda gerou 2 solicitações de estorno\. O valor total esperado era R\$ 150\./,
    )
    assert.doesNotMatch(result, /esperado era nenhuma/)
    assert.match(plain(result), /somam R\$ 300/)
    assert.match(plain(result), /Ressalva: .*o esperado "0"|Ressalva: .*o esperado &quot;0&quot;/)

    const brief = /<span class="v2-case-name">.*?<\/span>/s.exec(cases)?.[0] ?? ''
    assert.match(brief, /esperado R\$ 150, obtido R\$ 300 · com ressalva/)
    const rows = cases.match(/<tr[^>]*><th scope="row">.*?<\/tr>/gs) ?? []
    const weak = rows.find((row) => row.includes('<td>0</td>'))
    assert.match(weak ?? '', /Sem apoio nas regras/)
    assert.doesNotMatch(weak ?? '', /v2-off|v2-differs/)
    assert.equal(rows.filter((row) => row.includes('v2-off')).length, 1)
  })

test('a record without the caution does not bring the refused expectation back', async (t) => {
  const { item, evidence } = await run(t, [refused, total])
  const { subject, expected, observed, matches } = evidence
  const found = findingOf({ spec: item.spec, evidence: { subject, expected, observed, matches } })
  assert.match(found?.detailHtml ?? '', /o esperado era <strong>R\$ 150<\/strong>/)
})

test('texts that cannot be separated give a cautious sentence', async (t) => {
  const { item } = await run(t, [refused, total])
  const evidence = { subject: 'Venda V-1', expected: 'nenhuma', observed: 'duas', matches: false }
  const found = findingOf({ spec: item.spec, evidence })
  assert.match(found?.detailHtml ?? '', /parte do que ele esperava não tem apoio nas regras/)
  assert.doesNotMatch(found?.detailHtml ?? '', /nenhuma/)
})

test('installments that the rules also accept are never a proved difference', () => {
  const date = '2026-12-20'
  const program: CaseProgram = {
    steps: [{ action: 'create-sale', sale, cents: 100, installments: 2, date }],
    checks: [{ check: 'installments', sale, expected: [40, 60] }],
  }
  const weakOf = (observed: string) =>
    readingsOf(
      {
        expected: 'V-1, parcelas em ordem: R$ 0,40, R$ 0,60',
        observed: `V-1, parcelas em ordem: ${observed}`,
        matches: false,
      },
      program,
    ).map(({ weak }) => weak)
  assert.deepEqual(weakOf('R$ 0,60, R$ 0,40'), [true])
  assert.deepEqual(weakOf('R$ 0,40, R$ 0,40'), [false])
})
