import assert from 'node:assert/strict'
import test from 'node:test'

import type {
  ComportamentoDeTela,
  ParDeTela,
  RodadaDeTela,
} from '../../src/contracts/screen-compare.js'
import type { MedidasDeVisita } from '../../src/contracts/screen-measure.js'
import { type Arms, measureLines } from '../../src/modules/performance/screen/compare/measures.js'
import {
  judgeScreen,
  needsExtraRound,
  stabilityOf,
  summarizeScreenPairs,
} from '../../src/modules/performance/screen/compare/verdict.js'

type Numbers = Partial<Omit<MedidasDeVisita, 'bytes'>> & { total?: number }

const medidas = (extra: Numbers = {}): MedidasDeVisita => {
  const { total = 400_000, ...rest } = extra
  const bytes = {
    documento: 0,
    script: 300_000,
    estilo: 0,
    imagem: 0,
    fonte: 0,
    dados: 0,
    outros: 0,
  }
  return {
    conteudo_principal_ms: 800,
    dados_prontos_ms: 2000,
    primeira_pintura_ms: 400,
    tela_travada_ms: 0,
    tela_pulando: 0,
    requisicoes: 10,
    bytes: { ...bytes, total },
    ...rest,
  }
}

const round = (primeira: Numbers = {}, retorno: Numbers = {}): RodadaDeTela => ({
  versao: 'x',
  inicio: '2026-12-24T00:00:00Z',
  medidas: { primeira: medidas(primeira), retorno: medidas(retorno) },
  pasta: 'p',
})

const behaviour = (extra: Partial<ComportamentoDeTela> = {}): ComportamentoDeTela => ({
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
  ...extra,
})

interface Case {
  changed?: Numbers[]
  changedReturn?: Numbers
  original?: Numbers[]
  arms?: Arms
  comportamento?: ComportamentoDeTela | null
  medida?: 'dados-prontos' | 'tela-travada' | 'tela-pulando'
}

const fill = (values: Numbers[] | undefined, fallback: Numbers) =>
  values ?? Array.from({ length: 5 }, () => fallback)

function judge(input: Case) {
  const before = fill(input.original, {})
  const after = fill(input.changed, { dados_prontos_ms: 1000 })
  const pares: ParDeTela[] = before.map((numbers, index) => ({
    ordem: 'original-alterada',
    original: round(numbers),
    alterada: round(after[index]!, input.changedReturn),
  }))
  const arms = input.arms ?? { a: [round(), round()], b: [round(), round()] }
  const deciding = { medida: input.medida ?? 'dados-prontos', visita: 'primeira' } as const
  const sides = {
    arms,
    original: pares.map((pair) => pair.original),
    alterada: pares.map((pair) => pair.alterada),
  }
  return judgeScreen({
    ...deciding,
    pares,
    estabilidade: stabilityOf(arms, deciding),
    medidas: { primeira: measureLines(sides, 'primeira'), retorno: measureLines(sides, 'retorno') },
    comportamento: input.comportamento === undefined ? behaviour() : input.comportamento,
  })
}

test('a large repeated gain with equal behaviour and nothing worse is proven', () => {
  assert.equal(judge({}).situacao, 'comprovado')
})

test('the original against an identical version is never proven', () => {
  assert.notEqual(judge({ changed: fill(undefined, {}) }).situacao, 'comprovado')
})

test('a gain below the minimum is only promising', () => {
  const result = judge({ changed: fill(undefined, { dados_prontos_ms: 1850 }) })
  assert.equal(result.situacao, 'promissor')
})

test('a gain smaller than 100 ms never counts, however large in percent', () => {
  const result = judge({
    original: fill(undefined, { dados_prontos_ms: 200 }),
    changed: fill(undefined, { dados_prontos_ms: 130 }),
    arms: { a: [round({ dados_prontos_ms: 200 })], b: [round({ dados_prontos_ms: 200 })] },
  })
  assert.equal(result.situacao, 'promissor')
})

test('one pair against the change makes the result inconclusive', () => {
  const changed = [1000, 1000, 2100, 1000, 1000].map((ms) => ({ dados_prontos_ms: ms }))
  assert.equal(judge({ changed }).situacao, 'inconclusivo')
})

test('a slower return visit refuses a change that speeds the first one', () => {
  const result = judge({ changedReturn: { dados_prontos_ms: 2600 } })
  assert.equal(result.situacao, 'descartado')
  assert.match(result.motivos[0]!, /retorno: dados prontos/)
})

test('many more bytes on the return visit refuse the change', () => {
  const result = judge({ changedReturn: { total: 900_000 } })
  assert.match(result.motivos.join(), /bytes baixados/)
})

test('small changes under the absolute floors are not regressions', () => {
  const changedReturn = { primeira_pintura_ms: 460, total: 410_000, requisicoes: 12 }
  assert.equal(judge({ changedReturn }).situacao, 'comprovado')
})

test('a behaviour difference discards the change whatever the numbers say', () => {
  const difference = {
    situacao: 'abertura',
    janela: 'computador',
    tipo: 'texto-ou-controle',
    original: 'a',
    alterada: 'b',
  } as const
  const result = judge({ comportamento: behaviour({ reprovam: [difference] }) })
  assert.equal(result.situacao, 'descartado')
})

test('a reading that cannot be trusted is inconclusive, never proof nor discard', () => {
  const unreadable = behaviour({
    leitura_confiavel: false,
    problemas: ['estreita, abertura: 62% das linhas mudam sozinhas'],
    reprovam: [
      {
        situacao: 'abertura',
        janela: 'computador',
        tipo: 'texto-ou-controle',
        original: 'a',
        alterada: 'b',
      },
    ],
  })
  const result = judge({ comportamento: unreadable })
  assert.equal(result.situacao, 'inconclusivo')
  assert.match(result.motivos[0]!, /62% das linhas/)
  const clean = behaviour({ leitura_confiavel: false, problemas: ['x'] })
  assert.equal(judge({ comportamento: clean }).situacao, 'inconclusivo')
})

test('a regression in only some pairs does not refuse', () => {
  const after = [1000, 1000, 1000, 1000, 1000].map((ms, index) => ({
    dados_prontos_ms: ms,
    primeira_pintura_ms: index < 3 ? 700 : 400,
  }))
  assert.equal(judge({ changed: after }).situacao, 'comprovado')
})

test('without the whole script, or without any behaviour comparison, it stays promising', () => {
  const partial = behaviour({ roteiro_completo: false })
  assert.equal(judge({ comportamento: partial }).situacao, 'promissor')
  assert.equal(judge({ comportamento: null }).situacao, 'promissor')
})

test('a measure that is zero in the original cannot decide', () => {
  const result = judge({ medida: 'tela-travada' })
  assert.equal(result.situacao, 'inconclusivo')
  assert.match(result.motivos[0]!, /zero ou não foi medida/)
})

test('layout shift needs an absolute gain of 0,05', () => {
  const arms = { a: [round({ tela_pulando: 0.06 })], b: [round({ tela_pulando: 0.06 })] }
  const original = fill(undefined, { tela_pulando: 0.06 })
  const shifted = (value: number) =>
    judge({
      medida: 'tela-pulando',
      arms,
      original,
      changed: fill(undefined, { tela_pulando: value }),
    })
  assert.equal(shifted(0).situacao, 'comprovado')
  assert.equal(shifted(0.02).situacao, 'promissor')
})

test('noise of the original raises the required gain and above the limit nothing is proven', () => {
  const arm = (ms: number) => [round({ dados_prontos_ms: ms })]
  const noisy = judge({
    arms: { a: arm(2000), b: arm(2400) },
    changed: fill(undefined, { dados_prontos_ms: 1400 }),
  })
  assert.equal(noisy.situacao, 'promissor')
  const unstable = judge({ arms: { a: arm(2000), b: arm(2700) } })
  assert.equal(unstable.situacao, 'inconclusivo')
  assert.match(unstable.motivos[0]!, /instável/)
})

test('the summary takes medians per version and counts favourable pairs', () => {
  const pares: ParDeTela[] = [
    [2000, 1000],
    [2200, 900],
    [1800, 1900],
  ].map(([before, after]) => ({
    ordem: 'original-alterada',
    original: round({ dados_prontos_ms: before! }),
    alterada: round({ dados_prontos_ms: after! }),
  }))
  assert.deepEqual(summarizeScreenPairs(pares, { medida: 'dados-prontos', visita: 'primeira' }), {
    original: 2000,
    alterada: 1000,
    ganho_percentual: 50,
    ganho: 1000,
    pares_favoraveis: 2,
  })
})

test('the extra round is asked by scatter inside an arm, above the floor of the measure', () => {
  const deciding = { medida: 'dados-prontos', visita: 'primeira' } as const
  const arms = (a: number[], b: number[]): Arms => ({
    a: a.map((ms) => round({ dados_prontos_ms: ms })),
    b: b.map((ms) => round({ dados_prontos_ms: ms })),
  })
  assert.equal(needsExtraRound(arms([1000, 1100], [1050, 1000]), deciding, 2), false)
  assert.equal(needsExtraRound(arms([9503, 3366], [10384, 4504]), deciding, 2), true)
  assert.equal(needsExtraRound(arms([1000, 1000], [2000, 2000]), deciding, 2), true)
  // Tiny times scatter by a large share and still mean nothing.
  assert.equal(needsExtraRound(arms([20, 60], [40, 40]), deciding, 2), false)
  // Only the planned rounds count, so a third one does not change the answer.
  assert.equal(needsExtraRound(arms([1000, 1000, 5000], [1000, 1000]), deciding, 2), false)
})
