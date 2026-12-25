import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { performanceCommand } from '../../src/cli/performance.js'
import type { MedidasDeVisita, VisitaMedida } from '../../src/contracts/screen-measure.js'
import { behaviourText } from '../../src/modules/performance/report/screen-words.js'
import {
  type CompareDeps,
  compareScreens,
} from '../../src/modules/performance/screen/compare/index.js'
import { prepareComparison } from '../../src/modules/performance/screen/compare/prepare.js'
import type { Round, RoundInput } from '../../src/modules/performance/screen/measure/round.js'
import { loadScreenMission } from '../../src/modules/performance/shared/screen-mission.js'

const script = {
  nome: 'Lista',
  caminho: '/lista',
  pronto: 'main',
}

function folder(root: string, name: string, code: string) {
  const path = join(root, name)
  mkdirSync(join(path, 'src'), { recursive: true })
  writeFileSync(join(path, 'src', 'app.js'), code)
  writeFileSync(join(path, 'servidor.mjs'), 'export {}')
  return { descricao: name, pasta: path, comando: ['node', 'servidor.mjs'] }
}

function mission(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-screen-cmp-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const data = {
    produto: 'produto',
    autorizacao: { responsavel: 'dono', inicio: '2026-01-01', fim: '2099-01-01' },
    fontes: [join(root, 'original')],
    telas: { local: { endereco: 'http://127.0.0.1:18999' } },
    frontend: {
      ambiente: 'local',
      versoes: {
        original: folder(root, 'original', 'slow()'),
        rapida: folder(root, 'rapida', 'fast()'),
        igual: folder(root, 'igual', 'slow()'),
      },
    },
  }
  writeFileSync(join(root, 'missao.json'), JSON.stringify(data))
  return { root, loaded: loadScreenMission('missao.json', root) }
}

const apiBlock = { endereco: 'http://127.0.0.1:18998', saude: '/saude' }

const medidas = (ms: number): MedidasDeVisita => ({
  conteudo_principal_ms: ms,
  dados_prontos_ms: ms,
  primeira_pintura_ms: 100,
  tela_travada_ms: 0,
  tela_pulando: 0,
  requisicoes: 2,
  bytes: {
    documento: 1,
    script: 1,
    estilo: 0,
    imagem: 0,
    fonte: 0,
    dados: 0,
    outros: 0,
    total: 2,
  },
})

/** Fake browser: the altered version takes three quarters of the time, below the early stop. */
function fakeRound(serving: { version: string; altered?: number }): Round {
  const ms = serving.version === 'original' ? 2000 : (serving.altered ?? 1500)
  const visits = (['primeira', 'retorno'] as const).map((tipo) => ({
    visit: { tipo, numero: 1, url: '', medidas: medidas(ms), divisao: null, chamadas: [] },
    requests: [],
    run: {},
    shifts: [],
  }))
  return { visits, browser: 'fake', blocked: [] } as unknown as Round
}

function fakeDeps(log: string[], failAt = Infinity, serving = { version: '' }) {
  let rounds = 0
  const inputs: RoundInput[] = []
  const deps: CompareDeps = {
    measure: (input) => {
      if (++rounds > failAt) return Promise.reject(new Error('interrompido'))
      inputs.push(input)
      return Promise.resolve(fakeRound(serving))
    },
    frontend: (_loaded, run, task) => {
      serving.version = run.versao
      log.push(run.versao)
      return task()
    },
    backend: (_loaded, _prepared, task) => task(),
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
  return { deps, inputs, rounds: () => rounds }
}

const request = {
  script,
  original: 'original',
  alterada: 'rapida',
  medida: 'dados-prontos',
  id: 'c1',
}

test('arms alternate, every round is warmed and the result is written with the diff', async (t) => {
  const { loaded } = mission(t)
  const log: string[] = []
  const { deps, inputs } = fakeDeps(log)
  const { comparison, text } = await compareScreens(loaded, request, deps)
  assert.equal(comparison.veredito.situacao, 'comprovado')
  assert.deepEqual(log.slice(4, 8), ['original', 'rapida', 'rapida', 'original'])
  assert.ok(inputs.every((input) => input.warmup === 1 && input.visits === 5))
  assert.ok(existsSync(join(loaded.dir, comparison.mudanca.arquivo)))
  assert.ok(text.split('\n').length <= 20)
})

test('an interrupted run says it is incomplete and continues with the same id', async (t) => {
  const { loaded } = mission(t)
  // Four stability rounds and two pairs succeed.
  await assert.rejects(compareScreens(loaded, request, fakeDeps([], 8).deps), /interrompido/)
  const file = join(loaded.dir, 'comparacoes-de-tela', 'c1.json')
  assert.match(readFileSync(file, 'utf8'), /INCOMPLETA: 2 de 5/)
  const resumed = fakeDeps([])
  const { comparison } = await compareScreens(loaded, request, resumed.deps)
  assert.equal(comparison.pares.length, 5)
  assert.equal(resumed.rounds(), 6)
})

test('a call that fails only in the changed version is never a gain, and its address is masked', async (t) => {
  const { root, loaded } = mission(t)
  const serving = { version: '' }
  const { deps, rounds } = fakeDeps([], Infinity, serving)
  const measure: CompareDeps['measure'] = async (input) => {
    const round = await deps.measure(input)
    const status = serving.version === 'rapida' ? 500 : 200
    const call = { tipo: 'dados', metodo: 'GET', caminho: '/api/itens/7', consulta: '', status }
    round.visits[0]!.visit.chamadas = [call as VisitaMedida['chamadas'][0]]
    const url = 'http://127.0.0.1:18999/api/itens/7?access_token=abcdef123456'
    round.visits[0]!.requests = [{ type: 'Fetch', url } as Round['visits'][0]['requests'][0]]
    return round
  }
  const { comparison } = await compareScreens(loaded, request, { ...deps, measure })
  assert.equal(comparison.veredito.situacao, 'inconclusivo')
  assert.match(comparison.veredito.motivos[0]!, /com erro ou caiu.*GET \/api\/itens\/\{id\}/)
  assert.equal(rounds(), 6, 'stops at the first pair')
  assert.deepEqual(comparison.pares[0]!.alterada.falhas, { 'GET /api/itens/{id}': 1 })
  assert.match(comparison.ambiente.avisos!, /não declara "api"/)
  const again = await compareScreens(loaded, request, { ...deps, measure })
  assert.match(again.comparison.ambiente.avisos!, /não declara "api"/)
  const saved = readFileSync(
    join(loaded.dir, 'comparacoes-de-tela', 'c1', 'andamento.json'),
    'utf8',
  )
  assert.ok(root && !saved.includes('abcdef123456'))
})

test('one pair against the change stops the run without calling the change worse', async (t) => {
  const { loaded } = mission(t)
  const { deps, rounds } = fakeDeps([], Infinity, { version: '', altered: 2100 } as never)
  const { comparison } = await compareScreens(loaded, request, deps)
  assert.equal(comparison.pares.length, 1)
  assert.equal(rounds(), 6)
  assert.equal(comparison.veredito.situacao, 'inconclusivo')
  assert.match(comparison.veredito.motivos[0]!, /parou no par 1/)
})

test('a run interrupted during the final check is still checked when repeated', async (t) => {
  const { loaded } = mission(t)
  const first = fakeDeps([])
  first.deps.frontend = ((inner) => {
    let calls = 0
    // Behaviour is faked, so 4 stability and 10 pair rounds come before the final check.
    return (...args: Parameters<typeof inner>) =>
      ++calls > 14 ? Promise.reject(new Error('queda')) : inner(...args)
  })(first.deps.frontend) as CompareDeps['frontend']
  const versoes = { original: loaded.mission.frontend.versoes.original! }
  const withApi = { ...loaded, mission: { ...loaded.mission, api: apiBlock, versoes } }
  await assert.rejects(compareScreens(withApi, request, first.deps), /queda/)
  const again = fakeDeps([])
  let checked = 0
  again.deps.confirmBackend = () => Promise.resolve(void checked++)
  await compareScreens(withApi, request, again.deps)
  assert.equal(checked, 2)
  assert.equal(again.rounds(), 0)
})

test('a behaviour difference stops before any measurement', async (t) => {
  const { loaded } = mission(t)
  const { deps, rounds } = fakeDeps([])
  const behaviour = await deps.behaviour({} as never)
  const difference = {
    situacao: 'abertura',
    janela: 'computador',
    tipo: 'console',
    original: '',
    alterada: 'erro',
  } as const
  deps.behaviour = () => Promise.resolve({ ...behaviour, reprovam: [difference] })
  const { comparison } = await compareScreens(loaded, request, deps)
  assert.equal(comparison.veredito.situacao, 'descartado')
  assert.equal(rounds(), 0)
})

test('a script that fails on the original stops before any measurement', async (t) => {
  const { loaded } = mission(t)
  const { deps, rounds } = fakeDeps([])
  const behaviour = await deps.behaviour({} as never)
  const problemas = ['computador, conferir: abrir itens: não funcionou nem na original']
  deps.behaviour = () => Promise.resolve({ ...behaviour, leitura_confiavel: false, problemas })
  const { comparison } = await compareScreens(loaded, request, deps)
  assert.equal(comparison.veredito.situacao, 'inconclusivo')
  assert.match(comparison.veredito.motivos.join(), /não funcionou nem na original/)
  assert.equal(rounds(), 0)
})

test('the same id is refused when the content changes', async (t) => {
  const { loaded, root } = mission(t)
  await compareScreens(loaded, request, fakeDeps([]).deps)
  writeFileSync(join(root, 'rapida', 'src', 'app.js'), 'faster()')
  await assert.rejects(compareScreens(loaded, request, fakeDeps([]).deps), /Use outro --id/)
  await assert.rejects(
    compareScreens(loaded, { ...request, medida: 'tela-travada' }, fakeDeps([]).deps),
    /Use outro --id/,
  )
})

test('preparation refuses before anything starts', (t) => {
  const { loaded, root } = mission(t)
  const refuses = (extra: object, reason: RegExp) =>
    assert.throws(() => prepareComparison(loaded, { ...request, ...extra }), reason)
  refuses({ alterada: 'outra' }, /não está em frontend.versoes/)
  refuses({ alterada: 'original' }, /precisam ser diferentes/)
  refuses({ original: 'rapida', alterada: 'original' }, /fora das fontes/)
  refuses({ alterada: 'igual' }, /Não há diferença/)
  refuses({ id: '../x' }, /Identificador inválido/)
  refuses({ medida: 'peso' }, /--medida/)
  refuses({ visita: 'outra' }, /--visita/)
  refuses({ pares: 0 }, /--pares/)
  mkdirSync(join(root, 'rapida', '.git'))
  assert.ok(prepareComparison(loaded, request).change.includes('fast()'))
})

test('a changed image counts as a change and a build older than the sources is warned', (t) => {
  const { loaded, root } = mission(t)
  writeFileSync(join(root, 'igual', 'foto.png'), 'menor')
  mkdirSync(join(root, 'igual', 'dist'))
  writeFileSync(join(root, 'igual', 'dist', 'app.js'), 'built')
  const later = new Date(Date.now() + 60_000)
  utimesSync(join(root, 'igual', 'src', 'app.js'), later, later)
  const prepared = prepareComparison(loaded, { ...request, alterada: 'igual' })
  assert.match(prepared.change, /Binary file added: foto.png/)
  assert.match(prepared.warnings.join(), /mais antigo/)
})

test('an ejs-only change is measured, and files outside the diff are warned or named', (t) => {
  const { loaded, root } = mission(t)
  mkdirSync(join(root, 'igual', 'views'))
  writeFileSync(join(root, 'igual', 'views', 'lista.ejs'), '<p>novo</p>')
  writeFileSync(join(root, 'igual', 'dados.bin'), 'x')
  const prepared = prepareComparison(loaded, { ...request, alterada: 'igual' })
  assert.match(prepared.change, /lista\.ejs/)
  assert.match(prepared.warnings.join(), /não entram no diff: dados\.bin/)
  rmSync(join(root, 'igual', 'views'), { recursive: true })
  assert.throws(
    () => prepareComparison(loaded, { ...request, alterada: 'igual' }),
    /não compara: dados\.bin/,
  )
})

/** The first rounds take the listed times, in the order they are measured. */
function scatteredDeps(times: number[]) {
  const fake = fakeDeps([])
  const inner = fake.deps.measure
  let round = 0
  fake.deps.measure = async (input) => {
    const found = await inner(input)
    const ms = times[round++]
    if (ms) for (const { visit } of found.visits) visit.medidas = medidas(ms)
    return found
  }
  return fake
}

test('rounds far apart inside one arm ask for one extra round per arm', async (t) => {
  const { loaded } = mission(t)
  // Order a1, b1, b2, a2: both arms scatter while their medians stay close.
  const { deps, rounds } = scatteredDeps([9503, 10384, 4504, 3366, 4400, 4500])
  const { comparison } = await compareScreens(loaded, request, deps)
  assert.equal(rounds(), 6 + 10)
  assert.ok(comparison.estabilidade.estavel)
})

test('a resumed run finishes the extra round it had started', async (t) => {
  const { loaded } = mission(t)
  const first = scatteredDeps([9503, 10384, 4504, 3366, 4400])
  const measure = first.deps.measure
  let calls = 0
  first.deps.measure = (input) =>
    ++calls > 5 ? Promise.reject(new Error('interrompido')) : measure(input)
  await assert.rejects(compareScreens(loaded, request, first.deps), /interrompido/)
  const again = scatteredDeps([4500])
  const { comparison } = await compareScreens(loaded, request, again.deps)
  assert.equal(again.rounds(), 1 + 10)
  assert.equal(comparison.pares.length, 5)
})

test('a screen without data calls says why "estados" was not asked', async (t) => {
  const { loaded } = mission(t)
  const { deps } = fakeDeps([])
  const behaviour = await deps.behaviour({} as never)
  deps.behaviour = () => Promise.resolve({ ...behaviour, sem_chamadas_de_dados: true })
  const { comparison, text } = await compareScreens(loaded, request, deps)
  assert.match(text, /sem chamadas de dados: "estados" não é exigido/)
  assert.match(behaviourText(comparison), /não faz chamadas de dados/)
})

test('"conferir" on a screen-only mission says which commands to use', async (t) => {
  const { root } = mission(t)
  const answer = await performanceCommand(['conferir', '--missao', 'missao.json'], root)
  assert.match(answer, /Missão só de tela válida.*medir-tela e comparar-tela/)
})
