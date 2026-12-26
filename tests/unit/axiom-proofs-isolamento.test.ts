import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { openLaboratory } from '../../src/modules/axiom/missions/laboratory.js'
import { formOf } from '../../src/modules/axiom/proofs/capture/gate.js'
import {
  hiddenText,
  outsideGap,
  publicText,
} from '../../src/modules/axiom/proofs/capture/records.js'
import { accessHeader, ProductServer } from '../../src/modules/axiom/proofs/capture/server.js'
import { protect } from '../../src/modules/axiom/proofs/protect.js'
import {
  assertOnly,
  isolationRecord,
  plantOthers,
  salesOf,
  sentinel,
} from '../support/axiom-isolation.js'
import { completeOf, investigate, investigateAgain, openProofs } from '../support/axiom-proofs.js'
import { until } from '../support/missions.js'

const textOf = (value: unknown) => JSON.stringify(value)

test('the page hides everything that the central mask hides', () => {
  for (const text of [
    'Cliente 12345678909',
    'CPF 123.456.789-09',
    '12.345.678/0001-95',
    '12345678000195',
    'Anexo em C:\\Users\\maria\\nota.txt',
    'Anexo em c:/Users/maria/nota.txt',
    'Anexo em /home/maria/nota.txt',
  ]) {
    assert.notEqual(protect(text), text)
    assert.equal(publicText(text), hiddenText, text)
    // The form is compared with this value, so the page cannot even type the original.
    const form = formOf({ kind: 'edit-note', key: 'k', sale: 'V-1', note: text })
    assert.deepEqual(form, { observacao: hiddenText })
  }
})

/** Page server of an execution that owns one sale, in a base with sales of others. */
async function openPages(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-isolamento-'))
  const lab = openLaboratory(folder)
  t.after(() => {
    lab.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  await plantOthers(lab)
  const sold = { kind: 'create-sale', key: 'mine', cents: 100, installments: 1 } as const
  const { sale } = await lab.execute('A', { ...sold, date: '2026-12-03' })
  const server = new ProductServer(lab.reader('A'), '4.18.2', new Set([sale]))
  await server.start()
  t.after(() => server.close())
  const get = async (path: string) => {
    const answer = await fetch(server.origin + path, { headers: { [accessHeader]: server.token } })
    return { status: answer.status, body: await answer.text(), exchange: server.drain()[0] }
  }
  const others = lab.reader('A').search(sentinel)
  assert.equal(others.length, 3)
  return { get, sale, others }
}

test('a media size equal to an outside sale is not a leak, but its value anywhere else is', () => {
  const owned = new Set(['V-1'])
  const media = [{ bytes: 98765, sha256: 'file', kind: 'video' }]
  const sizes = new Map([['file', 98765]])
  const check = (extra: object) =>
    assertOnly(owned, isolationRecord({ media, ...extra }, sizes), 'record')
  check({ cents: 15000 })
  for (const field of [
    { cents: 98765 },
    { label: 'R$ 987,65' },
    { note: sentinel },
    { sale: 'V-2' },
    { response: { bytes: 98765 } },
    { media: [{ ...media[0], label: 'R$ 987,65' }] },
    { media: [{ bytes: 98765, sha256: 'unverified' }] },
  ])
    assert.throws(() => check(field), assert.AssertionError)
  assert.throws(() => check({ media: [{ bytes: 100, sha256: 'file' }] }), assert.AssertionError)
})

test('the first page is empty, and the page of a foreign sale does not exist', async (t) => {
  const { get, sale, others } = await openPages(t)
  const home = await get('/vendas')
  assert.equal(home.status, 200)
  assert.doesNotMatch(home.body, /V-\d|encontrada|SENTINELA/)
  assert.deepEqual(home.exchange?.response, {})
  assert.equal((await get(`/vendas/${sale}`)).status, 200)
  for (const { id } of others) {
    const refused = await get(`/vendas/${id}`)
    assert.equal(refused.status, 404)
    assertOnly(new Set([sale]), textOf(refused), id)
  }
})

test('a search counts foreign sales without telling which ones', async (t) => {
  const { get, sale } = await openPages(t)
  const period = await get('/vendas?de=01%2F12%2F2026&ate=05%2F12%2F2026')
  assert.match(period.body, /3 vendas encontradas/)
  assert.match(period.body, /Vendas de fora deste teste, sem detalhes na gravação: 2\./)
  assert.deepEqual(period.exchange?.response, { encontradas: 3, vendas: sale, deOutrosTestes: 2 })
  const search = await get('/vendas?busca=loja')
  assert.deepEqual(search.exchange?.response, { encontradas: 3, vendas: '', deOutrosTestes: 3 })
  for (const answer of [period, search]) assertOnly(new Set([sale]), textOf(answer), 'search')
  const typed = await get(`/vendas?busca=${encodeURIComponent('C:\\Users\\maria 12345678909')}`)
  assert.doesNotMatch(textOf(typed), /maria|12345678909/)
})

test('two investigations of the same base never record each other', async (t) => {
  const { desk, lab, sent } = openProofs(t)
  await plantOthers(lab)
  const ids: string[] = []
  for (let run = 0; run < 2; run++) {
    ids.push(run === 0 ? investigate(desk, '4527') : investigateAgain(desk, '4527'))
    await desk.idle()
  }
  assert.equal(new Set(ids).size, 2)
  assert.equal(new Set(ids.map((id) => desk.attempt(id)?.base)).size, 1)
  const owned = ids.map((id) => salesOf(lab, sent, desk, id))
  for (const [at, id] of ids.entries()) {
    assert.equal(desk.attempt(id)?.outcome, 'failed')
    const proofs = desk.proofs?.of(id) ?? []
    assert.equal(proofs.length, 3)
    for (const proof of proofs) {
      assertOnly(owned[at] ?? new Set(), textOf(proof), proof.caseId)
      assert.equal(proof.gaps.filter((gap) => gap === outsideGap).length, 1)
    }
    // Both failures find the same foreign sales, which must not make them look like one execution.
    const [first, again] = completeOf(desk, id, 'CT-02')
    assert.equal(again?.reproduces, first?.id)
    const search = first?.steps.find((step) => step.kind === 'search')
    assert.match(search?.label ?? '', /: 3 vendas encontradas, 3 de fora deste teste$/)
    assert.deepEqual(search?.after, [])
  }
  const found = ids.map((id) => {
    const [proof] = completeOf(desk, id, 'CT-01')
    return proof?.steps.find((step) => step.kind === 'search')
  })
  // The second one also finds the sale of the first one, and only counts it.
  assert.match(found[0]?.label ?? '', /: 4 vendas encontradas, 3 de fora/)
  assert.match(found[1]?.label ?? '', /: 5 vendas encontradas, 4 de fora/)
  for (const step of found) assert.equal(step?.after.length, 1)
})

test('after a restart the period still has every sale of the execution and no other', async (t) => {
  const { desk, lab, sent, start } = openProofs(t)
  await plantOthers(lab)
  sent.length = 0
  const execute = lab.execute.bind(lab)
  let drop = () => {}
  // The session is lost while the third sale is being created, and then the panel closes.
  lab.execute = (base, operation) => {
    if (sent.length === 2) drop()
    return execute(base, operation)
  }
  const id = investigate(desk, '4522')
  drop = () => desk.drop(id)
  await until(() => sent.length >= 3)
  await desk.close()
  const again = start()
  await again.desk.idle()
  const all = [...sent, ...again.sent]
  assert.equal(new Set(all.map((operation) => operation.key)).size, all.length)
  const owned = salesOf(again.lab, all, again.desk, id)
  assert.equal(owned.size, 4)
  const proofs = again.desk.proofs?.of(id) ?? []
  for (const proof of proofs) assertOnly(owned, textOf(proof), proof.state)
  const [complete] = completeOf(again.desk, id, 'CT-01')
  assert.ok(complete)
  assert.ok(complete.steps.some((step) => step.origin === 'recovered'))
  const period = complete.steps.find((step) => step.kind === 'period')
  assert.equal(period?.after.length, 2)
  assert.match(period.label, /: 4 vendas encontradas, 2 de fora/)
})
