/** A synthetic mission with both sides and a fake browser, for measurements of screen and API. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import type { Braco } from '../../src/contracts/screen-joint.js'
import type { MedidasDeVisita, VisitaMedida } from '../../src/contracts/screen-measure.js'
import type { CompareDeps } from '../../src/modules/performance/screen/compare/index.js'
import type { Round } from '../../src/modules/performance/screen/measure/round.js'
import { loadScreenMission } from '../../src/modules/performance/shared/screen-mission.js'

export const call = (path: string, start: number): VisitaMedida['chamadas'][number] => ({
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

function weight() {
  return { documento: 1, script: 1, estilo: 0, imagem: 0, fonte: 0, dados: 0, outros: 0, total: 2 }
}

export const metrics = (ms: number): MedidasDeVisita => ({
  conteudo_principal_ms: ms,
  dados_prontos_ms: ms,
  primeira_pintura_ms: 100,
  tela_travada_ms: 0,
  tela_pulando: 0,
  requisicoes: 2,
  bytes: weight(),
})

/** Fake browser: the time depends on which backend and which frontend are up. */
export function fakeDeps(times: Record<Braco, number>, failAt = Infinity) {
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
export function jointMission(t: TestContext) {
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

export const request = {
  script: { nome: 'Loja > extrato', caminho: '/extrato?cliente=1', pronto: 'main' },
  apiAlterada: 'rapida',
  telaAlterada: 'linear',
  medida: 'dados-prontos',
  id: 'j1',
}

/** Overlapping gains: each side alone saves 1.2 s, together 1.6 s. */
export const TIMES = { A: 4000, B: 2800, C: 2800, D: 2400 }
/** A quarter faster together: too little to end at the checkpoint. */
export const MODEST = { A: 4000, B: 3400, C: 3400, D: 3000 }
