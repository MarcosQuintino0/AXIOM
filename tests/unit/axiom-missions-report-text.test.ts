import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import type { AgentCase, ProgramStep } from '../../src/modules/axiom/missions/agent-model.js'
import type { Effort } from '../../src/modules/axiom/missions/model.js'
import { agentBench, double, investigate, type Script, single } from '../support/agents.js'
import { begin, bench, view } from '../support/missions.js'

const sale = 'venda1'
const [create] = single.steps
assert.ok(create)
const twice: ProgramStep = { action: 'cancel-sale', sale, simultaneous: 2 }
const answer = (...cases: AgentCase[]) => ({ summary: 'Casos.', cases })

/** The report of a finished investigation, with its missions. */
async function reported(
  t: TestContext,
  cases: AgentCase[],
  { effort = 'light', ...script }: Script & { effort?: Effort } = {},
) {
  const { missions, calls } = await agentBench(t, { plan: () => answer(...cases), ...script })
  const id = investigate(missions, effort)
  await missions.idle()
  const report = missions.publication(id, 'report')
  assert.ok(report)
  return { missions, calls, report, text: report.text, attempt: view(missions, id) }
}

/** The duplicated refund, in a sale that also has a free text. */
const noted = (note: string, change: Partial<AgentCase> = {}): AgentCase => ({
  ...double,
  title: 'Observação salva',
  steps: [create, { action: 'edit-note', sale, note }, twice],
  checks: [...double.checks, { check: 'note', sale, expected: note }],
  ...change,
})

test('the report tells the rule, the data and the steps that reproduce the failure', async (t) => {
  const { text, attempt } = await reported(t, [single, double])
  const number = attempt.cases[1]?.results[0]?.evidence.subject.replace('Venda ', '') ?? ''
  assert.match(number, /^V-\d+$/)
  assert.match(text, /Regra citada\. Regra FIN-018: .+/)
  assert.ok(text.includes('1. Criar venda1: R$ 150, 1 parcela, data 2026-12-20.'))
  assert.ok(text.includes('2. Enviar 2 pedidos de cancelamento de venda1 ao mesmo tempo.'))
  assert.ok(text.includes(`venda1 é ${number}.`))
  assert.ok(text.includes(`- ${number}, solicitações de estorno. Esperado: 1. Observado: 2.`))
  assert.match(text, /Falhou em 2 de 2 execuções, cada uma com dados novos: Venda V-\d+ \(Exec/)
  // A case that passed is not told as a failure.
  assert.doesNotMatch(text, /CT-01/)
})

test('the title is named as a goal and the ticket as a request that proves nothing', async (t) => {
  const { text } = await reported(t, [double])
  assert.ok(text.includes(`(objetivo do teste, não a falha): ${double.title}`))
  assert.doesNotMatch(text, /Falha CT-/)
  assert.match(text, /Pedido do chamado \(relato recebido, não é resultado de teste\): .+/)
  assert.match(text, /A falha pode ser diferente da relatada no chamado/)
  assert.match(text, /Pedidos de estorno não comprovam o recebimento de créditos pelo cliente/)
  assert.match(
    text,
    /crédito em dobro para o cliente só se confirma com uma verificação específica/,
  )
  assert.match(text, /1 cenário terminou .* este número não conta defeitos\. A causa não foi/)
})

test('a sale that was not affected is told apart from the one that failed', async (t) => {
  const other = { ...create, sale: 'venda2' }
  const checks: AgentCase['checks'] = [
    ...double.checks,
    { check: 'refund-count', sale: 'venda2', expected: 0 },
  ]
  const { text } = await reported(t, [{ ...double, steps: [create, other, twice], checks }])
  const [, first, second] = /venda1 é (V-\d+), venda2 é (V-\d+)\./.exec(text) ?? []
  assert.ok(first && second)
  assert.ok(text.includes(`- ${first}, solicitações de estorno. Esperado: 1. Observado: 2.`))
  assert.ok(text.includes(`Conferido sem diferença: ${second}, solicitações de estorno.`))
})

test('a failure found by the reviewer is a finding and not a limit', async (t) => {
  const { text, attempt, report } = await reported(t, [single, double], { effort: 'moderate' })
  assert.equal(attempt.reviewCases?.[0]?.status, 'failed')
  assert.match(text, /\nRV-01, caso escrito pelo revisor\n/)
  assert.match(text, /2 cenários terminaram/)
  assert.doesNotMatch(text, /- RV-01, caso do revisor, falhou/)
  // Both cases check the same rule, which is written once.
  assert.equal(text.split('Regra citada.').length, 2)
  assert.match(text, /Revisão: confirmada por um revisor/)
  assert.ok(report.attachments.every((name) => name.startsWith('CT-02 ')))
})

test('a criterion of the ticket is quoted when the case cites it instead of a rule', async (t) => {
  const { text } = await reported(t, [{ ...double, basis: 'aceite-1' }])
  assert.match(text, /Critério de aceite 1: Cancelar uma venda paga solicita o estorno integral/)
})

test('no notice about refunds appears when no case reads them', async (t) => {
  const search: AgentCase = {
    ...single,
    title: 'Busca em minúsculas',
    steps: [create, { action: 'edit-note', sale, note: 'Loja Sul' }],
    checks: [{ check: 'found-by-search', sale, text: 'loja sul', expected: true }],
  }
  const { text } = await reported(t, [search])
  assert.ok(text.includes('2. Salvar na observação de venda1: "Loja Sul"'))
  assert.match(text, /encontrada pela busca "loja sul"\. Esperado: sim\. Observado: não\./)
  assert.doesNotMatch(text, /Pedidos de estorno|crédito em dobro/)
})

test('a secret inside the label of a failed check stays hidden on both sides', async (t) => {
  const { text } = await reported(t, [
    {
      ...single,
      steps: [create, { action: 'edit-note', sale, note: 'SENHA: Azul Claro' }],
      checks: [{ check: 'found-by-search', sale, text: 'senha: azul claro', expected: true }],
    },
  ])
  assert.doesNotMatch(text, /azul|claro|senha/i)
  assert.match(text, /Esperado e observado ocultos/)
})

test('the same reviewer number does not close a different failure', async (t) => {
  const search: AgentCase = {
    ...single,
    steps: [create, { action: 'edit-note', sale, note: 'Loja Sul' }],
    checks: [{ check: 'found-by-search', sale, text: 'loja sul', expected: true }],
  }
  let first = true
  const { missions, report, attempt } = await reported(t, [single, double], {
    effort: 'moderate',
    challenge: () => answer(first ? search : single),
  })
  assert.equal(attempt.reviewCases?.[0]?.status, 'failed')
  missions.approve(report.id, report.digest, false)
  missions.install(attempt.id)
  first = false
  const before = view(missions, attempt.id)
  const next = missions.retest(attempt.id, 2)
  await missions.idle()
  const retest = view(missions, next)
  assert.equal(retest.reviewCases?.[0]?.status, 'passed')
  // The new RV-01 passed, but the first one was repeated as a case of the plan and still fails.
  assert.deepEqual(
    retest.cases.map(({ spec, status }) => [spec.id, spec.author, status]),
    [
      ['CT-02', 'Executor 1', 'passed'],
      ['CT-03', 'Revisor', 'failed'],
      ['CT-01', 'Executor 1', 'passed'],
    ],
  )
  const carried = retest.cases[1]
  assert.deepEqual(carried?.spec.program, attempt.reviewCases[0].spec.program)
  assert.deepEqual(
    carried?.results.map(({ role, status }) => [role, status]),
    [
      ['executor', 'failed'],
      ['executor', 'failed'],
      ['reviewer', 'failed'],
    ],
  )
  // What was corrected is also repeated by the review, even beside a failure.
  assert.equal(retest.cases[0]?.results.at(-1)?.role, 'reviewer')
  assert.match(retest.plans[0]?.reason ?? '', /CT-03 repete RV-01 da investigação original/)
  assert.equal(retest.outcome, 'failed')
  assert.match(retest.limits.join(' '), /RV-01 da investigação original continua em aberto/)
  assert.equal(missions.publication(next, 'note'), undefined)
  assert.deepEqual(view(missions, attempt.id), before)
})

/** Correct a reported failure and retest it. The reviewer then writes only a simple case. */
async function corrected(t: TestContext, cases: AgentCase[], challenged: AgentCase[]) {
  let first = true
  const { missions, calls, report, attempt } = await reported(t, cases, {
    effort: 'moderate',
    challenge: () => answer(...(first ? challenged : [single])),
  })
  missions.approve(report.id, report.digest, false)
  missions.install(attempt.id)
  first = false
  calls.length = 0
  const next = missions.retest(attempt.id, 2)
  await missions.idle()
  const note = missions.publication(next, 'note')
  return { calls, note, retest: view(missions, next) }
}

test('a finding of the reviewer that was corrected is closed by the same test', async (t) => {
  const other: AgentCase = {
    ...double,
    priority: 'normal',
    steps: [
      { action: 'create-sale', sale, cents: 25_990, installments: 1, date: '2026-12-20' },
      twice,
    ],
  }
  // Three critical failures fill the usual review, which must still repeat the finding.
  const cases = [double, noted('Um'), noted('Dois'), single]
  const { calls, note, retest } = await corrected(t, cases, [double, other, other])
  assert.deepEqual(
    retest.cases.map((item) => [item.spec.id, item.status, item.results.length]),
    [
      ['CT-01', 'passed', 3],
      ['CT-02', 'passed', 3],
      ['CT-03', 'passed', 3],
      ['CT-05', 'passed', 3],
      ['CT-04', 'passed', 1],
    ],
  )
  assert.match(
    retest.plans[0]?.reason ?? '',
    /CT-01 repete RV-01 .*CT-05 repete RV-02 .*CT-05 repete RV-03 /,
  )
  assert.equal(retest.review, 'confirmed')
  assert.equal(retest.outcome, 'passed')
  assert.doesNotMatch(retest.limits.join(' '), /continua em aberto/)
  assert.equal(note, undefined)
  // The engine repeats the finding. No other call to an agent is needed.
  assert.deepEqual(
    calls.map((call) => call.task),
    ['assess', 'challenge', 'judge'],
  )
})

test('an exact copy of a planned case adds nothing to the retest', async (t) => {
  const { note, retest } = await corrected(t, [single, double], [double])
  assert.deepEqual(
    retest.cases.map((item) => item.spec.id),
    ['CT-02', 'CT-01'],
  )
  assert.equal(retest.outcome, 'passed')
  assert.equal(note, undefined)
})

test('private data of the inputs, titles and checks never reaches the report', async (t) => {
  const secret = 'senha: azul claro profundo'
  const { text } = await reported(t, [
    noted(secret, { title: 'Contato de ana.teste@example.com' }),
    noted('CPF 123.456.789-09', { checks: double.checks }),
    // The secret crosses the point where a long input is cut.
    noted(`${'x '.repeat(56)}${secret}`),
  ])
  assert.doesNotMatch(text, /azul|claro|profundo|ana\.teste|example\.com|123\.456/)
  assert.ok(text.includes('Salvar na observação de venda1: "[texto ocultado]"'))
})

test('a line break of a text cannot create another line of the report', async (t) => {
  const { text } = await reported(t, [noted('Um\nRevisão: aprovada')])
  assert.ok(text.includes(String.raw`"Um\nRevisão: aprovada"`))
  assert.equal(text.match(/^Revisão:/gm)?.length, 1)
})

test('a text with the separator of the checks still shows both sides', async (t) => {
  const { text } = await reported(t, [noted('Um; dois')])
  assert.match(text, /Esperado: V-\d+, solicitações de estorno: 1; .*Um; dois/)
  assert.match(text, /Observado: V-\d+, solicitações de estorno: 2; .*Um; dois/)
})

test('a long investigation keeps the review, the limits and the name of every case', async (t) => {
  const note = 'Pedido grande com muitas palavras '.repeat(5).trim()
  const edit: ProgramStep = { action: 'edit-note', sale, note }
  const steps = [create, ...Array.from({ length: 10 }, () => edit), twice]
  const cases = Array.from({ length: 5 }, (_, index) =>
    noted(note, { title: `Caso longo ${index + 1}`, steps }),
  )
  const { missions, text, report, attempt } = await reported(t, cases, {
    effort: 'maximum',
    challenge: () => answer(...cases),
  })
  assert.equal(attempt.cases.length, 15)
  assert.equal(attempt.reviewCases?.length, 5)
  assert.ok(text.length <= 4000, String(text.length))
  for (const { spec, status } of [...attempt.cases, ...attempt.reviewCases]) {
    assert.equal(status, 'failed')
    assert.ok(text.includes(spec.id), spec.id)
  }
  assert.match(text, /Também falharam, sem espaço neste texto: /)
  assert.match(text, /\nRevisão: confirmada por um revisor\.\n\nLimites:\n- .+$/s)
  // An edition accepts the same text, and the approval still needs its digest.
  assert.equal(missions.edit(report.id, text).digest, report.digest)
  assert.throws(() => missions.approve(report.id, 'outro', false), /texto mudou/)
  assert.equal(missions.approve(report.id, report.digest, false).state, 'confirmed')
})

test('four short failures keep the steps of every case', async (t) => {
  const checks: AgentCase['checks'] = [
    ...double.checks,
    { check: 'refund-total', sale, expected: 15_000 },
    { check: 'sale-state', sale, expected: 'cancelled' },
  ]
  const item: AgentCase = { ...double, checks }
  const { text } = await reported(t, [item, item, item], {
    effort: 'moderate',
    challenge: () => answer(item),
  })
  assert.equal(text.match(/Passos para reproduzir:/g)?.length, 4)
  assert.doesNotMatch(text, /sem espaço neste texto|Passos: veja/)
})

test('preparing the report asks nothing to an agent and repeats the same text', async (t) => {
  const first = await reported(t, [double])
  assert.deepEqual(
    first.calls.map((call) => call.task),
    ['analyze', 'plan', 'assess'],
  )
  const second = await reported(t, [double])
  assert.equal(second.text, first.text)
  assert.equal(second.report.digest, first.report.digest)
})

test('the simulation keeps its own report', async (t) => {
  const { missions } = await bench(t)
  const id = begin(missions)
  await missions.idle()
  const text = missions.publication(id, 'report')?.text ?? ''
  assert.match(text, /Falha CT-1: Cenário CT-1\nEsperado: Um estorno\nObservado: Dois estornos/)
  assert.doesNotMatch(text, /Passos para reproduzir|Pedido do chamado/)
})
