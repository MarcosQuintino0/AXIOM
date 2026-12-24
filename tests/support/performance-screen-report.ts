/** A synthetic screen mission whose comparison is computed with the rules of the CLI. */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { ComparacaoDeTela, RodadaDeTela } from '../../src/contracts/screen-compare.js'
import type { AchadoDeTela } from '../../src/contracts/screen-finding.js'
import type { MedidasDeVisita, VisitaMedida } from '../../src/contracts/screen-measure.js'
import type { ReportMission } from '../../src/modules/performance/report/mission.js'
import { type Arms, measureLines } from '../../src/modules/performance/screen/compare/measures.js'
import {
  judgeScreen,
  stabilityOf,
  summarizeScreenPairs,
} from '../../src/modules/performance/screen/compare/verdict.js'
import { medianMetrics } from '../../src/modules/performance/screen/measure/metrics.js'

export const SCREEN_DIFF = '--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-slow()\n+fast()\n'

const weight = (total: number) => ({
  documento: 0,
  script: total,
  estilo: 0,
  imagem: 0,
  fonte: 0,
  dados: 0,
  outros: 0,
  total,
})

function metrics(ready: number): MedidasDeVisita {
  return {
    conteudo_principal_ms: 400,
    dados_prontos_ms: ready,
    primeira_pintura_ms: 400,
    tela_travada_ms: Math.round(ready / 2),
    tela_pulando: 0,
    bytes: weight(100_000),
    requisicoes: 4,
  }
}

/** Data calls of a visit: how many, and whether they run together. */
export interface Calls {
  total: number
  together: boolean
}

const callsOf = ({ total, together }: Calls): VisitaMedida['chamadas'] =>
  Array.from({ length: total }, (_, index) => ({
    metodo: 'GET',
    caminho: `/api/${index}`,
    consulta: '',
    tipo: 'dados' as const,
    inicio_ms: together ? 0 : index * 100,
    fim_ms: (together ? 0 : index * 100) + 50,
    status: 200,
    bytes: 10,
    vezes: 1,
    depois_de: null,
  }))

function visitsOf(ready: number, calls: Calls): VisitaMedida[] {
  return (['primeira', 'retorno'] as const).map((tipo) => ({
    tipo,
    numero: 1,
    url: 'http://127.0.0.1/extrato',
    medidas: metrics(ready),
    divisao: {
      total_ms: ready,
      esperando_servidor_ms: 300,
      baixando_arquivos_ms: 100,
      executando_e_desenhando_ms: ready - 500,
      outro_ms: 100,
    },
    chamadas: callsOf(calls),
  }))
}

export interface ScreenSetup {
  id?: string
  before?: number
  after?: number
  /** Calls of each version while the screen opens. */
  calls?: { original: Calls; alterada: Calls }
  change?: (comparison: ComparacaoDeTela) => void
  behaviour?: Partial<NonNullable<ComparacaoDeTela['comportamento']>>
}

const write = (file: string, value: unknown) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
}

interface RoundPlan {
  name: string
  versao: string
  ready: number
  calls: Calls
}

function round(dir: string, id: string, { name, versao, ready, calls }: RoundPlan): RodadaDeTela {
  const visits = visitsOf(ready, calls)
  const pasta = `comparacoes-de-tela/${id}/${name}`
  write(path.join(dir, pasta, 'visitas.json'), visits)
  const of = (tipo: string) =>
    medianMetrics(visits.filter((visit) => visit.tipo === tipo).map((visit) => visit.medidas))
  return {
    versao,
    inicio: '2026-01-01T00:00:00Z',
    medidas: { primeira: of('primeira'), retorno: of('retorno') },
    pasta,
  }
}

function behaviourOf(extra: ScreenSetup['behaviour']) {
  return {
    situacoes: ['abertura', 'conferir: trocar cliente', 'estado: extrato com erro'],
    roteiro_completo: true,
    leitura_confiavel: true,
    problemas: [],
    reprovam: [],
    declaradas: [],
    imagens: [],
    instaveis: [],
    chamadas_mudaram: false,
    chamadas_por_situacao: [],
    ...extra,
  }
}

function assemble(
  { id, behaviour }: Required<Pick<ScreenSetup, 'id' | 'behaviour'>>,
  arms: Arms,
  pares: ComparacaoDeTela['pares'],
): ComparacaoDeTela {
  const sides = {
    arms,
    original: pares.map((pair) => pair.original),
    alterada: pares.map((pair) => pair.alterada),
  }
  const deciding = { medida: 'dados-prontos' as const, visita: 'primeira' as const }
  const result: ComparacaoDeTela = {
    formato: 'performance-comparacao-tela-v1',
    id,
    nome: 'Loja > extrato',
    caminho: '/extrato?cliente=1',
    perfil: 'computador',
    original: 'original',
    alterada: 'linear',
    versao_api: null,
    medida_principal: deciding.medida,
    visita_principal: deciding.visita,
    estabilidade: stabilityOf(arms, deciding),
    pares,
    resumo: summarizeScreenPairs(pares, deciding),
    medidas: {
      primeira: measureLines(sides, 'primeira'),
      retorno: measureLines(sides, 'retorno'),
    },
    comportamento: behaviourOf(behaviour),
    mudanca: {
      arquivo: `comparacoes-de-tela/${id}.diff`,
      sha256: createHash('sha256').update(SCREEN_DIFF).digest('hex'),
    },
    veredito: { situacao: 'inconclusivo', motivos: [] },
    ambiente: {},
  }
  return { ...result, veredito: judgeScreen({ ...result, ...deciding }) }
}

/** Write a finished comparison, with its rounds, progress file and diff. */
export function recordComparison(dir: string, setup: ScreenSetup = {}): void {
  const one = { total: 1, together: false }
  const plan = {
    id: 'c1',
    before: 4600,
    after: 2400,
    behaviour: {},
    calls: { original: one, alterada: one },
    ...setup,
  }
  const { id, before, after } = plan
  const arm = (name: string) =>
    [1, 2].map((index) =>
      round(dir, id, {
        name: `estab-${index}${name}`,
        versao: 'original',
        ready: before,
        calls: plan.calls.original,
      }),
    )
  const arms = { a: arm('a'), b: arm('b') }
  const pares = [1, 2, 3, 4, 5].map((index) => ({
    ordem: index % 2 ? ('original-alterada' as const) : ('alterada-original' as const),
    original: round(dir, id, {
      name: `par-${index}-original`,
      versao: 'original',
      ready: before + index,
      calls: plan.calls.original,
    }),
    alterada: round(dir, id, {
      name: `par-${index}-alterada`,
      versao: 'linear',
      ready: after + index,
      calls: plan.calls.alterada,
    }),
  }))
  const comparison = assemble(plan, arms, pares)
  write(path.join(dir, `comparacoes-de-tela/${id}/andamento.json`), {
    completo: true,
    pares,
    estabilidade: arms,
    comportamento: comparison.comportamento,
  })
  setup.change?.(comparison)
  write(path.join(dir, `comparacoes-de-tela/${id}.json`), comparison)
  write(path.join(dir, `comparacoes-de-tela/${id}.diff`), SCREEN_DIFF)
}

export function screenFinding(change: Partial<AchadoDeTela> = {}): AchadoDeTela {
  return {
    id: 'PERF-009',
    acao: 'Abrir o extrato',
    tela: 'Extrato',
    prioridade: 'alta',
    comparacao: 'c1',
    explicacao: 'A tabela demora a aparecer.',
    causa: { texto: 'A soma é refeita em cada linha.', evidencias: ['E1'] },
    solucao: { hoje: 'Cada linha soma tudo.', muda: 'A soma é feita uma vez.' },
    riscos: [
      {
        alvo: 'Saldo',
        conclusao: 'não muda',
        descricao: 'A ordem é a mesma.',
        situacao: 'nenhum-impacto-encontrado',
        evidencias: ['E1'],
      },
    ],
    evidencias: [
      { id: 'E1', tipo: 'codigo', mostra: 'A soma', arquivo: 'a.ts', linha: 1, trecho: 'slow()' },
    ],
    condicoes: 'Computador local.',
    nao_verificado: [],
    desfazer: 'Reverter o arquivo.',
    ...change,
  }
}

export interface ScreenFixture {
  loaded: ReportMission
  findings: string
}

/** A screen-only mission with its sources and findings file. */
export function screenMission(
  root: string,
  findings: AchadoDeTela[] = [screenFinding()],
): ScreenFixture {
  const dir = path.join(root, 'evidence')
  const sources = path.join(root, 'sources')
  write(path.join(sources, 'a.ts'), 'slow()\n')
  const file = path.join(dir, 'achados.json')
  write(file, {
    formato: 'performance-achados-v1',
    achados: [],
    sem_recomendacao: [],
    limites: [],
    achados_de_tela: findings,
  })
  return {
    loaded: {
      cwd: root,
      dir,
      sources: [sources],
      mission: {
        produto: 'Loja',
        versoes: {},
        frontend: {
          versoes: { original: {}, linear: { descricao: 'somar o saldo uma vez' } },
        },
      },
    },
    findings: file,
  }
}
