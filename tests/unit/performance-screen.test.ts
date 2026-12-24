import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import type { PerformanceMission } from '../../src/contracts/performance.js'
import { runScreen as runPublicScreen } from '../../src/modules/performance/index.js'
import { medianVisit } from '../../src/modules/performance/screen/capture.js'
import {
  looksLikeProduction,
  screenEnvironment,
} from '../../src/modules/performance/screen/environment.js'
import { runScreen, type ScreenDeps } from '../../src/modules/performance/screen/index.js'
import { networkFilter } from '../../src/modules/performance/screen/match.js'
import { assertCleanAddress } from '../../src/modules/performance/screen/privacy.js'
import { expandScript, parseScreenScript } from '../../src/modules/performance/screen/script.js'
import { sameTime } from '../../src/modules/performance/screen/time.js'
import type { LoadedPerformanceMission } from '../../src/modules/performance/shared/mission.js'
import { parsePerformanceMission } from '../../src/modules/performance/shared/mission-schema.js'

const SCRIPT = {
  nome: 'Pedidos > Lista',
  api: 'GET /api/v1/orders',
  caminho: '/pedidos',
  pronto: 'table tr',
}

const mission = (telas: unknown) => ({
  produto: 'Loja',
  autorizacao: { responsavel: 'QA', inicio: '2026-01-01', fim: '2030-01-01' },
  pasta_k6: 'k6',
  fontes: ['src'],
  api: { endereco: 'http://127.0.0.1:1', saude: '/health' },
  versoes: { original: { descricao: 'x', pasta: '.', comando: ['node'] } },
  limites: { requisicoes_por_segundo: 1, minutos: 1, erro_maximo_percentual: 1 },
  telas,
})

const TELAS = {
  local: { endereco: 'http://127.0.0.1:2' },
  RLS: { endereco: 'https://rls.example.test', autorizado_por: 'Ana' },
}

const parsed = (telas: unknown): PerformanceMission =>
  parsePerformanceMission(mission(telas)).mission!

test('the script defaults to five visits and nothing hidden', () => {
  const script = parseScreenScript(SCRIPT)
  assert.equal(script.visitas, 5)
  assert.deepEqual([script.entrar, script.esconder], [[], []])
})

test('the script refuses unknown fields, other sites and too many visits', () => {
  const bad = {
    ...SCRIPT,
    extra: 1,
    caminho: '//other.test/x',
    visitas: 11,
    entrar: [{ abrir: 'https://other.test' }, { clicar: 'a', valor: 'x' }, {}],
  }
  assert.throws(
    () => parseScreenScript(bad),
    (error: Error) =>
      [
        'campo desconhecido: extra',
        'caminho precisa',
        'visitas precisa',
        'entrar[0].abrir',
        'campo desconhecido: entrar[1].valor',
        'entrar[2] precisa',
      ].every((text) => error.message.includes(text)),
  )
})

test('variables are expanded in memory and a missing one is named without values', () => {
  const script = parseScreenScript({ ...SCRIPT, entrar: [{ preencher: '#s', valor: '${PASS}' }] })
  assert.deepEqual(expandScript(script, { PASS: 'segredo-123' }).secrets, ['segredo-123'])
  assert.throws(() => expandScript(script, {}), /Variável de ambiente não definida: PASS/)
})

test('the mission accepts screen origins and refuses paths, bad writes and unknown fields', () => {
  assert.deepEqual(parsed(TELAS).telas, TELAS)
  const { problems } = parsePerformanceMission(
    mission({ x: { endereco: 'http://127.0.0.1:1/app', permitir: ['GET /a'], outro: 1 } }),
  )
  assert.equal(problems.length, 3)
})

test('a part named production is recognised, a word that only contains it is not', () => {
  for (const name of ['prod', 'loja-PRD', 'api.live.example.com', 'Produção', 'app_production'])
    assert.equal(looksLikeProduction(name), true, name)
  for (const name of ['produto', 'liveness.example.com', 'RLS', 'reprodutor'])
    assert.equal(looksLikeProduction(name), false, name)
})

test('a local screen needs a version and a remote one refuses it', () => {
  const data = parsed(TELAS)
  assert.equal(screenEnvironment(data, 'local', 'original').local, true)
  assert.equal(screenEnvironment(data, 'RLS', undefined).local, false)
  assert.throws(() => screenEnvironment(data, 'local', undefined), /exige --versao/)
  assert.throws(() => screenEnvironment(data, 'RLS', 'original'), /só vale para ambiente local/)
  assert.throws(() => screenEnvironment(data, 'toString', undefined), /não está em "telas"/)
})

test('a remote screen needs https, a person who allowed it and no sign of production', () => {
  const data = parsed({ prod: { endereco: 'http://app.example.test' } })
  assert.throws(
    () => screenEnvironment(data, 'prod', undefined),
    (error: Error) =>
      ['https', 'autorizado_por', 'produção'].every((x) => error.message.includes(x)),
  )
})

test('the Network filter keeps only the API, with any value in a path parameter', () => {
  const [method, ...rest] = networkFilter('GET /api/orders/{id}').split(' ')
  const pattern = new RegExp(rest.join(' ').slice(1, -1))
  assert.equal(method, 'method:GET')
  assert.equal(pattern.test('x:1/api/orders/42?full=1'), true)
  assert.equal(pattern.test('x:1/api/orders/42/items'), false)
  assert.equal(pattern.test('x:1/admin/api/orders/42'), false)
})

test('no slash ends the expression of the Network filter early', () => {
  const expression = networkFilter('GET /api/customers/{id}/statement').split(' ')[1]!
  assert.equal(expression.slice(1, -1).replace(/\\./g, '').includes('/'), false)
})

test('a row of DevTools matches a time only within its own rounding', () => {
  assert.equal(sameTime('822 ms', 822), true)
  assert.equal(sameTime('1.14 s', 1139), true)
  assert.equal(sameTime('822 ms', 830), false)
  assert.equal(sameTime('Pending', 0), false)
})

test('the pictured visit is the one with the median time', () => {
  assert.equal(medianVisit([300, 100, 200, 500, 150]), 2)
  assert.equal(medianVisit([10, 40]), 0)
})

test('an address with a token or a secret is never pictured', () => {
  assert.throws(
    () => assertCleanAddress('http://x/a?access_token=1', []),
    /senha, token ou dado pessoal/,
  )
  assert.throws(
    () => assertCleanAddress('http://x/a?q=s%40nha', ['s@nha']),
    /senha, token ou dado pessoal/,
  )
  assert.doesNotThrow(() => assertCleanAddress('http://x/a?size=100', ['s@nha']))
})

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'qa-screen-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const loaded: LoadedPerformanceMission = {
    mission: parsed(TELAS),
    file: join(dir, 'm.json'),
    cwd: dir,
    dir,
    sources: [],
  }
  const steps: string[] = []
  const deps: ScreenDeps = {
    assertSafe: (_, versions) => void steps.push('safe ' + versions.join()),
    serve: async (_, version, __, task) => {
      steps.push('serve ' + version)
      return task({})
    },
    capture: async (input) => {
      steps.push(`capture ${input.gapMs}`)
      return {
        visitas: [{ endereco: 'http://127.0.0.1:1/api/v1/orders', status: 200, tempo_ms: 12 }],
        mediana_ms: 12,
        visita_da_imagem: 0,
        navegador: 'fake',
        tela: Buffer.from('a'),
        rede: Buffer.from('b'),
        bloqueadas: [],
      }
    },
  }
  return { dir, loaded, deps, steps }
}

test('a local screen is checked and served before the browser opens', async (t) => {
  const { dir, loaded, deps, steps } = fixture(t)
  const request = { script: SCRIPT, ambiente: 'local', versao: 'original', id: 'antes' }
  const { tela } = await runScreen(loaded, request, deps)
  assert.deepEqual(steps, ['safe original', 'serve original', 'capture 0'])
  const saved = JSON.parse(readFileSync(join(dir, 'telas/antes/tela.json'), 'utf8')) as unknown
  assert.deepEqual(saved, tela)
  assert.equal(existsSync(join(dir, tela.imagens.rede)), true)
  await assert.rejects(runScreen(loaded, request, deps), /Use outro --id/)
})

test('a remote screen starts nothing, waits between visits and allows five at most', async (t) => {
  const { loaded, deps, steps } = fixture(t)
  const request = { script: SCRIPT, ambiente: 'RLS', id: 'rls' }
  const { tela } = await runScreen(loaded, request, deps)
  assert.deepEqual(steps, ['capture 2000'])
  assert.deepEqual([tela.local, tela.versao], [false, null])
  const six = { ...request, id: 'six', script: { ...SCRIPT, visitas: 6 } }
  await assert.rejects(runScreen(loaded, six, deps), /no máximo 5/)
})

async function listen(t: TestContext, answer: RequestListener, port = 0) {
  const server = createServer(answer)
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  const close = () => {
    server.closeAllConnections()
    server.close()
  }
  t.after(close)
  return { port: (server.address() as AddressInfo).port, close }
}

const ANSWER: RequestListener = (_, response) => void response.end('ok')

const localRequest = (id: string) => ({
  script: SCRIPT,
  ambiente: 'local',
  versao: 'original',
  id,
})

test('the public entry refuses an unsafe mission before starting any version', async (t) => {
  const { loaded } = fixture(t)
  await assert.rejects(runPublicScreen(loaded, localRequest('unsafe')), (error: Error) => {
    assert.match(error.message, /a missão não declara o banco/)
    return true
  })
  assert.equal(existsSync(join(loaded.dir, 'telas/unsafe.servidor.log')), false)
})

test('a busy API address stops the capture before any restore or start', async (t) => {
  const { loaded, deps, steps } = fixture(t)
  const busy = await listen(t, ANSWER)
  loaded.mission.api.endereco = `http://127.0.0.1:${busy.port}`
  await assert.rejects(runScreen(loaded, localRequest('busy'), deps), /Já existe um serviço/)
  assert.deepEqual(steps, [])
})

test('a frontend still answered after the version stops is wired to another backend', async (t) => {
  const { dir, loaded, deps } = fixture(t)
  const free = await listen(t, ANSWER)
  free.close()
  loaded.mission.api.endereco = `http://127.0.0.1:${free.port}`
  let backend: { close: () => void } | undefined
  let other = false
  const proxy = await listen(t, (request, response) => {
    const api = request.url!.startsWith('/api')
    response.writeHead(api && !other ? 502 : 200).end('x')
  })
  const origin = `http://127.0.0.1:${proxy.port}`
  loaded.mission.telas = { local: { endereco: origin } }
  const capture = deps.capture
  deps.capture = async (input) => ({
    ...(await capture(input)),
    visitas: [{ endereco: `${origin}/api/v1/orders`, status: 200, tempo_ms: 12 }],
  })
  deps.serve = async (_, __, ___, task) => {
    backend = await listen(t, ANSWER, free.port)
    try {
      return await task({})
    } finally {
      backend.close()
    }
  }
  await runScreen(loaded, localRequest('certo'), deps)
  other = true
  await assert.rejects(runScreen(loaded, localRequest('errado'), deps), /outro backend/)
  assert.equal(existsSync(join(dir, 'telas/errado')), false)
})

test('what goes to tela.json and to the output is masked', async (t) => {
  const { dir, loaded, deps } = fixture(t)
  process.env.QA_SCREEN_PASS = 'segredo-sintetico-55'
  t.after(() => delete process.env.QA_SCREEN_PASS)
  const capture = deps.capture
  deps.capture = async (input) => ({
    ...(await capture(input)),
    visitas: [
      {
        endereco: 'http://127.0.0.1:1/api/u/ana@example.test/segredo-sintetico-55',
        status: 200,
        tempo_ms: 12,
      },
    ],
    bloqueadas: ['POST /api/u/ana@example.test'],
  })
  const script = {
    ...SCRIPT,
    entrar: [{ preencher: '#s', valor: '${QA_SCREEN_PASS}' }],
  }
  const result = await runScreen(loaded, { ...localRequest('mask'), script }, deps)
  const saved = readFileSync(join(dir, 'telas/mask/tela.json'), 'utf8')
  for (const text of [saved, result.bloqueadas.join()]) {
    assert.equal(text.includes('segredo-sintetico-55'), false)
    assert.equal(text.includes('ana@example.test'), false)
  }
})

test('a query that looks like a credential or personal data is refused', () => {
  const refused = [
    'cpf=1',
    'clienteCnpj=1',
    'user_email=a',
    'telefone=1',
    'nomeCliente=a',
    'senha=1',
    'key=1',
    'sig=1',
    'q=ana@example.test',
    'doc=123.456.789-09',
  ]
  for (const query of refused)
    assert.throws(() => assertCleanAddress('http://x/a?' + query, []), /dado pessoal/, query)
  for (const query of ['size=100', 'sort=nome,asc', 'page=2&status=OPEN'])
    assert.doesNotThrow(() => assertCleanAddress('http://x/a?' + query, []), query)
})

test('the screen measures reads only, and a full address may be allowed to write', () => {
  assert.throws(() => parseScreenScript({ ...SCRIPT, api: 'POST /api/x' }), /leitura/)
  const telas = {
    x: { endereco: 'http://127.0.0.1:2', permitir: ['POST https://login.example.test/token'] },
  }
  assert.deepEqual(parsed(telas).telas, telas)
})
