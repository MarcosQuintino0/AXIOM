/* What the agents left without proof, and what tells one recorded step from another. */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { AgentCase, AgentTurn } from '../../src/modules/axiom/missions/agent-model.js'
import type { AttemptView } from '../../src/modules/axiom/missions/model.js'
import {
  deliveryView,
  exportDelivery,
  saveDelivery,
} from '../../src/modules/axiom/proofs/delivery.js'
import { readingsOf } from '../../src/modules/axiom/proofs/delivery/limits.js'
import type { DeliveryDesk } from '../../src/modules/axiom/proofs/delivery/model.js'
import type { ProofStep, SaleState } from '../../src/modules/axiom/proofs/model.js'
import { stepFacts } from '../../src/modules/axiom/proofs/steps.js'
import { readZipped } from '../../src/modules/axiom/unzip.js'
import { stepsBlock } from '../../src/modules/axiom/views/proof-parts.js'
import { observed, single } from '../support/agents.js'
import { delivered, delivery, planted } from '../support/axiom-deliveries.js'

const gap = 'Observação vazia ou muito longa ficou sem prova.'
const opinion = 'Faltou repetir em outra base.'
const notes = ['Desconto de R$ 50,00', 'Estorno -99,99', 'Valor final: R$ 0,00 (100%)']
const [create, cancel] = single.steps
assert.ok(create && cancel)
const edits: AgentCase = {
  ...single,
  title: 'Edições seguidas',
  steps: [
    create,
    ...notes.map((note) => ({ action: 'edit-note' as const, sale: 'venda1', note })),
    cancel,
  ],
}
const agreeing = (field: string, value: unknown) => (item: { caseId: string }) => ({
  caseId: item.caseId,
  [field]: value,
})

/** Every case passes, and each agent tells what it could not prove. */
const investigation = (t: Parameters<typeof delivered>[0], summary = gap) =>
  delivered(t, {
    plan: () => ({ summary: 'Plano que não é conclusão.', cases: [edits] }),
    challenge: () => ({ summary: 'Desafio que não é conclusão.', cases: [single] }),
    assess: (asked) => ({
      summary,
      readings: observed(asked).map((item) => ({
        ...agreeing('verdict', 'passed')(item),
        explanation: 'Certo.',
      })),
    }),
    judge: (asked) => ({
      opinion,
      decisions: observed(asked).map((item) => ({
        ...agreeing('agrees', true)(item),
        reason: 'Certo.',
      })),
    }),
  })

const wordOf = async (desk: DeliveryDesk, id: string, digest: string) => {
  const { body } = await exportDelivery(desk, id, 'word', digest)
  return readZipped(body, 'word/document.xml')[0] ?? ''
}
const times = (text: string, part: string) => text.split(part).length - 1

test('the conclusions reach the text and the report once, apart from the limits', async (t) => {
  const { missions, id } = await investigation(t)
  const view = delivery(missions, id)
  assert.deepEqual(
    view.readings.map((item) => item.text),
    [gap, opinion],
  )
  assert.deepEqual(
    view.readings.map((item) => item.title),
    ['Executor 1, leitura dos resultados', 'Revisor, parecer da revisão'],
  )
  assert.ok(!view.limits.some((line) => line.includes(gap) || line.includes(opinion)))
  assert.match(view.text, /É a opinião deles, não uma prova/)
  assert.ok(view.text.includes(`> ${gap}`))
  assert.doesNotMatch(view.text, /que não é conclusão/)
  assert.equal(view.verdict, 'passed')
  assert.doesNotMatch(view.headline, /corrigido|O problema/)

  const body = await wordOf(missions, id, view.digest)
  assert.equal(times(body, gap), 1)
  assert.equal(times(body, opinion), 1)
})

test('a removed or edited conclusion never returns to the report', async (t) => {
  const { missions, id } = await investigation(t)
  const { digest } = delivery(missions, id)
  const text = 'Texto da pessoa.\n\nExecutor 1, leitura dos resultados: resumida por mim.'
  const saved = saveDelivery(missions, id, { text, attachments: [], digest })
  assert.equal(saved.text, text)
  const body = await wordOf(missions, id, saved.digest)
  assert.equal(times(body, gap), 0)
  assert.equal(times(body, opinion), 0)
  assert.equal(times(body, 'resumida por mim'), 1)
})

test('a conclusion with private data can be saved and shows none of it', async (t) => {
  const local = 'http://localhost:4100/painel'
  const { missions, id } = await investigation(t, `${gap} Veja ${local} com ${planted}.`)
  const view = delivery(missions, id)
  assert.ok(view.text.includes(gap))
  for (const secret of [local, planted]) assert.ok(!view.text.includes(secret))
  saveDelivery(missions, id, { text: view.text, attachments: [], digest: view.digest })
})

test('only the last accepted conclusion counts, and the quotes stay bounded', async (t) => {
  const { missions, id } = await investigation(t)
  const attempt = missions.attempt(id)
  const turn = attempt?.turns?.find((item) => item.task === 'assess')
  assert.ok(attempt && turn)
  const answered = (summary: string, more: Partial<AgentTurn> = {}): AgentTurn => ({
    ...turn,
    answer: { task: 'assess', summary, readings: [] },
    ...more,
  })
  const read = (turns: AgentTurn[]) => readingsOf({ ...attempt, turns })
  assert.deepEqual(
    read([
      answered('Primeira.'),
      answered('Final.'),
      answered('Recusada.', { state: 'rejected' }),
      { ...turn, answer: undefined, state: 'failed', text: 'Texto solto.' },
    ]).map((item) => item.text),
    ['Final.'],
  )
  const { turns: _turns, ...simulated }: AttemptView = attempt
  assert.deepEqual(readingsOf(simulated), [])

  const long = [1, 2, 3].map((number) =>
    answered('x'.repeat(12_000), { role: { ...turn.role, number } }),
  )
  assert.equal(read(long).length, 3)
  assert.ok(read(long).every((item) => item.text.endsWith('na página da investigação.]')))
  const desk: DeliveryDesk = {
    catalog: missions.catalog,
    proofs: missions.proofs,
    attempt: (wanted) => (wanted === id ? { ...attempt, turns: long } : missions.attempt(wanted)),
  }
  assert.ok((deliveryView(desk, id)?.text.length ?? Infinity) < 20_000)
})

test('repeated edits are told apart in the delivery and on the page', async (t) => {
  const { missions, id } = await investigation(t)
  const steps = delivery(missions, id).cases.find((item) => item.id === 'CT-01')?.steps ?? []
  const edited = steps.filter((step) => step.startsWith('Salvar a observação'))
  assert.equal(new Set(edited).size, notes.length)
  for (const [index, note] of notes.entries()) {
    // The synthetic capture has no request, so the text is named as a reading.
    assert.ok(edited[index]?.includes(`Texto lido na venda depois do passo: "${note}"`))
    assert.match(edited[index] ?? '', /Saldo de V-\d+ antes e depois: R\$ 150$/)
  }
  assert.match(steps.at(-1) ?? '', /Saldo de V-\d+ antes: R\$ 150, depois: R\$ 0$/)
  const proof = missions.proofs?.of(id).find((item) => item.caseId === 'CT-01')
  assert.ok(proof)
  assert.match(stepsBlock(proof, undefined), /&quot;Estorno -99,99&quot;/)
})

const sale: SaleState = {
  id: 'V-1',
  payment: 'P-1',
  cents: 100,
  date: '2026-12-20',
  state: 'paid',
  note: 'Texto salvo',
  installments: [100],
  refunds: [],
  movements: [{ id: 'M-1', cents: 100, time: '' }],
  history: [],
  receipts: [],
}
const edit: ProofStep = {
  index: 1,
  label: 'Salvar a observação da venda V-1',
  kind: 'edit-note',
  requests: 1,
  origin: 'performed',
  shown: true,
  started: '',
  ended: '',
  before: [],
  after: [sale],
  exchanges: [],
}
const sending = (observacao: string): ProofStep => ({
  ...edit,
  exchanges: [
    { method: 'GET', path: '/vendas/V-1', status: 200, ms: 1, request: {}, response: {} },
    {
      method: 'POST',
      path: '/api/vendas/V-1/observacao',
      status: 200,
      ms: 1,
      request: { observacao },
      response: {},
    },
  ],
})

test('the typed text comes from the request, and a hidden one is told', () => {
  assert.deepEqual(stepFacts(sending('Digitado')), ['Texto enviado: "Digitado"'])
  assert.deepEqual(stepFacts(sending('')), ['Texto enviado: vazio'])
  for (const secret of ['[texto ocultado]', 'Cliente [dado oculto]', 'senha: abc', 'a@b.com'])
    assert.deepEqual(stepFacts(sending(secret)), ['Texto enviado: oculto pela proteção de dados'])
  assert.match(stepFacts(sending('y'.repeat(500)))[0] ?? '', /^.{200,240}…" \(cortado aqui\)$/)
  assert.deepEqual(stepFacts({ ...edit, requests: 2 }), ['O texto enviado não foi gravado'])
  assert.deepEqual(stepFacts({ ...edit, after: [] }), ['O texto enviado não foi gravado'])
})

test('a balance that moved shows both readings, and a recovered step claims none', () => {
  const moved = { ...sale, movements: [...sale.movements, { id: 'M-2', cents: -300, time: '' }] }
  const cancel: ProofStep = { ...edit, kind: 'cancel-sale', before: [sale], after: [moved] }
  assert.deepEqual(stepFacts(cancel), ['Saldo de V-1 antes: R$ 1, depois: -R$ 2'])
  assert.deepEqual(stepFacts({ ...cancel, origin: 'recovered' }), [])
  assert.deepEqual(stepFacts({ ...cancel, before: [] }), [])
})
