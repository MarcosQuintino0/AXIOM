import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

import { classify, type Outcome } from '../../src/modules/automation/web/prove/classify.js'
import type { Call, Recording } from '../../src/modules/automation/web/prove/recording.js'
import { deriveSabotages } from '../../src/modules/automation/web/prove/sabotage.js'
import {
  judgeControl,
  judgeRounds,
  judgeSuite,
  judgeTests,
} from '../../src/modules/automation/web/prove/verdict.js'
import { CASE, planText, webSuite } from '../support/web-suite.js'

const call = (over: Partial<Call>): Call => ({
  metodo: 'POST',
  caminho: '/api/items',
  origem: 'http://127.0.0.1:1',
  escrita: true,
  status: 201,
  tipo: 'application/json',
  enviado: { formato: 'json', campos: { name: 'Ana', total: 10.5, note: '' }, secretos: [] },
  cabecalhos: {},
  corpo: '{}',
  ...over,
})

const recording = (chamadas: Call[], over: Partial<Recording> = {}): Recording => ({
  chamadas,
  digitados: [{ valor: '10,50', opcoes: [] }],
  autorizados: ['app.example.com'],
  tela: 'Ana 42',
  simuladas: [],
  ...over,
})

const names = (chamadas: Call[]) =>
  deriveSabotages(recording(chamadas), new Map()).map(({ name, essential }) => [name, essential])

test('sabotages follow the writes and mark what the test filled as essential', () => {
  assert.deepEqual(names([call({})]), [
    ['nao-grava', true],
    ['campo:total', true],
    ['sucesso-vira-erro', false],
    ['campo:name', false],
  ])
  assert.deepEqual(names([call({ status: 422 })]), [['erro-vira-sucesso', false]])
})

test('a test that simulates a failure is first attacked by a failure that does not happen', () => {
  const simuladas = [{ metodo: 'GET', rota: '/api/items' }]
  const read = call({ metodo: 'GET', escrita: false, status: 500 })
  const [first] = deriveSabotages(recording([read], { simuladas }), new Map())
  assert.equal(first?.name, 'falha-nao-acontece')
  assert.equal(first.endpoint, 'GET /api/items')
  assert.equal(first.essential, true)
  assert.deepEqual(deriveSabotages(recording([read]), new Map()), [])
})

test('hidden identifiers are left alone: they would write into the record of someone else', () => {
  const campos = {
    name: 'Ana',
    customerId: 7,
    'item.id': 'a1',
    id_cliente: 9,
    clienteID: 10.5,
    'user[id]': 3,
  }
  const write = call({ enviado: { formato: 'json', campos, secretos: [] } })
  const fields = names([write]).filter(([name]) => String(name).startsWith('campo:'))
  assert.deepEqual(fields, [['campo:name', false]])
})

test('only local addresses and the hosts the suite authorizes are sabotaged', () => {
  assert.equal(names([call({ origem: 'https://app.example.com' })])[0]?.[0], 'nao-grava')
  const page = call({
    metodo: 'GET',
    escrita: false,
    tipo: 'text/html',
    origem: 'https://shop.com.br',
  })
  assert.deepEqual(names([page, call({ origem: 'https://stats.com.br' })]), [])
})

test('authentication and third-party calls are never sabotaged', () => {
  const login = call({ caminho: '/api/login' })
  const credentials = call({
    caminho: '/api/enter',
    enviado: { formato: 'form', campos: { user: 'a' }, secretos: ['senha'] },
  })
  const analytics = call({ origem: 'https://stats.example.com' })
  assert.deepEqual(names([login, credentials, analytics]), [])
})

test('a form token or a new password does not hide a write from the proof', () => {
  const write = (campos: Call['enviado']['campos'], secretos: string[]) =>
    names([call({ enviado: { formato: 'form', campos, secretos } })])[0]
  assert.deepEqual(write({ name: 'Ana' }, ['csrfmiddlewaretoken']), ['nao-grava', true])
  assert.deepEqual(write({ name: 'Ana', email: 'a@b' }, ['senha']), ['nao-grava', true])
  assert.deepEqual(write({ user: 'a' }, ['senhaAtual', 'novaSenha']), ['nao-grava', true])
  assert.equal(write({ user: 'a', remember: 'on' }, ['csrf', 'password']), undefined)
})

test('a GraphQL query reads; a mutation and a field named query write', async (context) => {
  const file = join(webSuite(context).suite, 'tools/prova/rede.ts')
  const { ehEscrita, nomeSecreto } = (await import(pathToFileURL(file).href)) as {
    ehEscrita: (pedido: { method: () => string; postData: () => string | null }) => boolean
    nomeSecreto: (nome: string) => boolean
  }
  const writes = (body: unknown) =>
    ehEscrita({ method: () => 'POST', postData: () => JSON.stringify(body) })
  assert.equal(writes({ query: '\n  query Itens { itens { id } }' }), false)
  assert.equal(writes({ query: '{ itens { id } }' }), false)
  assert.equal(writes({ query: '\n  mutation Criar { criar { id } }' }), true)
  assert.equal(
    writes({ query: '# nota\nfragment F on Item { id }\nmutation { criar { ...F } }' }),
    true,
  )
  assert.equal(writes([{ query: '{ a }' }, { query: 'mutation { b }' }]), true)
  assert.equal(writes({ query: 'caneca', nome: 'x' }), true)
  assert.equal(ehEscrita({ method: () => 'POST', postData: () => null }), true)
  assert.equal(writes([]), true)
  assert.deepEqual(['secretaria', 'client_secret', 'senha'].map(nomeSecreto), [false, true, true])
})

test('a read-only test is attacked on its lists and on the values shown', () => {
  const read = call({
    metodo: 'GET',
    escrita: false,
    status: 200,
    enviado: { formato: 'nenhum', campos: {}, secretos: [] },
    corpo: '[{"name":"Ana","hidden":"zzz"}]',
  })
  assert.deepEqual(
    names([read]).map(([name]) => name),
    ['lista-vazia', 'item-a-mais', 'valor:[].name'],
  )
  assert.deepEqual(names([{ ...read, tipo: 'text/html', corpo: '<p>nada</p>' }]), [])
})

test('any failure caused by the sabotage counts as detection, except of the environment', () => {
  const applied = { aplicada: true, recusada: false }
  const failed = (error: string) => ({
    id: 'A',
    title: 'A',
    passed: false,
    errors: [error],
    duration: 1,
    serverErrors: [],
  })
  const verdict = (error: string) => classify(failed(error), applied).verdict
  assert.equal(verdict('Error: expect(locator).toHaveText(expected) failed'), 'acusada')
  assert.equal(verdict('TimeoutError: locator.click: Timeout 3000ms exceeded'), 'acusada')
  assert.equal(verdict('Error: page.goto: net::ERR_CONNECTION_REFUSED'), 'inconclusiva')
  assert.equal(verdict('Error: Falha na limpeza. Dados podem ter sobrado.'), 'sobreviveu')
  assert.equal(verdict('Error: /api/items/7 respondeu 404'), 'acusada')
  const untouched = { aplicada: false, recusada: false }
  assert.equal(classify(failed('expect('), untouched).verdict, 'sem-efeito')
  const refused = { aplicada: true, recusada: true }
  assert.equal(classify(failed('expect('), refused).verdict, 'sem-efeito')
  assert.equal(classify(failed('expect('), undefined).verdict, 'inconclusiva')
})

test('session lists of the domain are not mistaken for authentication', () => {
  assert.equal(names([call({ caminho: '/api/sessions' })])[0]?.[0], 'nao-grava')
  assert.deepEqual(names([call({ caminho: '/api/auth/refresh' })]), [])
})

test('an unstable result shows the error and the server failure behind it', () => {
  const plan: Parameters<typeof judgeRounds>[0] = JSON.parse(planText({ cases: [CASE] }))
  const round = (passed: boolean, serverErrors: string[] = []) => ({
    problems: [],
    tests: new Map([
      [
        CASE.id,
        {
          id: CASE.id,
          title: 'x',
          passed,
          errors: ['Error: login\n\nExpected: 200\nReceived: 502'],
          duration: 1,
          serverErrors,
        },
      ],
    ]),
  })
  const reason = (failed: ReturnType<typeof round>) =>
    judgeRounds(plan, [round(true), failed], [CASE.id]).reasons[0]
  assert.equal(
    reason(round(false, ['GET /api/items 500']))?.detalhe,
    'Error: login | Received: 502 | o servidor respondeu: GET /api/items 500',
  )
  assert.match(reason(round(false, ['GET /api/items 500']))?.correcao ?? '', /defeito do sistema/)
  assert.match(reason(round(false))?.correcao ?? '', /Isole os dados/)
})

test('a failure in the control batch says why', () => {
  const result = {
    id: CASE.id,
    title: 'x',
    passed: false,
    errors: ['Error: late'],
    duration: 1,
    serverErrors: [],
  }
  const [reason] = judgeControl(new Map([[CASE.id, result]]))
  assert.equal(reason?.codigo, 'falha-no-controle')
  assert.equal(reason?.detalhe, 'Error: late')
})

test('weak, unmeasured and accepted sabotages lead to different verdicts', () => {
  const [sabotage] = deriveSabotages(recording([call({})]), new Map())
  assert.ok(sabotage)
  const proof = (verdict: Outcome['verdict'], omitted: string[] = []) => [
    { id: 'IT-01', omitted, relies: [], attacks: [{ sabotage, outcome: { verdict } }] },
  ]
  const codes = (proofs: ReturnType<typeof proof>, accepted: object[] = []) => {
    const plan: Parameters<typeof judgeSuite>[0] = JSON.parse(planText({ cases: [CASE], accepted }))
    return [...judgeTests(plan, proofs), ...judgeSuite(plan, proofs, [])].map(
      ({ codigo }) => codigo,
    )
  }
  assert.deepEqual(codes(proof('acusada')), [])
  assert.deepEqual(codes(proof('sobreviveu')), ['teste-nao-acusa', 'critico-sem-deteccao'])
  assert.deepEqual(codes(proof('inconclusiva')), ['sabotagem-inconclusiva', 'critico-sem-deteccao'])
  assert.deepEqual(codes(proof('sem-efeito')), [])
  assert.deepEqual(codes(proof('acusada', ['campo:x'])), ['critico-sem-deteccao'])
  const reason = [{ casos: ['IT-01'], sabotagens: ['nao-grava'], motivo: 'sem leitura possível' }]
  assert.deepEqual(codes(proof('sobreviveu'), reason), [])
})

test('a critical case that no sabotage reaches needs a written reason', () => {
  const codes = (risco: string, accepted: object[] = []) => {
    const plan: Parameters<typeof judgeSuite>[0] = JSON.parse(
      planText({ cases: [{ ...CASE, risco }], accepted }),
    )
    return judgeSuite(plan, [], [CASE.id]).map(({ codigo }) => codigo)
  }
  assert.deepEqual(codes('critico'), ['critico-sem-prova'])
  assert.deepEqual(codes('comum'), [])
  assert.deepEqual(
    codes('critico', [{ casos: [CASE.id], sabotagens: ['nenhuma'], motivo: 'x' }]),
    [],
  )
})

interface Alteration {
  alterar: (value: unknown, options?: string[]) => unknown
  mudarCorpo: (body: string, type: string, field: string, options: string[]) => string
  adaptarResposta: (body: string, saved: object, current: object) => string
}

test('the suite mechanism alters values within their format and limits', async (context) => {
  const { suite } = webSuite(context)
  const module = (await import(
    pathToFileURL(join(suite, 'tools/prova/sabotagem-alteracao.ts')).href
  )) as Alteration
  assert.equal(module.alterar(7), 8)
  assert.equal(module.alterar('2026-12-31'), '2027-01-01')
  assert.equal(module.alterar('31/12/2026'), '01/01/2027')
  assert.equal(module.alterar('10,50'), '11,50')
  assert.equal(module.alterar('abc'), 'abx')
  assert.equal(module.alterar('geral', ['geral', 'extra']), 'extra')
  const form = 'application/x-www-form-urlencoded'
  assert.equal(module.mudarCorpo('a=1&ok=on', form, 'ok', []), 'a=1')
  assert.equal(
    module.mudarCorpo('{"a":{"b":[1,2]}}', 'application/json', 'a.b', []),
    '{"a":{"b":[1]}}',
  )
  assert.equal(
    module.adaptarResposta('{"name":"Ana","id":3}', { name: 'Ana' }, { name: 'Bia' }),
    '{"name":"Bia","id":3}',
  )
})
