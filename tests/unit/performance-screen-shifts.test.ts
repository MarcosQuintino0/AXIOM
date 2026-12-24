import assert from 'node:assert/strict'
import test from 'node:test'

import { medianMetrics } from '../../src/modules/performance/screen/measure/metrics.js'
import type { MeasuredVisit } from '../../src/modules/performance/screen/measure/round.js'
import { intermittentShifts } from '../../src/modules/performance/screen/measure/shift-leads.js'

const call = { tipo: 'dados', metodo: 'GET', caminho: '/api/avisos', fim_ms: 900 }

interface Options {
  selector?: string | undefined
  at?: number | undefined
  kind?: 'primeira' | 'retorno'
}

function visit(score: number | null, { selector, at, kind = 'primeira' }: Options = {}) {
  const items = selector ? [{ node: { selector }, score }] : []
  return {
    visit: { tipo: kind, medidas: { tela_pulando: score }, chamadas: [call] },
    run: { report: { audits: { 'layout-shifts': { details: { items } } } } },
    shifts: at === undefined ? [] : [{ moved: 'main > ul.lista', inserted: '', score, at }],
  } as unknown as MeasuredVisit
}

const moved = { selector: 'body > main > ul.lista', at: 950 }

test('a jump in only part of the visits is told with the element and the answer before it', () => {
  const visits = [
    visit(0.181, moved),
    visit(0.015),
    visit(0.181, moved),
    visit(0.015),
    visit(0.181, moved),
  ]
  const [lead] = intermittentShifts(visits)
  assert.equal(
    lead!.text,
    'A tela pula em 3 de 5 visitas (0,181): main > ul.lista muda de lugar, depois da resposta de GET /api/avisos.',
  )
  assert.equal(lead!.impact, 362)
})

test('several answers right before the jump are all told, one per route', () => {
  const jumped = visit(0.181, moved)
  const answered = (caminho: string) => ({ ...call, caminho }) as (typeof jumped.visit.chamadas)[0]
  jumped.visit.chamadas = ['/api/itens/1', '/api/itens/2', '/api/resumo'].map(answered)
  const [lead] = intermittentShifts([jumped, visit(0)])
  assert.match(lead!.text, /respostas de GET \/api\/itens\/\{id\}, GET \/api\/resumo \(confira/)
})

test('no lead when every visit jumps, none does or the shift is tiny', () => {
  assert.deepEqual(intermittentShifts([visit(0.18), visit(0.17)]), [])
  assert.deepEqual(intermittentShifts([visit(0), visit(0)]), [])
  assert.deepEqual(intermittentShifts([visit(0.015), visit(0)]), [])
  assert.deepEqual(intermittentShifts([visit(null)]), [])
})

test('falls back to the page record, to no element and to the return visit', () => {
  const [recorded] = intermittentShifts([visit(0.2, { at: 5000 }), visit(0)])
  assert.match(recorded!.text, /main > ul\.lista muda de lugar\.$/)
  const [unknown] = intermittentShifts([visit(0.2), visit(0)])
  assert.match(unknown!.text, /sem elemento identificado/)
  const back = [visit(0.2, { kind: 'retorno' }), visit(0, { kind: 'retorno' })]
  assert.match(intermittentShifts(back)[0]!.text, /^No retorno, a tela pula em 1 de 2 visitas/)
})

test('a round sums the layout shift by its worst visit and the rest by the median', () => {
  const metrics = (tela_pulando: number | null, dados_prontos_ms: number) => ({
    conteudo_principal_ms: 1,
    dados_prontos_ms,
    primeira_pintura_ms: 1,
    tela_travada_ms: 0,
    tela_pulando,
    requisicoes: 1,
    bytes: {
      documento: 1,
      script: 0,
      estilo: 0,
      imagem: 0,
      fonte: 0,
      dados: 0,
      outros: 0,
      total: 1,
    },
  })
  const found = medianMetrics([metrics(0.015, 100), metrics(0.181, 200), metrics(0.015, 900)])
  assert.equal(found.tela_pulando, 0.181)
  assert.equal(found.dados_prontos_ms, 200)
  assert.equal(medianMetrics([metrics(null, 1)]).tela_pulando, null)
})
