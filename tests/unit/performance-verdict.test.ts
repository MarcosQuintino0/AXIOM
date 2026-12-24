import assert from 'node:assert/strict'
import test from 'node:test'

import { summarizePairs } from '../../src/modules/performance/api/statistics.js'
import { judge, type VerdictInput } from '../../src/modules/performance/api/verdict.js'
import { pairs, round } from '../support/performance-fixtures.js'

const five = (before: number, after: number) =>
  pairs(Array.from({ length: 5 }, (): [number, number] => [before, after]))

function input(pares = five(500, 200), change: Partial<VerdictInput> = {}): VerdictInput {
  return {
    pares,
    resumo: change.resumo ?? summarizePairs(pares, 'p99'),
    estabilidade: { diferenca_percentual: 2, limite_percentual: 5, estavel: true },
    equivalencia: { comparadas: 10, iguais: 10, diferencas: [], da_api: 4 },
    consultas: null,
    erroMaximoPercentual: 1,
    ...change,
  }
}

const situation = (value: VerdictInput) => judge(value).situacao

test('proven only with every criterion', () => {
  assert.equal(situation(input()), 'comprovado')
  assert.equal(situation(input(five(500, 200), { equivalencia: null })), 'inconclusivo')
  assert.equal(situation(input(five(500, 200).slice(0, 4))), 'inconclusivo')
  assert.equal(situation(input(five(500, 200), { estabilidade: null })), 'inconclusivo')
  const unstable = { diferenca_percentual: 9, limite_percentual: 5, estavel: false }
  assert.equal(situation(input(five(500, 200), { estabilidade: unstable })), 'inconclusivo')
})

test('noise of the original raises the required gain', () => {
  const noise = (diferenca_percentual: number) => ({
    estabilidade: { diferenca_percentual, limite_percentual: 25, estavel: true },
  })
  assert.equal(situation(input(five(500, 400), noise(9))), 'comprovado')
  assert.equal(situation(input(five(500, 400), noise(18))), 'inconclusivo')
  assert.equal(situation(input(five(500, 320), noise(18))), 'comprovado')
  assert.equal(situation(input(five(500, 325), noise(18))), 'inconclusivo')
})

test('relevance: 50 ms, fewer queries without growth, target or capacity', () => {
  const small = five(100, 70)
  assert.equal(situation(input(small)), 'promissor')
  const grows = { original: [13, 103], alterada: [4, 4] }
  assert.equal(situation(input(small, { consultas: grows })), 'comprovado')
  const flat = { original: [103], alterada: [4] }
  assert.equal(situation(input(small, { consultas: flat })), 'promissor')
  const stillGrows = { original: [13, 103], alterada: [5, 50] }
  assert.equal(situation(input(small, { consultas: stillGrows })), 'promissor')
  assert.equal(situation(input(small, { metaAlcancada: true })), 'comprovado')
  assert.equal(situation(input(small, { capacidadeGanhoPercentual: 25 })), 'comprovado')
  assert.equal(situation(input(five(1000, 920))), 'promissor')
})

test('changed behaviour and worse timing discard the change', () => {
  const different = { comparadas: 10, iguais: 9, diferencas: [] }
  assert.equal(situation(input(five(500, 200), { equivalencia: different })), 'descartado')
  assert.equal(situation(input(five(200, 260))), 'descartado')
  const failing = five(500, 200)
  failing[0]!.alterada = round(200, { erros_percentual: 3 })
  assert.equal(situation(input(failing)), 'descartado')
})

test('oscillation and dropped calls are inconclusive', () => {
  const mixed = pairs([
    [500, 200],
    [500, 200],
    [500, 200],
    [500, 200],
    [500, 600],
  ])
  assert.equal(situation(input(mixed)), 'inconclusivo')
  const dropped = five(500, 200)
  dropped[2]!.alterada = round(200, { descartadas: 4 })
  assert.match(judge(input(dropped)).motivos.join(), /descartadas/)
  assert.equal(situation(input([], { resumo: input().resumo })), 'inconclusivo')
})

test('a small gain must also appear in the typical time', () => {
  const steady = five(1000, 850).map((pair) => ({
    ...pair,
    alterada: { ...pair.alterada, mediana_ms: pair.original.mediana_ms },
  }))
  const verdict = judge(input(steady))
  assert.equal(verdict.situacao, 'inconclusivo')
  assert.match(verdict.motivos[0]!, /só nas chamadas mais lentas/)
  assert.equal(situation(input(five(1000, 850))), 'comprovado')
})
