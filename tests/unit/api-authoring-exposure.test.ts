import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Captura } from '../../src/modules/automation/api/authoring/suite/conferencia.js'
import {
  analisarExposicao,
  type Categoria,
  conferirRespostaSegura,
  exigirStatus,
  resumoSeguroDaResposta,
} from '../../src/modules/automation/api/authoring/suite/exposicao.js'
import type { Assertion } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'

const json = 'application/json; charset=utf-8'
const body = (value: unknown) => ({ texto: JSON.stringify(value), tipoConteudo: json })

// Secret-shaped fixtures are assembled at run time so the source holds no credential.
const cloudKey = 'AK' + 'IA' + 'SYNTHETIC0000000'
const repoToken = 'gh' + 'p_' + 'a1B2'.repeat(9)
const jwt = ['eyJ' + 'hbGciOiJub25l', 'eyJ' + 'zdWIiOiJxYSJ9', 'assinatura'].join('.')
const pem = '-----BEGIN ' + 'RSA PRIVATE' + ' KEY-----\nAAAA'

const blocked: [Categoria, string][] = [
  ['pilha-java', '\tat br.exemplo.Pedido.salvar(Pedido.java:12)'],
  ['pilha-java', 'at java.base/java.lang.Thread.run(Thread.kt:833)'],
  ['excecao-qualificada', 'java.lang.NullPointerException'],
  ['excecao-qualificada', 'org.hibernate.exception.ConstraintViolationException: x'],
  ['excecao-qualificada', 'br.exemplo.loja.RegraException'],
  ['excecao-qualificada', 'System.NullReferenceException: Object reference'],
  ['pilha-node', 'Error: x\n    at salvar (/srv/app/pedido.js:1:2)'],
  ['pilha-node', '    at async file:///srv/app/pedido.mjs:10:20'],
  ['pilha-node', '    at Object.salvar (C:\\app\\pedido.ts:3:4)'],
  [
    'pilha-python',
    'Traceback (most recent call last):\n  File "/app/pedido.py", line 3, in salvar',
  ],
  ['pilha-dotnet', '   at Loja.Pedido.Salvar() in C:\\build\\Pedido.cs:line 12'],
  ['erro-php', '<b>Fatal error</b>: x in <b>/var/www/pedido.php</b> on line <b>7</b>'],
  ['erro-php', 'PHP Fatal error: Uncaught Error in /var/www/pedido.php:7'],
  ['erro-de-banco', 'ORA-01400: cannot insert NULL'],
  ['erro-de-banco', 'SQLSTATE[23000]: Integrity constraint violation'],
  ['erro-de-banco', 'ERROR: syntax error at or near "FORM"'],
  ['erro-de-banco', 'You have an error in your SQL syntax; check the manual'],
  ['erro-de-banco', 'com.microsoft.sqlserver.jdbc.SQLServerException'],
  ['chave-privada', pem],
  ['token-de-servico', 'chave ' + cloudKey],
  ['token-de-servico', repoToken],
]

test('flags each unambiguous internal detail as blocking, without quoting it', () => {
  for (const [category, text] of blocked) {
    for (const response of [
      { texto: text, tipoConteudo: 'text/html' },
      body({ erro: { detalhe: text } }),
    ]) {
      const result = analisarExposicao(response)
      assert.equal(result.situacao, 'exposicao', category + ' ' + text)
      assert.ok(result.bloqueios.includes(category), category + ' ' + text)
      assert.equal(JSON.stringify(result).includes(text), false)
    }
  }
})

test('does not flag ordinary user text that resembles a technical signal', () => {
  for (const text of [
    'Escolha at the counter',
    'o erro java da máquina de café',
    'select a room from the list where you want to stay',
    'Select one from the list',
    'ORA, que bom',
    'token de estacionamento',
    'NullPointer',
    'Traceback é o nome do nosso livro',
    'Acesse https://loja.exemplo/var/produtos/1 ou a rota /users/10/orders',
    'at table 4 (near the window)',
    'delete from your calendar, then update the set list',
    'PED-ORA-0140',
  ]) {
    for (const response of [{ texto: text }, body({ descricao: text, secretaria: 'Obras' })])
      assert.equal(analisarExposicao(response).situacao, 'sem-indicio', text)
  }
  assert.equal(
    analisarExposicao(body({ token: 'estacionamento', senha: '********', hasPassword: true }))
      .situacao,
    'sem-indicio',
  )
  assert.equal(analisarExposicao(body({ password: '[REDACTED]' })).situacao, 'sem-indicio')
})

test('routes ambiguous signals to review', () => {
  const cases: [Categoria, unknown][] = [
    ['instrucao-sql', { q: 'SELECT id, nome FROM pedidos' }],
    ['instrucao-sql', { q: 'select * from pedidos' }],
    ['instrucao-sql', { q: 'update pedidos set total = 0' }],
    ['jwt', { acesso: jwt }],
    ['campo-de-credencial', { usuario: { senha: 'sintetica' } }],
    ['campo-de-credencial', { passwordHash: 'abc' }],
    ['campo-de-credencial', { client_secret: ['abc'] }],
    ['caminho-do-servidor', { arquivo: '/var/lib/loja/nota.pdf' }],
    ['caminho-do-servidor', { arquivo: 'C:\\inetpub\\loja\\nota.pdf' }],
  ]
  for (const [category, value] of cases) {
    assert.deepEqual(analisarExposicao(body(value)), {
      situacao: 'revisar',
      bloqueios: [],
      revisoes: [category],
    })
  }
})

test('evaluates decoded JSON keys and values, and falls back to text for broken JSON', () => {
  const escaped = '{"m":"java.lang.\\u004eullPointerException"}'
  assert.equal(analisarExposicao({ texto: escaped, tipoConteudo: json }).situacao, 'exposicao')
  assert.equal(analisarExposicao(body({ 'ORA-00001: chave': 1 })).situacao, 'exposicao')
  const broken = { texto: '{"m": "ORA-00001: x"', tipoConteudo: json }
  assert.deepEqual(analisarExposicao(broken).bloqueios, ['erro-de-banco'])
  const deep = '['.repeat(5000) + '"ORA-00001: x"' + ']'.repeat(5000)
  assert.equal(analisarExposicao({ texto: deep, tipoConteudo: json }).situacao, 'exposicao')
})

test('never reports an unreadable response as clean', () => {
  for (const response of [
    {},
    { texto: '' },
    { texto: '', tipoConteudo: json },
    { texto: 'PNG', tipoConteudo: 'image/png' },
    { texto: 'x', tipoConteudo: 'application/octet-stream' },
    { texto: 'a\u0000b' },
    { texto: 'a'.repeat(1024 * 1024 + 1) },
    { texto: 'é'.repeat(600_000) },
  ])
    assert.equal(analisarExposicao(response).situacao, 'nao-avaliada')
  assert.equal(analisarExposicao({ texto: '', semCorpo: true }).situacao, 'sem-indicio')
  assert.throws(() => analisarExposicao({ texto: 'x', semCorpo: true }), /sem corpo/)
})

test('downgrades a cited exception only inside a field the author declared as free text', () => {
  const response = body({ comentario: 'vi java.lang.NullPointerException na tela' })
  assert.equal(analisarExposicao(response).situacao, 'exposicao')
  assert.deepEqual(analisarExposicao({ ...response, camposDeTextoLivre: ['comentario'] }), {
    situacao: 'revisar',
    bloqueios: [],
    revisoes: ['excecao-citada'],
  })
  const trace = body({ comentario: 'at br.exemplo.A.b(A.java:1)' })
  const declared = analisarExposicao({ ...trace, camposDeTextoLivre: ['comentario'] })
  assert.deepEqual(declared.bloqueios, ['pilha-java'])
})

test('stays fast on long adversarial text', () => {
  const started = Date.now()
  for (const unit of [
    'at ',
    'at a.',
    'a.',
    'eyJ-',
    'select a,',
    'Fatal error: /',
    ' in /',
    '/var/',
    '\\',
  ])
    analisarExposicao({ texto: unit.repeat(Math.floor(900_000 / unit.length)) })
  assert.ok(Date.now() - started < 20_000)
})

function recorder() {
  const readings: Assertion[] = []
  const captura: Captura = {
    bindEntity: () => undefined,
    equal(reading) {
      readings.push(reading)
      if (reading.actual !== reading.expected) throw new Error('synthetic mismatch')
    },
    phase: (_phase, action) => action(),
  }
  return { captura, readings }
}

const check = (resposta: Parameters<typeof analisarExposicao>[0], aceitos = {}) => ({
  criterio: 'erro.sem-detalhe',
  alvo: 'pedido.invalido',
  resposta,
  aceitos,
})

test('records exactly one scalar reading with categories only', () => {
  const clean = recorder()
  conferirRespostaSegura(clean.captura, check(body({ mensagem: 'Quantidade invalida' })))
  assert.deepEqual(clean.readings, [
    {
      criterion: 'erro.sem-detalhe',
      subject: { stage: 'api', target: 'pedido.invalido', field: 'exposicao' },
      actual: 'sem-indicio',
      expected: 'sem-indicio',
    },
  ])
  const hidden = 'valor-privado-do-corpo'
  for (const [value, observed] of [
    [
      { a: 'ORA-00001: ' + hidden, b: cloudKey, c: jwt },
      'exposicao: erro-de-banco+token-de-servico',
    ],
    [{ jwt, senha: hidden }, 'revisar: jwt+campo-de-credencial'],
  ] as const) {
    const run = recorder()
    let message = ''
    try {
      conferirRespostaSegura(run.captura, check(body(value)))
    } catch (error) {
      message = String(error)
    }
    assert.equal(run.readings.length, 1)
    assert.equal(run.readings[0]?.actual, observed)
    const everything = JSON.stringify([message, run.readings])
    for (const secret of [hidden, cloudKey, jwt]) assert.equal(everything.includes(secret), false)
  }
})

test('accepts a review category only with a reason and never a blocking one', () => {
  const login = body({ acesso: jwt })
  const accepted = recorder()
  const result = conferirRespostaSegura(
    accepted.captura,
    check(login, { jwt: 'O login devolve o token por contrato' }),
  )
  assert.equal(accepted.readings[0]?.actual, 'sem-indicio')
  assert.deepEqual(result.revisoes, ['jwt'])

  const invalid = recorder()
  for (const aceitos of [{ jwt: '  ' }, { 'erro-de-banco': 'motivo' }, { outra: 'motivo' }])
    assert.throws(() => conferirRespostaSegura(invalid.captura, check(login, aceitos)))
  assert.deepEqual(invalid.readings, [])
})

test('raises a technical error, with no reading, when the response cannot be evaluated', () => {
  const run = recorder()
  const large = 'segredo'.repeat(200_000)
  assert.throws(
    () => conferirRespostaSegura(run.captura, check({ texto: large })),
    (error: Error) => /não avaliada/.test(error.message) && !error.message.includes('segredo'),
  )
  assert.deepEqual(run.readings, [])
})

// Parsed from JSON so that values outside the declared types reach the module.
const untyped = (source: string) => JSON.parse(source) as Parameters<typeof analisarExposicao>[0]

const unreadableBodies = [
  {},
  { semCorpo: true },
  { texto: undefined, semCorpo: true },
  untyped('{"texto":null}'),
  untyped('{"texto":null,"semCorpo":true}'),
  untyped('{"texto":0,"semCorpo":true}'),
  untyped('{"texto":{},"semCorpo":true}'),
  untyped('{"texto":"","semCorpo":"true"}'),
  untyped('{"texto":"","semCorpo":1}'),
]

test('accepts a declared empty body only with an explicit empty string', () => {
  for (const response of unreadableBodies) {
    assert.equal(analisarExposicao(response).situacao, 'nao-avaliada', JSON.stringify(response))
    const run = recorder()
    assert.throws(() => conferirRespostaSegura(run.captura, check(response)), /não avaliada/)
    assert.deepEqual(run.readings, [])
  }
  const run = recorder()
  conferirRespostaSegura(run.captura, check({ texto: '', semCorpo: true }))
  assert.equal(run.readings[0]?.actual, 'sem-indicio')
})

test('reviews numeric and nested values held under a credential field', () => {
  for (const value of [
    { senha: 123456 },
    { senha: 0 },
    { password: [987654] },
    { senha: { valor: 'sintetica' } },
    { client_secret: [{ atual: 42 }] },
    { passwordHash: { a: [[{ b: { c: 'sintetica' } }]] } },
    { usuario: { secret: { mascara: '****', real: 42 } } },
  ]) {
    assert.deepEqual(
      analisarExposicao(body(value)),
      { situacao: 'revisar', bloqueios: [], revisoes: ['campo-de-credencial'] },
      JSON.stringify(value),
    )
  }
  const deep = '{"senha":' + '['.repeat(5000) + '42' + ']'.repeat(5000) + '}'
  assert.deepEqual(analisarExposicao({ texto: deep, tipoConteudo: json }).revisoes, [
    'campo-de-credencial',
  ])
})

test('keeps masked, boolean, null and empty values under a credential field benign', () => {
  for (const value of [
    { senha: '' },
    { senha: null },
    { senha: {} },
    { senha: [] },
    { hasPassword: true },
    { hasPassword: false },
    { senha: { valor: '********', definida: true, anterior: null, historico: [] } },
    { client_secret: [{ atual: '[REDACTED]' }, ['****'], {}] },
    { senha: '****', quantidade: 42, item: { valor: 'x' } },
  ]) {
    assert.equal(analisarExposicao(body(value)).situacao, 'sem-indicio', JSON.stringify(value))
  }
})

test('never leaks a numeric or nested credential value', () => {
  for (const value of [{ senha: 987654321 }, { client_secret: [{ atual: 'valor-privado' }] }]) {
    const run = recorder()
    let message = ''
    try {
      conferirRespostaSegura(run.captura, check(body(value)))
    } catch (error) {
      message = String(error)
    }
    assert.equal(run.readings[0]?.actual, 'revisar: campo-de-credencial')
    const everything = JSON.stringify([message, run.readings, analisarExposicao(body(value))])
    for (const secret of ['987654321', 'valor-privado'])
      assert.equal(everything.includes(secret), false)
  }
})

test('omits a long path before a truncated segment can reveal part of a credential', () => {
  const rota = '/links/' + jwt.replace('.', '.' + 'a'.repeat(220))
  const chamada = { status: 500, metodo: 'GET', rota }
  assert.equal(resumoSeguroDaResposta(chamada), 'GET /:oculto respondeu 500')
  assert.throws(
    () => exigirStatus(chamada, 200),
    (error: Error) => {
      assert.doesNotMatch(error.message, /aaaa/)
      return true
    },
  )
})

test('summarizes a call without query, fragment, origin or token-shaped segments', () => {
  const summary = resumoSeguroDaResposta({
    status: 500,
    metodo: 'post',
    rota: 'http://qa:segredo@127.0.0.1:3000/links/' + jwt + '?chave=' + cloudKey + '#parte',
  })
  assert.equal(summary, 'POST /links/:oculto respondeu 500')
  assert.doesNotThrow(() => exigirStatus({ status: 201, metodo: 'POST', rota: '/p' }, 201))
  assert.throws(
    () => exigirStatus({ status: 500, metodo: 'GET', rota: '/p?x=segredo' }, 200),
    (error: Error) =>
      error.message === 'Preparação não atendida: GET /p respondeu 500, esperado 200',
  )
})
