import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { performanceCommand } from '../../src/cli/performance.js'
import type { ComportamentoDeTela, ParDeTela } from '../../src/contracts/screen-compare.js'
import type { MedidasDeVisita } from '../../src/contracts/screen-measure.js'
import { settledEarly } from '../../src/modules/performance/screen/compare/early-stop.js'
import {
  type CompareDeps,
  compareScreens,
  rehearseScreens,
} from '../../src/modules/performance/screen/compare/index.js'
import { measureLines } from '../../src/modules/performance/screen/compare/measures.js'
import { judgeScreen, regressions } from '../../src/modules/performance/screen/compare/verdict.js'
import type { Round } from '../../src/modules/performance/screen/measure/round.js'
import { loadScreenMission } from '../../src/modules/performance/shared/screen-mission.js'

const medidas = (ms: number, extra: Partial<MedidasDeVisita> = {}): MedidasDeVisita => ({
  conteudo_principal_ms: 800,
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
  ...extra,
})

const round = (values: MedidasDeVisita) => ({
  versao: 'x',
  inicio: '',
  pasta: '',
  medidas: { primeira: values, retorno: values },
})

function pairs(after: readonly Partial<MedidasDeVisita>[], ms = 1000): ParDeTela[] {
  return after.map((extra) => ({
    ordem: 'original-alterada',
    original: round(medidas(2000)),
    alterada: round(medidas(ms, extra)),
  }))
}

const stability = { diferenca_percentual: 2, limite_percentual: 25, estavel: true }
const early = (pares: ParDeTela[], estabilidade = stability) =>
  settledEarly({ pares, estabilidade, medida: 'dados-prontos', visita: 'primeira' })

test('three pairs settle only a large gain in every pair', () => {
  assert.ok(early(pairs([{}, {}, {}])))
  assert.ok(!early(pairs([{}, {}])))
  assert.ok(!early(pairs([{}, {}, {}, {}])))
  assert.ok(!early(pairs([{}, {}, {}], 1500)), '25% is not enough')
  assert.ok(!early(pairs([{}, {}, { dados_prontos_ms: 1800 }])))
  assert.ok(!early(pairs([{}, {}, { dados_prontos_ms: null }])))
  assert.ok(!early(pairs([{}, {}, {}]), { ...stability, diferenca_percentual: 20 }), 'noisy')
  assert.ok(!early(pairs([{}, {}, {}]), { ...stability, estavel: false }))
})

test('another measure that may be worse asks for every pair, a few milliseconds do not', () => {
  const main = (ms: number) => ({ conteudo_principal_ms: 800 + ms })
  assert.ok(early(pairs([main(90), {}, {}])), 'one pair is chance')
  assert.ok(early(pairs([main(20), main(20), main(20)])), 'nobody notices 20 ms')
  assert.ok(!early(pairs([main(30), main(30), {}])))
  assert.ok(!early(pairs([main(60), main(1), {}])))
})

function judge(pares: ParDeTela[]) {
  const sides = {
    arms: { a: [round(medidas(2000))], b: [round(medidas(2000))] },
    original: pares.map((pair) => pair.original),
    alterada: pares.map((pair) => pair.alterada),
  }
  const lines = {
    primeira: measureLines(sides, 'primeira'),
    retorno: measureLines(sides, 'retorno'),
  }
  const comportamento = {
    roteiro_completo: true,
    leitura_confiavel: true,
    reprovam: [],
  } as unknown as ComportamentoDeTela
  const input = {
    pares,
    medidas: lines,
    estabilidade: stability,
    comportamento,
    medida: 'dados-prontos' as const,
    visita: 'primeira' as const,
  }
  return { verdict: judgeScreen(input), lines, worse: regressions(input) }
}

test('a settled run of three pairs is proven and says why it stopped', () => {
  const { verdict } = judge(pairs([{}, {}, {}]))
  assert.equal(verdict.situacao, 'comprovado')
  assert.match(verdict.motivos.join(), /parou em 3 pares/)
  assert.equal(judge(pairs([{}, {}, {}], 1500)).verdict.situacao, 'inconclusivo')
})

test('a regression that 5 pairs refuse always reaches the fifth pair', () => {
  // Worse in 4 of 5 pairs whichever one is not: at least two of the first three are.
  for (let spared = 0; spared < 5; spared++) {
    const after = Array.from({ length: 5 }, (_, index) =>
      index === spared ? {} : { tela_travada_ms: 400 },
    )
    assert.equal(judge(pairs(after)).verdict.situacao, 'descartado')
    assert.ok(!early(pairs(after).slice(0, 3)))
  }
})

test('a secondary measure is confirmed only beyond the noise and in most pairs', () => {
  // Both versions flip between two values with the order the answers arrive in.
  const flipping = [
    [0.015, 0.181],
    [0.181, 0.015],
    [0.181, 0.015],
    [0.015, 0.015],
    [0.181, 0.015],
  ].map(([before, after]) => ({
    ordem: 'original-alterada' as const,
    original: round(medidas(2000, { tela_pulando: before! })),
    alterada: round(medidas(1000, { tela_pulando: after! })),
  }))
  const flip = judge(flipping).lines.primeira.tela_pulando!
  assert.equal(flip.ganho_percentual, 91.71)
  assert.equal(flip.confirmada, false)
  const always = Array.from({ length: 5 }, () => ({ requisicoes: 1 }))
  const { lines } = judge(pairs(always))
  assert.equal(lines.primeira.requisicoes!.confirmada, true)
  assert.equal(lines.primeira.conteudo_principal_ms!.confirmada, false)
  assert.equal(judge(pairs(always.slice(0, 2))).lines.primeira.requisicoes!.confirmada, false)
})

function folder(root: string, name: string, code: string) {
  const path = join(root, name)
  mkdirSync(join(path, 'src'), { recursive: true })
  writeFileSync(join(path, 'src', 'app.js'), code)
  writeFileSync(join(path, 'servidor.mjs'), 'export {}')
  return { descricao: name, pasta: path, comando: ['node', 'servidor.mjs'] }
}

function mission(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-early-'))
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
      },
    },
  }
  writeFileSync(join(root, 'missao.json'), JSON.stringify(data))
  return { root, loaded: loadScreenMission('missao.json', root) }
}

const request = {
  script: { nome: 'Lista', caminho: '/lista', pronto: 'main' },
  original: 'original',
  alterada: 'rapida',
  medida: 'dados-prontos',
  id: 'c1',
}

function fakeDeps(altered = 1000, extra: Partial<ComportamentoDeTela> = {}) {
  let version = ''
  const counted = { rounds: 0, behaviour: 0 }
  const deps: CompareDeps = {
    measure: () => {
      counted.rounds++
      const values = medidas(version === 'original' ? 2000 : altered)
      const visits = (['primeira', 'retorno'] as const).map((tipo) => ({
        visit: { tipo, numero: 1, url: '', medidas: values, divisao: null, chamadas: [] },
        requests: [],
        run: {},
        shifts: [],
      }))
      return Promise.resolve({ visits, browser: 'fake', blocked: [] } as unknown as Round)
    },
    frontend: (_loaded, run, task) => {
      version = run.versao
      return task()
    },
    backend: (_loaded, _prepared, task) => task(),
    behaviour: (input) => {
      counted.behaviour++
      mkdirSync(join(input.evidenceDir, 'imagens'), { recursive: true })
      writeFileSync(join(input.evidenceDir, 'imagens', 'a.png'), 'png')
      const imagem = {
        situacao: 'abertura',
        janela: 'computador',
        pixels_percentual: 1,
        arquivo: 'imagens/a.png',
      }
      return Promise.resolve({
        situacoes: ['abertura'],
        roteiro_completo: true,
        leitura_confiavel: true,
        chamadas_por_situacao: [],
        problemas: [],
        reprovam: [],
        declaradas: [],
        imagens: [imagem],
        instaveis: [],
        chamadas_mudaram: false,
        ...extra,
      })
    },
    confirmBackend: () => Promise.resolve(),
  }
  return { deps, counted }
}

test('a large gain ends at the third pair, also when the run is resumed there', async (t) => {
  const { loaded } = mission(t)
  const first = fakeDeps()
  const measure = first.deps.measure
  // Four stability rounds and three pairs, then the final check fails.
  first.deps.measure = (input) =>
    first.counted.rounds >= 10 ? Promise.reject(new Error('sobrou')) : measure(input)
  const { comparison } = await compareScreens(loaded, request, first.deps)
  assert.equal(comparison.pares.length, 3)
  assert.equal(comparison.veredito.situacao, 'comprovado')
  const again = fakeDeps()
  const resumed = await compareScreens(loaded, request, again.deps)
  assert.equal(again.counted.rounds, 0)
  assert.equal(resumed.comparison.pares.length, 3)
})

test('asking for more pairs turns the early stop off', async (t) => {
  const { loaded } = mission(t)
  const { comparison } = await compareScreens(loaded, { ...request, pares: 7 }, fakeDeps().deps)
  assert.equal(comparison.pares.length, 7)
})

test('a rehearsal measures one round of each version and proves nothing', async (t) => {
  const { loaded } = mission(t)
  const { deps, counted } = fakeDeps()
  const { rehearsal, text } = await rehearseScreens(loaded, request, deps)
  assert.equal(rehearsal.conclusao, 'vale-a-prova-completa')
  assert.deepEqual(rehearsal.valores, { original: 2000, alterada: 1000 })
  assert.equal(counted.rounds, 2)
  assert.match(text, /não vira chamado/)
  assert.doesNotMatch(JSON.stringify(rehearsal), /comprovado/)
  assert.ok(!existsSync(join(loaded.dir, 'comparacoes-de-tela', 'c1.json')))
  // The full proof measures again but takes the behaviour check and its pictures.
  const full = fakeDeps()
  await compareScreens(loaded, request, full.deps)
  assert.equal(full.counted.behaviour, 0)
  assert.equal(full.counted.rounds, 10)
  const picture = join(loaded.dir, 'comparacoes-de-tela', 'c1', 'imagens', 'a.png')
  assert.equal(readFileSync(picture, 'utf8'), 'png')
})

test('the behaviour check is redone when a version changed after the rehearsal', async (t) => {
  const { loaded, root } = mission(t)
  await rehearseScreens(loaded, request, fakeDeps().deps)
  writeFileSync(join(root, 'rapida', 'src', 'app.js'), 'faster()')
  const full = fakeDeps()
  await compareScreens(loaded, request, full.deps)
  assert.equal(full.counted.behaviour, 1)
})

test('a rehearsal says why the full proof is not worth it', async (t) => {
  const difference = {
    situacao: 'abertura',
    janela: 'computador',
    tipo: 'console',
    original: '',
    alterada: 'erro',
  } as const
  const cases: [number, Partial<ComportamentoDeTela>, RegExp][] = [
    [1950, {}, /sem ganho que apareça/],
    [1000, { reprovam: [difference] }, /comportamento mudou em 1 ponto.*: /],
    [1000, { leitura_confiavel: false }, /não é confiável/],
  ]
  for (const [altered, behaviour, reason] of cases) {
    const { loaded } = mission(t)
    const { rehearsal, text } = await rehearseScreens(
      loaded,
      request,
      fakeDeps(altered, behaviour).deps,
    )
    assert.equal(rehearsal.conclusao, 'nao-vale')
    assert.match(rehearsal.motivos.join(), reason)
    assert.match(text, /NÃO VALE/)
  }
  const { loaded } = mission(t)
  const zero = await rehearseScreens(
    loaded,
    { ...request, medida: 'tela-travada' },
    fakeDeps().deps,
  )
  assert.match(zero.rehearsal.motivos.join(), /não dá para decidir/)
})

test('the command line accepts the new flags', async (t) => {
  const { root } = mission(t)
  const help = await performanceCommand(['--help'], root)
  assert.match(help, /--ensaio[^]*--tela-depende-da-api/)
  writeFileSync(join(root, 'tela.json'), JSON.stringify(request.script))
  const base = ['--missao', 'missao.json', '--roteiro', 'tela.json', '--medida', 'x', '--id', 'z']
  await assert.rejects(
    performanceCommand(
      ['comparar-tela', ...base, '--original', 'original', '--alterada', 'rapida', '--ensaio'],
      root,
    ),
    /--medida/,
  )
  await assert.rejects(
    performanceCommand(
      [
        'comparar-conjunto',
        ...base,
        '--api-alterada',
        'a',
        '--tela-alterada',
        'rapida',
        '--tela-depende-da-api',
      ],
      root,
    ),
    /bloco "api"/,
  )
})
