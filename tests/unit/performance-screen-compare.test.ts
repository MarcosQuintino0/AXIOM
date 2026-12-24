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

import type { MedidasDeVisita } from '../../src/contracts/screen-measure.js'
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

/** Fake browser: the altered version takes half the time. */
function fakeRound(serving: { version: string; altered?: number }): Round {
  const ms = serving.version === 'original' ? 2000 : (serving.altered ?? 1000)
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
