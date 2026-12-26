/* What the page of a result tells, and that every word of it comes from the records. */
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { prose } from '../../src/modules/axiom/design/v2-detail.js'
import type { AgentCase } from '../../src/modules/axiom/missions/agent-model.js'
import type { AttemptView, CaseSpec, CaseView } from '../../src/modules/axiom/missions/model.js'
import type { Proof } from '../../src/modules/axiom/proofs/model.js'
import { findingGroups, findingOf } from '../../src/modules/axiom/views/case-findings.js'
import { caseList, tallyText } from '../../src/modules/axiom/views/case-list.js'
import { readingsOf } from '../../src/modules/axiom/views/case-readings.js'
import { readingsTable } from '../../src/modules/axiom/views/case-sheet.js'
import { criterionMark } from '../../src/modules/axiom/views/mission-asked.js'
import { checkedPoints } from '../../src/modules/axiom/views/mission-impact.js'
import { missionScreens } from '../../src/modules/axiom/views/mission-screens.js'
import { layersOf, limitTexts } from '../../src/modules/axiom/views/mission-where.js'
import { matchingProof } from '../../src/modules/axiom/views/proof-shared.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'
import {
  agentBench,
  double,
  investigate,
  observed,
  type Script,
  single,
} from '../support/agents.js'
import { view } from '../support/missions.js'

type Bench = Awaited<ReturnType<typeof agentBench>>
const answer = (...cases: AgentCase[]) => ({ summary: 'Casos.', cases })

function render(missions: Bench['missions'], id: string, query: Record<string, string> = {}) {
  const screen = missionScreens.get('mission')
  assert.ok(screen)
  const params = new URLSearchParams({ view: 'mission', id, ...query })
  const space = { options: { desk: missions } } as unknown as Workspace
  return screen({ space, key: 'csrf', view: 'mission', id, params, desk: missions })
}

async function run(t: TestContext, script: Script = {}) {
  const { missions } = await agentBench(t, script)
  const id = investigate(missions, 'moderate')
  await missions.idle()
  return { missions, id, attempt: view(missions, id), html: render(missions, id) }
}

const between = (html: string, start: string, end: string) => {
  const from = html.indexOf(start)
  assert.ok(from >= 0, start)
  const to = html.indexOf(end, from)
  return html.slice(from, to < 0 ? undefined : to)
}
const resultOf = (html: string) => between(html, 'id="result"', 'id="plan"')
const plain = (html: string) => html.replace(/<[^>]*>/g, '')

/* ---------------------------------------------------------------- readings */

test('each check is read apart, with the number of the sale outside of it', () => {
  const readings = readingsOf(
    {
      expected: 'V-104, solicitações de estorno: 1; V-104, saldo: R$ 0',
      observed: 'V-104, solicitações de estorno: 2; V-104, saldo: R$ 0',
      matches: false,
    },
    2,
  )
  assert.deepEqual(
    readings.map(({ sale, label, differs }) => [sale, label, differs]),
    [
      ['V-104', 'Solicitações de estorno', true],
      ['V-104', 'Saldo', false],
    ],
  )
})

test('a text that does not split with certainty stays whole on both sides', () => {
  const free = { expected: '1 solicitação de R$ 150', observed: '2 solicitações de R$ 150' }
  const [whole, ...none] = readingsOf({ ...free, matches: false })
  assert.equal(none.length, 0)
  assert.deepEqual([whole?.sale, whole?.expected, whole?.observed], ['', ...Object.values(free)])
  const quoted = 'V-1, observação: “a; V-1, saldo: 3”'
  assert.equal(readingsOf({ expected: quoted, observed: quoted, matches: true }, 1).length, 1)
})

test('the table names each sale once and only colours a supported difference', () => {
  const compared = {
    subject: 'Vendas V-167, V-168',
    expected: 'V-167, saldo: R$ 0; V-167, situação: cancelada; V-168, saldo: R$ 0',
    observed: 'V-167, saldo: R$ 150; V-167, situação: cancelada; V-168, saldo: R$ 0',
    matches: false,
  }
  const html = readingsTable(compared, true, 3)
  assert.equal(html.match(/Venda nº 167/g)?.length, 1)
  assert.equal(html.match(/Venda nº 168/g)?.length, 1)
  assert.doesNotMatch(html, /V-16/)
  assert.equal(html.match(/class="v2-off"/g)?.length, 1)
  assert.doesNotMatch(readingsTable(compared, false, 3), /v2-off|v2-differs/)
})

/* ---------------------------------------------------------------- findings */

const spec: CaseSpec = { id: 'CT-1', title: 'Caso', origin: 'Regra', priority: 'high', rule: 'R' }
const state = (refunds: number[], credits: number[]) => ({
  id: 'V-9',
  cents: 15_000,
  refunds: refunds.map((cents) => ({ cents })),
  movements: [15_000, ...credits.map((cents) => -cents)].map((cents) => ({ cents })),
})
/** Only the fields that the sentence reads. */
const proofOf = (refunds: number[], credits: number[]) =>
  ({
    steps: [
      { kind: 'cancel-sale', origin: 'performed', requests: 2, after: [state(refunds, credits)] },
    ],
  }) as unknown as Pick<Proof, 'steps'>
const evidence = {
  subject: 'Venda V-9',
  expected: 'V-9, solicitações de estorno: 1',
  observed: 'V-9, solicitações de estorno: 2',
  matches: false,
}

test('two requests are never told as two credits', () => {
  const found = findingOf({ spec, evidence, proof: proofOf([15_000, 15_000], [15_000]) })
  assert.ok(found)
  assert.equal(found.title, 'A venda gerou 2 solicitações de estorno. O esperado era 1.')
  const text = plain(found.detailHtml)
  for (const part of ['venda de R$ 150', '2 pedidos ao mesmo tempo', 'somam R$ 300', '1 crédito'])
    assert.ok(text.includes(part), `${part} in: ${text}`)
  assert.match(text, /Não há prova de crédito em dobro/)
  assert.match(found.detailHtml, /<strong>R\$ 300<\/strong>/)
})

test('a record of the simulation without a proof is told in the same way', () => {
  const written = {
    subject: 'Venda V-9',
    expected: '1 solicitação de R$ 150',
    observed: '2 solicitações de R$ 150',
    matches: false,
  }
  const saldo = (text: string) => [
    { time: '', source: 'API', text: 'Dois cancelamentos simultâneos para a venda V-9.' },
    { time: '', source: 'Saldo', text },
  ]
  const told = (text: string) => {
    const found = findingOf({ spec, evidence: { ...written, timeline: saldo(text) } })
    return `${found?.title} ${plain(found?.detailHtml ?? '')}`
  }
  const one = told('Um crédito de R$ 150. Não há prova de dois créditos.')
  assert.match(one, /^A venda gerou 2 solicitações de estorno\. O esperado era 1\./)
  assert.match(one, /2 pedidos ao mesmo tempo.*somam R\$ 300.*1 crédito de R\$ 150/)
  assert.match(told('Nenhum crédito.'), /não registrou crédito/)
  assert.doesNotMatch(told('Registro ilegível.'), /crédito|R\$ 300/, 'nothing is guessed')
})

test('records that disagree with the comparison are not used in the sentence', () => {
  const found = findingOf({ spec, evidence, proof: proofOf([15_000], [15_000]) })
  assert.ok(found)
  assert.doesNotMatch(plain(found.detailHtml), /R\$|crédito/)
  assert.match(plain(found.detailHtml), /esperado era 1.*obtido foi 2/)
})

test('failures of the same kind are shown together and others stay apart', () => {
  const failed = (id: string, expected: string, seen: string): CaseView => {
    const item = { ...evidence, expected, observed: seen, timeline: [] }
    const shared = {
      role: 'executor',
      agent: 'Executor 1',
      round: 1,
      digest: id,
      time: '',
    } as const
    const result = { ...shared, caseId: id, status: 'failed', evidence: item } as const
    return { spec: { ...spec, id }, status: 'failed', results: [result], note: '' }
  }
  const groups = findingGroups(
    [
      failed('CT-1', 'V-9, saldo: R$ 0', 'V-9, saldo: R$ 150'),
      failed('CT-2', 'V-9, situação: cancelada', 'V-9, situação: paga'),
      failed('RV-1', 'V-9, saldo: R$ 0', 'V-9, saldo: R$ 10'),
      { ...failed('CT-3', 'V-9, saldo: R$ 0', 'V-9, saldo: R$ 1'), status: 'unknown' },
    ],
    () => undefined,
  )
  assert.deepEqual(
    groups.map(({ cases }) => cases.map((item) => item.spec.id)),
    [['CT-1', 'RV-1'], ['CT-2']],
  )
})

/* -------------------------------------------------------------- the page */

test('the result tells what happened, the rule, the doubt and one main action', async (t) => {
  const { html, attempt } = await run(t)
  assert.equal(attempt.outcome, 'failed')
  const result = resultOf(html)
  assert.match(result, /<h2>.*A venda gerou 2 solicitações de estorno\. O esperado era 1\.<\/h2>/)
  const text = plain(result)
  assert.match(text, /Regra consultada:/)
  assert.match(text, /não comprova o sintoma relatado/)
  assert.doesNotMatch(
    text,
    /Os critérios testados foram atendidos|Um critério do chamado não foi atendido/,
  )
  assert.doesNotMatch(html, /Atendido nos casos testados/)
  assert.match(text, /Nenhum teste consultou o banco ou o cartão do cliente/)
  assert.match(text, /Ver os 2 casos com essa diferença/)
  assert.doesNotMatch(text, /2 defeitos/)
  assert.match(text, /Confirmada pelo revisor/)
  assert.equal(result.match(/v2-btn v2-primary/g)?.length, 1)
  assert.match(result, /v2-btn v2-primary" href="[^"]*mission-report/)
  for (const old of ['Defeito do produto', 'escreveu', 'Como a conclusão foi obtida'])
    assert.ok(!text.includes(old), old)
  assert.doesNotMatch(result, /note-draft|Nota da versão/)
})

test('every shortcut of the page leads to something that exists once', async (t) => {
  const { html } = await run(t)
  const links = [...between(html, 'class="v2-jump"', '</nav>').matchAll(/href="#([^"]+)"/g)]
  assert.ok(links.length >= 6)
  for (const [, id = ''] of links) assert.equal(html.split(` id="${id}"`).length, 2, id)
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id)
  assert.equal(new Set(ids).size, ids.length, 'no id is repeated')
  assert.ok(html.indexOf('id="agents"') > html.indexOf('id="more"'), 'the agents are closed')
})

test('the cases of the reviewer are counted, marked and filtered', async (t) => {
  const { missions, id, attempt, html } = await run(t)
  const all = [...attempt.cases, ...(attempt.reviewCases ?? [])]
  assert.equal(tallyText(all), '3 casos: 2 diferentes, 1 certo')
  assert.ok(resultOf(html).includes('3 casos: 2 diferentes, 1 certo'))
  const count = (page: string) => page.match(/<details class="v2-case[ "]/g)?.length
  assert.equal(count(html), 3)
  const plan = between(html, 'id="plan"', 'id="where"')
  assert.ok(plan.indexOf('v2-case-failed') < plan.indexOf('Cancelamento simples'), 'failures first')
  assert.equal(count(render(missions, id, { cases: 'review' })), 1)
  assert.equal(count(render(missions, id, { cases: 'passed' })), 1)
  assert.equal(count(render(missions, id, { cases: 'failed' })), 2)
  assert.equal(
    count(render(missions, id, { cases: 'other' })),
    3,
    'an unknown filter hides nothing',
  )
})

test('a difference that only the reviewer found says so', async (t) => {
  const { attempt, html } = await run(t, { plan: () => answer(single) })
  assert.equal(attempt.reviewCases?.[0]?.status, 'failed')
  assert.match(resultOf(html), /Só o revisor encontrou/)
})

test('a refused result is inconclusive, tells the reason and has no failure colour', async (t) => {
  const { attempt, html } = await run(t, {
    judge: (asked) => ({
      opinion: 'Não.',
      decisions: observed(asked).map(({ caseId }) => ({
        caseId,
        agrees: false,
        reason: 'O caso **não** mede a regra.',
      })),
    }),
  })
  assert.equal(attempt.outcome, 'unknown')
  const text = plain(resultOf(html))
  assert.match(text, /Inconclusivo/)
  assert.match(text, /O revisor discordou\./)
  assert.match(text, /O caso não mede a regra\./)
  // The laboratory proved the case of the reviewer, so only the refused one loses the colour.
  const refused = attempt.cases.find(({ status }) => status === 'unknown')
  assert.ok(refused)
  const shown = between(html, `id="case-${refused.spec.id}"`, '<details class="v2-case')
  assert.match(shown, /v2-readings/)
  assert.doesNotMatch(shown, /v2-off|v2-differs/)
})

test('approved cases do not claim more than what was tested', async (t) => {
  const { attempt, html } = await run(t, {
    plan: () => answer(single),
    challenge: () => answer({ ...single, title: 'Outra venda' }),
  })
  assert.equal(attempt.outcome, 'passed')
  const text = plain(resultOf(html))
  assert.match(text, /Critérios atendidos nos casos testados/)
  assert.match(text, /O sintoma relatado não apareceu nestes testes/)
  assert.doesNotMatch(text, /não comprova o sintoma/)
})

test('marks of an agent become formatting and its other characters stay', async (t) => {
  assert.equal(
    prose('## Título\n**forte** & <b> 2 * 3'),
    '<p class="v2-literal"><strong>Título</strong>\n<strong>forte</strong> &amp; &lt;b&gt; 2 * 3</p>',
  )
  const analysis = '**Risco** no reenvio.'
  const { html } = await run(t, {
    analyze: () => ({ analysis, impact: [], assignments: [{ executor: 1, focus: 'Foco' }] }),
  })
  const shown = html.replace(/<pre>[\s\S]*?<\/pre>/g, '')
  assert.doesNotMatch(shown, /\*\*/)
  assert.ok(html.includes(analysis), 'the whole answer keeps the original')
})

/* ------------------------------------------------- layers, impact and limits */

test('a layer is only verified by a record of it', async (t) => {
  const { attempt } = await run(t)
  const verified = (proofs: Proof[] | undefined) =>
    layersOf(attempt, proofs).flatMap(({ name, verified: isRead }) => (isRead ? [name] : []))
  assert.deepEqual(verified(undefined), ['Banco do laboratório'])
  const step = { shown: true, exchanges: [{}] }
  const proof = { caseId: 'CT-01', steps: [step] } as unknown as Proof
  assert.deepEqual(verified([proof]), [
    'Tela do produto',
    'Serviço usado pela tela',
    'Banco do laboratório',
  ])
  const nothing: AttemptView = { ...attempt, cases: [], reviewCases: [] }
  assert.ok(layersOf(nothing, []).every((layer) => !layer.verified))
})

test('limits name the case and leave out the failures that the page shows', async (t) => {
  const { attempt } = await run(t)
  const [first] = attempt.cases
  assert.ok(first)
  const limits = [
    `${first.spec.id} sem conclusão: Faltou tempo.`,
    'RV-01, caso do revisor, falhou: Dois.',
    'RV-02, caso do revisor, ficou sem conclusão: Três.',
    `A evidência de ${first.spec.id} não confere com o registro.`,
    'CT-99 não foi concluído.',
  ]
  const rules = [{ id: 'FIN-047', title: 'Prazo' }]
  const divergent = { ...attempt, limits: ['FIN-047 tem fontes divergentes.'] }
  assert.deepEqual(limitTexts(divergent, rules), ['A regra “Prazo” tem fontes divergentes.'])
  assert.deepEqual(limitTexts({ ...attempt, limits }), [
    `“${first.spec.title}” sem conclusão: Faltou tempo.`,
    'Um caso do revisor ficou sem conclusão: Três.',
    `A evidência de “${first.spec.title}” não confere com o registro.`,
    'CT-99 não foi concluído.',
  ])
})

test('impact and criteria use only cases with a conclusion', async (t) => {
  const { attempt } = await run(t)
  const cases = [...attempt.cases, ...(attempt.reviewCases ?? [])]
  const points = checkedPoints(cases)
  assert.deepEqual(points.get('Solicitações de estorno'), { right: 1, different: 2 })
  const open = cases.map((item) => ({ ...item, status: 'unknown' as const }))
  assert.equal(checkedPoints(open).size, 0)
  assert.match(criterionMark(attempt, 1), /Casos vinculados passaram/)
  const linked = cases.map((item) => ({ ...item, spec: { ...item.spec, rule: 'aceite-2' } }))
  assert.match(
    criterionMark({ ...attempt, cases: linked, reviewCases: [] }, 2),
    /Falha em caso vinculado/,
  )
  assert.match(criterionMark(attempt, 9), /Sem caso ligado/)
  assert.match(criterionMark({ ...attempt, cases: open, reviewCases: [] }, 1), /Sem conclusão/)
  const limits = ['Critério 1 sem demonstração. Falta verificar o saldo.']
  assert.match(criterionMark({ ...attempt, limits }, 1), /Sem conclusão/)
})

test('the evidence in a finding cannot substitute another round or an interrupted recording', async (t) => {
  const { attempt } = await run(t)
  const failed = attempt.cases.find((item) => item.status === 'failed')
  assert.ok(failed)
  const result = failed.results.findLast(
    (item) => item.role === 'executor' && !item.evidence.matches,
  )
  assert.ok(result)
  const proof = {
    attempt: attempt.id,
    version: attempt.version,
    generation: attempt.generation,
    caseId: failed.spec.id,
    role: result.role,
    round: result.round,
    evidenceDigest: result.digest,
    state: 'complete',
  } as Proof
  assert.equal(matchingProof(attempt, failed, [proof]), proof)
  assert.equal(
    matchingProof(attempt, failed, [
      { ...proof, round: result.round + 1 },
      { ...proof, state: 'interrupted' },
    ]),
    undefined,
  )
})

test('a damaged result cannot supply the headline or a passing check', async (t) => {
  const { missions, attempt, id } = await run(t)
  const damaged = attempt.cases.filter((item) => item.status === 'failed')
  assert.ok(damaged.length)
  const limits = damaged.map((item) => `A evidência de ${item.spec.id} não confere.`)
  const cases = attempt.cases.map((item) =>
    item.status === 'failed'
      ? {
          ...item,
          results: item.results.map((r) => ({
            ...r,
            evidence: { ...r.evidence, observed: 'DADO ADULTERADO' },
          })),
        }
      : item,
  )
  t.mock.method(missions, 'attempt', () => ({ ...attempt, cases, limits, reviewCases: [] }))
  const page = render(missions, id)
  assert.doesNotMatch(resultOf(page), /DADO ADULTERADO|A venda gerou|Defeito do produto/)
  assert.match(resultOf(page), /Inconclusivo/)
})

test('an ended investigation without a plan or with a stopped replay has no dead links or active cases', async (t) => {
  const { missions, attempt, id } = await run(t)
  const stopped: AttemptView = {
    ...attempt,
    cases: [],
    reviewCases: [],
    plans: [],
    outcome: 'unknown',
  }
  t.mock.method(missions, 'attempt', () => stopped)
  const empty = render(missions, id)
  assert.doesNotMatch(empty, /href="[^"]*#plan"/)
  const [first] = attempt.cases
  assert.ok(first)
  stopped.cases = [{ ...first, status: 'analysis' }]
  const interrupted = render(missions, id, { cases: 'open' })
  assert.match(interrupted, /class="v2-case[^"]*"/)
  assert.match(interrupted, /1 sem conclusão/)
  assert.doesNotMatch(interrupted, /Repetindo a falha|Nenhum caso nesta situação/)
})

test('a case that did not run shows its plan and never an obtained value', async (t) => {
  const { attempt } = await run(t)
  const [item] = attempt.cases
  assert.ok(item)
  const waiting: CaseView = { ...item, status: 'pending', results: [] }
  const html = caseList({ ...attempt, cases: [waiting], reviewCases: [] }, {}, '')
  assert.match(html, /Ainda não executado|Não executado/)
  assert.match(html, /Solicitações de estorno/)
  assert.doesNotMatch(html, /v2-off/)
  assert.match(html, /1 caso: 1 não executado/)
})

test('the page of a case and the list show the same content', async (t) => {
  const { missions, id, attempt } = await run(t)
  const failed = attempt.cases.find(({ status }) => status === 'failed')
  assert.ok(failed)
  assert.equal(failed.spec.title, double.title)
  const page = render(missions, id, { tab: 'evidence', case: failed.spec.id })
  for (const text of [
    'O que este teste confere',
    'Passos',
    'Esperado e obtido',
    'Detalhes técnicos',
  ])
    assert.ok(page.includes(text), text)
  const table = /<table class="v2-readings">.*?<\/table>/s.exec(page)?.[0] ?? ''
  assert.ok(table.includes('v2-off'))
  assert.ok(render(missions, id).includes(table))
  const filters = { state: 'waiting', q: '4521' }
  const filtered = render(missions, id, filters)
  assert.match(filtered, /tab=evidence&amp;case=[^"]+&amp;state=waiting&amp;q=4521"/)
  const detail = render(missions, id, { ...filters, tab: 'evidence', case: failed.spec.id })
  assert.ok(detail.includes(`?view=mission&amp;id=${id}&amp;state=waiting&amp;q=4521"`))
})
