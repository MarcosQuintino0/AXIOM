import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import type { Braco } from '../../src/contracts/screen-joint.js'
import { bracos } from '../../src/contracts/screen-joint.js'
import type {
  MedidaDeTela,
  MedidasDeVisita,
  VisitaMedida,
} from '../../src/contracts/screen-measure.js'
import { screenDemand } from '../../src/modules/performance/joint/bridge.js'
import { describeBridge } from '../../src/modules/performance/joint/bridge-text.js'
import { compareDependentJoint, compareJoint } from '../../src/modules/performance/joint/index.js'
import { newLoadOf } from '../../src/modules/performance/joint/load.js'
import { backendGroups, orderOf } from '../../src/modules/performance/joint/order.js'
import { renderReports, ticketBlocks } from '../../src/modules/performance/report/index.js'
import type { WholeScreen } from '../../src/modules/performance/report/joint-model.js'
import { jointSentences } from '../../src/modules/performance/report/joint-words.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderMarkdown } from '../../src/modules/performance/report/ticket-markdown.js'
import type { CompareDeps } from '../../src/modules/performance/screen/compare/index.js'
import type { Round } from '../../src/modules/performance/screen/measure/round.js'
import { routeOf, sameRoute } from '../../src/modules/performance/shared/routes.js'
import { loadScreenMission } from '../../src/modules/performance/shared/screen-mission.js'
import {
  recordComparison,
  screenFinding,
  screenMission,
} from '../support/performance-screen-report.js'

test('over four blocks every arm takes every position and no arm follows always the same', () => {
  const orders = [0, 1, 2, 3].map(orderOf)
  for (const arm of bracos) {
    assert.deepEqual(orders.map((order) => order.indexOf(arm)).sort(), [0, 1, 2, 3])
    const before = orders.flatMap((order) => order.at(order.indexOf(arm) - 1) ?? [])
    assert.ok(new Set(before).size > 1, `${arm} always follows ${before[0]}`)
  }
  assert.deepEqual(backendGroups(orderOf(0)), [
    ['A', 'C'],
    ['B', 'D'],
  ])
})

test('groups calls by route, whatever identifiers the address carries', () => {
  const route = routeOf('get', '/api/v1/orders/6b07c0f7-d065-8b7a-ed04-e8c1186c2270/items/12')
  assert.equal(route, 'GET /api/v1/orders/{id}/items/{id}')
  assert.ok(sameRoute(route, 'GET /orders/{orderId}/items/{itemId}'))
  assert.ok(!sameRoute(route, 'POST /api/v1/orders/{id}/items/{id}'))
})

const call = (path: string, start: number): VisitaMedida['chamadas'][number] => ({
  metodo: 'GET',
  caminho: path,
  consulta: '',
  tipo: 'dados',
  inicio_ms: start,
  fim_ms: start + 100,
  status: 200,
  bytes: 10,
  vezes: 1,
  depois_de: null,
})

const visit = (calls: VisitaMedida['chamadas']) =>
  ({ tipo: 'primeira', chamadas: calls }) as unknown as VisitaMedida

test('a screen that asks more of the server demands a new load test of those routes', () => {
  const before = [visit([call('/api/a', 0)])]
  const more = newLoadOf(before, [visit([call('/api/a', 0), call('/api/b/7', 200)])])
  assert.equal(more.api_precisa_de_nova_carga, true)
  assert.deepEqual(more.rotas_para_nova_carga, ['GET /api/b/{id}'])
  assert.match(more.motivo_da_nova_carga!, /2 chamadas em vez de 1/)
  assert.equal(newLoadOf(before, before).api_precisa_de_nova_carga, false)
})

function weight() {
  return { documento: 1, script: 1, estilo: 0, imagem: 0, fonte: 0, dados: 0, outros: 0, total: 2 }
}

const metrics = (ms: number): MedidasDeVisita => ({
  conteudo_principal_ms: ms,
  dados_prontos_ms: ms,
  primeira_pintura_ms: 100,
  tela_travada_ms: 0,
  tela_pulando: 0,
  requisicoes: 2,
  bytes: weight(),
})

/** Fake browser: the time depends on which backend and which frontend are up. */
function fakeDeps(times: Record<Braco, number>, failAt = Infinity) {
  const serving = { api: 'original', tela: 'original' }
  const backends: string[] = []
  let rounds = 0
  const armOf = (): Braco => {
    const [api, screen] = [serving.api !== 'original', serving.tela !== 'original']
    return api ? (screen ? 'D' : 'B') : screen ? 'C' : 'A'
  }
  const round = (): Round => {
    const ms = times[armOf()]
    const visits = (['primeira', 'retorno'] as const).map((tipo) => ({
      visit: {
        tipo,
        numero: 1,
        url: 'http://127.0.0.1:18999/extrato',
        medidas: metrics(ms),
        divisao: null,
        chamadas: [call('/api/0', 0)],
      },
      requests: [],
      run: {},
      shifts: [],
    }))
    return { visits, browser: 'fake', blocked: [] } as unknown as Round
  }
  const deps: CompareDeps = {
    measure: (input) => {
      if (input.visits > 1 && ++rounds > failAt) return Promise.reject(new Error('interrompido'))
      return Promise.resolve(round())
    },
    frontend: (_loaded, run, task) => {
      serving.tela = run.versao
      return task()
    },
    backend: (_loaded, prepared, task) => {
      serving.api = prepared.versaoApi!
      backends.push(serving.api)
      return task()
    },
    behaviour: () =>
      Promise.resolve({
        situacoes: ['abertura'],
        roteiro_completo: true,
        leitura_confiavel: true,
        chamadas_por_situacao: [],
        problemas: [],
        reprovam: [],
        declaradas: [],
        imagens: [],
        instaveis: [],
        chamadas_mudaram: false,
      }),
    confirmBackend: () => Promise.resolve(),
  }
  return { deps, backends, rounds: () => rounds }
}

function version(root: string, name: string, code: string) {
  const path = join(root, name)
  mkdirSync(join(path, 'src'), { recursive: true })
  writeFileSync(join(path, 'src', 'app.js'), code)
  writeFileSync(join(path, 'servidor.mjs'), 'export {}')
  return { descricao: name, pasta: path, comando: ['node', 'servidor.mjs'] }
}

/** A mission with both sides, evidence in the same folder as the screen fixture of the report. */
function mission(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-joint-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const data = {
    produto: 'loja',
    autorizacao: { responsavel: 'dono', inicio: '2026-01-01', fim: '2099-01-01' },
    fontes: [join(root, 'original')],
    telas: { local: { endereco: 'http://127.0.0.1:18999' } },
    api: { endereco: 'http://127.0.0.1:18998', saude: '/saude' },
    versoes: {
      original: version(root, 'api', 'slow()'),
      rapida: version(root, 'api-rapida', 'fast()'),
    },
    frontend: {
      ambiente: 'local',
      versoes: {
        original: version(root, 'original', 'slow()'),
        linear: version(root, 'linear', 'fast()'),
      },
    },
  }
  writeFileSync(join(root, 'missao.json'), JSON.stringify(data))
  return { root, loaded: loadScreenMission('missao.json', root) }
}

const request = {
  script: { nome: 'Loja > extrato', caminho: '/extrato?cliente=1', pronto: 'main' },
  apiAlterada: 'rapida',
  telaAlterada: 'linear',
  medida: 'dados-prontos',
  id: 'j1',
}

/** Overlapping gains: each side alone saves 1.2 s, together 1.6 s. */
const TIMES = { A: 4000, B: 2800, C: 2800, D: 2400 }
/** A quarter faster together: too little to end at the checkpoint. */
const MODEST = { A: 4000, B: 3400, C: 3400, D: 3000 }

test('measures the four arms, restarting the backend between groups, and never sums', async (t) => {
  const { loaded } = mission(t)
  const { deps, backends } = fakeDeps(TIMES)
  const { comparison, text } = await compareJoint(loaded, request, deps)
  assert.equal(comparison.veredito.situacao, 'comprovado')
  assert.deepEqual(
    bracos.map((arm) => comparison.resumo[arm]),
    [4000, 2800, 2800, 2400],
  )
  assert.equal(comparison.resumo.juntas.ganho, 1600)
  assert.match(comparison.veredito.motivos.join('\n'), /não se somam: juntas ganham 1\.600 ms/)
  assert.equal(comparison.api_precisa_de_nova_carga, false)
  // A gain of 40% ends at the checkpoint. Stability keeps one backend up; each block restarts it twice.
  assert.equal(comparison.blocos.length, 3)
  assert.equal(backends.length, 1 + 2 * 3)
  assert.ok(existsSync(join(loaded.dir, comparison.mudancas.api.arquivo)))
  assert.ok(text.split('\n').length <= 20)
})

test('says when one side adds nothing and when together is worse', async (t) => {
  const { loaded } = mission(t)
  const { deps } = fakeDeps({ A: 4000, B: 3990, C: 2000, D: 2500 })
  const { comparison } = await compareJoint(loaded, request, deps)
  const reasons = comparison.veredito.motivos.join('\n')
  assert.match(reasons, /a mudança da API não ajudou esta tela/)
  assert.match(reasons, /juntas ficaram piores que só a mudança da tela/)
})

test('an interrupted comparison continues with the same id', async (t) => {
  const { loaded } = mission(t)
  // Four stability rounds and two blocks succeed.
  await assert.rejects(compareJoint(loaded, request, fakeDeps(MODEST, 12).deps), /interrompido/)
  const file = join(loaded.dir, 'comparacoes-conjuntas', 'j1.json')
  assert.match(readFileSync(file, 'utf8'), /INCOMPLETA: 2 de 5/)
  const again = fakeDeps(MODEST)
  const { comparison } = await compareJoint(loaded, request, again.deps)
  assert.equal(comparison.blocos.length, 5)
  assert.equal(again.rounds(), 12)
})

/** A screen report mission with the finding and a whole screen measurement of the same change. */
async function reportFixture(t: TestContext) {
  const { root, loaded } = mission(t)
  const built = screenMission(join(root, 'report'), [screenFinding()])
  recordComparison(loaded.dir)
  await compareJoint(loaded, request, fakeDeps(TIMES).deps)
  const findings = JSON.parse(readFileSync(built.findings, 'utf8')) as Record<string, unknown>
  findings.telas_inteiras = [{ comparacao: 'j1', tela: 'PERF-009' }]
  const file = join(loaded.dir, 'achados.json')
  writeFileSync(file, JSON.stringify(findings))
  const mission_ = {
    ...built.loaded,
    dir: loaded.dir,
    mission: {
      ...built.loaded.mission,
      versoes: loaded.mission.versoes,
      frontend: loaded.mission.frontend,
    },
  }
  return { loaded: mission_, file, dir: loaded.dir }
}

test('the dashboard shows the whole screen first, with the four situations', async (t) => {
  const { loaded, file } = await reportFixture(t)
  const files = await renderReports(loaded, file)
  const panel = readFileSync(files.painel, 'utf8')
  assert.match(panel, /href="#vista-inteira">Tela inteira</)
  assert.match(panel, /com as duas mudanças, a tela abre em 2,4 s em vez de 4,0 s/)
  assert.match(panel, /hoje[^]*só a API[^]*só a tela[^]*as duas/)
  assert.match(readFileSync(files.resumo, 'utf8'), /## Tela inteira/)
  assert.match(readFileSync(files.resultado, 'utf8'), /"telas_inteiras"/)
  const ticket = ticketBlocks(await loadModel(loaded, file)).map(([, blocks]) =>
    renderMarkdown(blocks),
  )
  // No API ticket in this mission: the screen ticket says nothing about publishing together.
  assert.doesNotMatch(ticket.join(''), /publicado junto/)
})

test('refuses a whole screen measurement whose numbers were edited', async (t) => {
  const { loaded, file, dir } = await reportFixture(t)
  const path = join(dir, 'comparacoes-conjuntas', 'j1.json')
  const found = JSON.parse(readFileSync(path, 'utf8')) as { resumo: { D: number } }
  found.resumo.D = 10
  writeFileSync(path, JSON.stringify(found))
  await assert.rejects(loadModel(loaded, file), /"resumo" não é o que as visitas gravadas/)
})

test('the bridge bounds what each route could give and names what would not be felt', () => {
  const slow = { ...call('/api/v1/report', 0), fim_ms: 2000 }
  const next = { ...call('/api/v1/stock/1', 2000), fim_ms: 2040, depois_de: 'GET /api/v1/report' }
  const record = {
    id: 'm1',
    nome: 'Painel',
    mapa: { visita: 1, chamadas: [slow, next], simultaneas_no_maximo: 1 },
    visitas: [{ tipo: 'primeira', numero: 1, medidas: metrics(4600) }],
  } as unknown as MedidaDeTela
  const demand = screenDemand(record)
  assert.equal(demand.esperando_servidor_ms, 2040)
  assert.deepEqual(
    demand.rotas.map((route) => [route.rota, route.ganho_maximo_ms, route.sentida]),
    [
      ['GET /api/v1/report', 2000, true],
      ['GET /api/v1/stock/{id}', 40, false],
    ],
  )
  const text = describeBridge(demand, { mapa: null, diagnosticos: [] })
  assert.match(text, /toda a API respondesse na hora, a tela ganharia no máximo 2 s \(44%\)/)
  assert.match(text, /não seria sentido[^]*\/api\/v1\/stock\/\{id\} \(40 ms\)/)
  assert.ok(text.split('\n').length <= 25)
})

test('a ticket mentions the joint result only when proven and the other side has a ticket', () => {
  const side = (id: string, chamado: boolean) => ({ achado: { id }, chamado })
  const whole = (situacao: string, chamado: boolean) =>
    ({
      comparison: {
        medida_principal: 'dados-prontos',
        veredito: { situacao },
        resumo: { D: 2400 },
      },
      tela: side('PERF-009', true),
      api: side('PERF-001', chamado),
    }) as unknown as WholeScreen
  assert.deepEqual(jointSentences([whole('comprovado', true)], 'PERF-009'), [
    'Com o chamado PERF-001 publicado junto, a tela abre em 2,4 s.',
  ])
  assert.match(jointSentences([whole('comprovado', true)], 'PERF-001')[0]!, /PERF-009/)
  assert.deepEqual(jointSentences([whole('promissor', true)], 'PERF-009'), [])
  assert.deepEqual(jointSentences([whole('comprovado', false)], 'PERF-009'), [])
})

test('rounds far apart inside one arm ask for one extra round in the joint comparison', async (t) => {
  const { loaded } = mission(t)
  const fake = fakeDeps(MODEST)
  const inner = fake.deps.measure
  const times = [9503, 10384, 4504, 3366, 4400, 4500]
  const messages: string[] = []
  let round = 0
  fake.deps.progress = (message) => messages.push(message)
  fake.deps.measure = async (input) => {
    const found = await inner(input)
    const ms = input.visits > 1 ? times[round++] : undefined
    if (ms) for (const { visit } of found.visits) visit.medidas = metrics(ms)
    return found
  }
  const { comparison } = await compareJoint(loaded, request, fake.deps)
  assert.equal(messages.filter((message) => message.startsWith('estabilidade')).length, 6)
  assert.equal(comparison.blocos.length, 5)
})

test('a screen that needs the new route is measured without the screen alone', async (t) => {
  const { loaded } = mission(t)
  const { deps, backends } = fakeDeps(MODEST)
  const { comparison, text } = await compareDependentJoint(loaded, request, deps)
  assert.equal(comparison.formato, 'performance-comparacao-conjunto-dependente-v1')
  assert.equal(comparison.blocos.length, 5)
  assert.ok(comparison.blocos.every((block) => !('C' in block) && !block.ordem.includes('C')))
  assert.deepEqual(Object.keys(comparison.resumo), ['A', 'B', 'D', 'so_api', 'juntas'])
  assert.deepEqual(Object.keys(comparison.divisao), ['A', 'B', 'D'])
  assert.equal(comparison.medidas.primeira.dados_prontos_ms!.C, null)
  assert.match(comparison.veredito.motivos.join('\n'), /as duas partes juntas ou a API antes/)
  assert.doesNotMatch(comparison.veredito.motivos.join('\n'), /mudança da tela não ajudou/)
  assert.doesNotMatch(text, /só a tela/)
  assert.ok(backends.length > 0)
})

test('a dependent run says when the current screen cannot take the new API first', async (t) => {
  const { loaded } = mission(t)
  const { deps } = fakeDeps({ A: 4000, B: 3990, C: 4000, D: 2000 })
  const inner = deps.behaviour
  deps.behaviour = async (input) => {
    const found = await inner(input)
    if (!input.evidenceDir.endsWith('ate-B')) return found
    const difference = { situacao: 'abertura', janela: 'computador', tipo: 'console' } as const
    return { ...found, reprovam: [{ ...difference, original: '', alterada: 'erro' }] }
  }
  const { comparison } = await compareDependentJoint(loaded, request, deps)
  assert.equal(comparison.blocos.length, 3)
  const reasons = comparison.veredito.motivos.join('\n')
  assert.match(reasons, /publique as duas partes juntas$/m)
  assert.match(reasons, /a mudança da API, sozinha, não ajudou/)
})

test('the report reads a dependent measurement and tells the server side from it', async (t) => {
  const { root, loaded } = mission(t)
  const server = { versao: 'rapida', muda: 'Nova rota em lote.', ordem: 'antes' } as const
  const built = screenMission(join(root, 'report'), [screenFinding({ servidor: server })])
  recordComparison(loaded.dir)
  await compareDependentJoint(loaded, request, fakeDeps(MODEST).deps)
  const findings = JSON.parse(readFileSync(built.findings, 'utf8')) as Record<string, unknown>
  findings.telas_inteiras = [{ comparacao: 'j1', tela: 'PERF-009' }]
  const file = join(loaded.dir, 'achados.json')
  writeFileSync(file, JSON.stringify(findings))
  const { versoes, frontend } = loaded.mission
  const mission_ = {
    ...built.loaded,
    cwd: root,
    dir: loaded.dir,
    mission: { ...built.loaded.mission, versoes, frontend: frontend },
  }
  const files = await renderReports(mission_, file)
  const panel = readFileSync(files.painel, 'utf8')
  assert.match(panel, /porque a tela nova precisa da API nova/)
  assert.doesNotMatch(panel, />só a tela</)
  assert.match(readFileSync(files.resumo, 'utf8'), /Hoje 4,0 s, só a API 3,4 s, as duas 3,0 s/)
  assert.match(readFileSync(files.chamados[0]!, 'utf8'), /### No servidor[^]*\+fast\(\)/)
  writeFileSync(file, readFileSync(file, 'utf8').replace('"ordem":"antes"', '"ordem":"depois"'))
  await assert.rejects(loadModel(mission_, file), /use "ordem": "antes"/)
})
