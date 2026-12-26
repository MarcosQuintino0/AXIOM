import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'

import { openLaboratory } from '../../src/modules/axiom/missions/laboratory.js'
import type { LabOperation, LabReceipt } from '../../src/modules/axiom/missions/model.js'
import { beginCapture } from '../../src/modules/axiom/proofs/capture.js'
import { Batch } from '../../src/modules/axiom/proofs/capture/gate.js'
import { hiddenText, publicText } from '../../src/modules/axiom/proofs/capture/records.js'
import {
  answerOf,
  fitsPage,
  labelOf,
  summaryOf,
} from '../../src/modules/axiom/proofs/capture/scenes.js'
import { accessHeader, ProductServer } from '../../src/modules/axiom/proofs/capture/server.js'

const cancel = (key: string, sale = 'V-104'): LabOperation => ({ kind: 'cancel-sale', key, sale })
const receiptOf = ({ key }: LabOperation): LabReceipt => ({
  key,
  sale: 'V-104',
  time: '2026-12-26T12:00:00.000Z',
  text: 'Cancelamento registrado.',
})

function openLab(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-captura-'))
  const laboratory = openLaboratory(join(folder, 'lab'))
  context.after(() => {
    laboratory.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  return { folder, laboratory }
}

/** Server with one sale and an open step that cancels it twice at the same time. */
async function openServer(context: TestContext) {
  const { laboratory } = openLab(context)
  const create = { kind: 'create-sale', key: 'c', cents: 15_000, installments: 1 } as const
  const { sale } = await laboratory.execute('A', { ...create, date: '2026-12-20' })
  const operations = [cancel('secret-key-a', sale), cancel('secret-key-b', sale)]
  const runs: number[] = []
  const batch = new Batch(operations, () => {
    runs.push(operations.length)
    return Promise.all(operations.map((operation) => laboratory.execute('A', operation)))
  })
  const server = new ProductServer(laboratory.reader('A'), '4.18.2', new Set([sale]))
  await server.start()
  context.after(() => server.close())
  server.open(batch)
  const path = `/api/vendas/${sale}/cancelamento`
  const post = (body: object, headers: Record<string, string> = {}, target = path) =>
    fetch(server.origin + target, {
      method: 'POST',
      headers: {
        [accessHeader]: server.token,
        origin: server.origin,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    })
  const good = (pedido: number) => ({ envio: batch.ticket, pedido, campos: {} })
  return { laboratory, server, batch, runs, post, good, sale, path }
}

test('ordinary test text stays readable and private text is hidden', () => {
  for (const text of [
    'Telefone (11) 4000-1234 ramal 27',
    'Atenção: não dobrar a embalagem às 14h',
    'Solicitação de estorno E-41 de R$ 150 registrada.',
    'Pedido da Loja Norte',
  ])
    assert.equal(publicText(text), text)
  for (const text of [
    'token=abc123',
    'senha: segredo',
    'Bearer abcdef123456',
    'https://exemplo.test/?id=1',
    'pessoa@exemplo.test',
    '4111 1111 1111 1111',
    '123.456.789-09',
    'a1b2c3d4e5f6a7b8c9d0e1f2a3b4',
  ])
    assert.equal(publicText(text), hiddenText, text)
})

test('a step waits for every simultaneous request and runs its effect once', async () => {
  const operations = [cancel('a'), cancel('b')]
  let runs = 0
  const batch = new Batch(operations, () => {
    runs++
    return Promise.resolve(operations.map(receiptOf))
  })
  const first = batch.arrive(0)
  await pause(30)
  assert.equal(runs, 0)
  const second = batch.arrive(1)
  assert.equal((await first).key, 'a')
  assert.equal((await second).key, 'b')
  await batch.settle()
  assert.equal(runs, 1)
})

test('a request that already arrived is released when the engine goes on without the page', async () => {
  const operations = [cancel('a'), cancel('b')]
  let runs = 0
  const batch = new Batch(operations, () => {
    runs++
    return Promise.resolve(operations.map(receiptOf))
  })
  const first = batch.arrive(0)
  assert.equal((await batch.settle()).length, 2)
  assert.equal((await first).key, 'a')
  assert.equal((await batch.arrive(1)).key, 'b')
  assert.equal(runs, 1)
})

test('only equal cancellations may share one click', () => {
  const note: LabOperation = { kind: 'edit-note', key: 'n', sale: 'V-104', note: 'Olá' }
  assert.equal(fitsPage([cancel('a'), cancel('b'), cancel('c')]), true)
  assert.equal(fitsPage([cancel('a'), cancel('b', 'V-105')]), false)
  assert.equal(fitsPage([note, note]), false)
  assert.equal(fitsPage([]), false)
  assert.equal(
    labelOf([cancel('a'), cancel('b')]),
    'Cancelar a venda V-104, 2 pedidos ao mesmo tempo',
  )
})

test('the caption does not take a movement of the system for money of the customer', () => {
  const time = '2026-12-26T12:00:00.000Z'
  const paid = { id: 'M-1', cents: 15_000, time }
  const records = {
    ...{ sale: 'V-104', payment: 'P-77', cents: 15_000, date: '2026-12-20', note: '' },
    ...{ installments: [15_000], history: [], receipts: [] },
  }
  const refunds = ['E-41', 'E-42'].map((id) => ({ id, cents: 15_000, time }))
  const movements = [paid, { id: 'M-2', cents: -15_000, time }]
  assert.deepEqual(summaryOf({ ...records, state: 'cancelled', balance: 0, refunds, movements }), {
    text: 'Venda V-104 cancelada · saldo R$ 0 · 2 solicitações de estorno · 1 movimento de −R$ 150',
    detail: 'Registros do sistema. Crédito ao cliente não verificado.',
  })
  const before = { ...records, balance: 15_000, refunds: [], movements: [paid] }
  assert.deepEqual(summaryOf({ ...before, state: 'paid' }), {
    text: 'Venda V-104 paga · saldo R$ 150',
    detail: 'Registros lidos do sistema.',
  })
})

test('the answer caption counts what was accepted and warns about old records', () => {
  const both = answerOf(2, 2, false)
  assert.equal(both.text, 'O sistema respondeu aos 2 pedidos')
  assert.match(both.detail ?? '', /Registros ainda não atualizados/)
  assert.equal(answerOf(1, 2, false).text, 'O sistema confirmou 1 de 2 pedidos')
  assert.equal(answerOf(0, 1, true).text, 'O sistema confirmou 0 de 1 pedido')
})

test('the local API answers only the browser of the capture', async (context) => {
  const { server, post, good, runs, path } = await openServer(context)
  assert.equal((await fetch(server.origin + '/vendas')).status, 403)
  const wrong = { [accessHeader]: 'x'.repeat(server.token.length) }
  assert.equal((await fetch(server.origin + '/vendas', { headers: wrong })).status, 403)
  assert.equal((await post(good(0), { origin: 'http://127.0.0.1:1' })).status, 403)
  assert.equal((await post(good(0), { 'content-type': 'text/plain' })).status, 403)
  const status = await new Promise((resolve, reject) => {
    const headers = { [accessHeader]: server.token, host: 'mercado.test' }
    httpRequest(server.origin + path, { headers }, (answer) => {
      answer.resume()
      resolve(answer.statusCode)
    })
      .on('error', reject)
      .end()
  })
  assert.equal(status, 403)
  assert.deepEqual(runs, [])
  // A refused caller leaves no trace, because nothing of it belongs to the test.
  assert.deepEqual(server.drain(), [])
})

test('the local API accepts only the requests of the open step, once each', async (context) => {
  const { server, laboratory, post, good, runs, sale, batch } = await openServer(context)
  const bad: [object, number, string?][] = [
    [{ ...good(0), envio: 'other' }, 403],
    [{ ...good(0), extra: 1 }, 403],
    [{ ...good(0), campos: { observacao: 'x' } }, 409],
    [good(2), 409],
    [good(0), 409, `/api/vendas/${sale}/comprovante`],
    [good(0), 409, '/api/vendas/V-999/cancelamento'],
  ]
  for (const [body, status, target] of bad)
    assert.equal((await post(body, {}, target)).status, status, JSON.stringify(body))
  assert.deepEqual(runs, [])
  const first = post(good(0))
  await pause(50)
  assert.equal((await post(good(0))).status, 409)
  assert.deepEqual(runs, [])
  const answers = await Promise.all([first, post(good(1))])
  assert.deepEqual(
    answers.map((answer) => answer.status),
    [200, 200],
  )
  assert.deepEqual(runs, [2])
  const payment = laboratory.reader('A').sale(sale)?.payment ?? ''
  assert.equal(laboratory.reader('A').refunds(payment).length, 2)
  const text = JSON.stringify([server.drain(), await Promise.all(answers.map((one) => one.text()))])
  for (const secret of ['secret-key', server.token, batch.ticket])
    assert.equal(text.includes(secret), false)
  server.open(undefined)
  assert.equal((await post(good(0))).status, 403)
  assert.deepEqual(runs, [2])
})

test('without a browser the case still runs once and the report says what is missing', async (context) => {
  const { folder, laboratory } = openLab(context)
  const capture = await beginCapture({
    folder: join(folder, 'media'),
    reader: laboratory.reader('A'),
    version: '4.18.2',
    base: 'A',
    caseId: 'CT-01',
    role: 'executor',
    round: 1,
    purpose: 'check',
    openBrowser: () => Promise.reject(new Error('C:\\private\\path')),
  })
  let runs = 0
  const create = { kind: 'create-sale', key: 'k-1', cents: 100, installments: 1 } as const
  const [receipt] = await capture.perform([{ ...create, date: '2026-12-20' }], async () => {
    runs++
    return [await laboratory.execute('A', { ...create, date: '2026-12-20' })]
  })
  const lost = new Error('lost answer')
  await assert.rejects(
    capture.perform([cancel('k-2', receipt?.sale)], () => Promise.reject(lost)),
    (error) => error === lost,
  )
  const report = await capture.finish()
  assert.equal(runs, 1)
  assert.equal(report.status, 'unavailable')
  assert.match(report.gaps.join(' '), /navegador não abriu/)
  assert.deepEqual(
    report.steps.map((step) => [step.kind, step.shown]),
    [
      ['create-sale', false],
      ['cancel-sale', false],
    ],
  )
  assert.equal(report.steps[0]?.after?.balance, 100)
  const trace = readFileSync(join(folder, 'media', 'trace.json'), 'utf8')
  for (const secret of ['k-1', 'k-2', 'private']) assert.equal(trace.includes(secret), false)
  assert.equal(await capture.finish(), report)
})
