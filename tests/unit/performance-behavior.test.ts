import assert from 'node:assert/strict'
import { test } from 'node:test'

import { compareReadings } from '../../src/modules/performance/screen/behavior/compare.js'
import { decodePng, encodePng } from '../../src/modules/performance/screen/behavior/png.js'
import type { SituationReading } from '../../src/modules/performance/screen/behavior/types.js'
import { parseMeasureScript } from '../../src/modules/performance/screen/script.js'

const picture = (value: number) =>
  encodePng({ width: 20, height: 20, rgb: Buffer.alloc(20 * 20 * 3, value) })

const base: SituationReading = {
  situacao: 'abertura',
  janela: 'computador',
  estrutura: ['título: Loja', '- heading "Pedidos"', '- button "Exportar"', '- text: Ana'],
  texto: ['Pedidos', 'Exportar', 'Ana', 'Total R$ 10,00'],
  console: [],
  falhas_de_rede: [],
  chamadas: ['GET /api/orders?page=0', 'GET /api/stock', 'GET /api/stock'],
  simultaneas: 1,
  foco: 'nenhum elemento',
  downloads: [],
  falhas: [],
  print: picture(200),
}

const reading = (change: Partial<SituationReading> = {}) => ({
  situacoes: [{ ...base, ...change }],
})

const compare = (change: Partial<SituationReading>, again: Partial<SituationReading> = {}) =>
  compareReadings(reading(), reading(again), reading(change))

test('equal readings refuse nothing and flag nothing', () => {
  const result = compare({})
  assert.deepEqual(result.reprovam, [])
  assert.deepEqual(result.imagens, [])
  assert.equal(result.chamadas_mudaram, false)
  assert.equal(result.roteiro_completo, false)
})

test('removed text is named for a person', () => {
  const [difference, ...rest] = compare({ texto: ['Pedidos', 'Exportar', 'Ana'] }).reprovam
  assert.equal(rest.length, 0)
  assert.match(difference!.original, /sumiu: Total R\$ 10,00/)
})

test('the same lines in another order are refused', () => {
  const result = compare({ texto: ['Pedidos', 'Ana', 'Exportar', 'Total R$ 10,00'] })
  assert.match(result.reprovam[0]!.alterada, /ordem mudou/)
})

test('a disabled button is refused', () => {
  const estrutura = base.estrutura.map((line) =>
    line.replace('"Exportar"', '"Exportar" [disabled]'),
  )
  assert.match(compare({ estrutura }).reprovam[0]!.alterada, /disabled/)
})

test('only a console error the original did not have is refused', () => {
  const known = { console: ['console: 404'] }
  assert.equal(compareReadings(reading(known), reading(), reading(known)).reprovam.length, 0)
  const [difference] = compare({ console: ['erro da página: x is undefined'] }).reprovam
  assert.equal(difference!.tipo, 'console')
})

test('a clock that changes by itself is left out, a real change beside it is not', () => {
  const at = (time: string, name = 'Ana') => ({
    texto: ['Pedidos', `Atualizado às ${time} hoje`, name, 'Total R$ 10,00'],
  })
  const run = (changed: Partial<SituationReading>) =>
    compareReadings(reading(at('12:00:01')), reading(at('12:00:05')), reading(changed))
  const clean = run(at('12:01:40'))
  assert.deepEqual(clean.reprovam, [])
  assert.equal(clean.instaveis.length, 1)
  assert.equal(run(at('12:01:40', 'Bia')).reprovam.length, 1)
})

test('a screen that mostly changes by itself cannot support proof', () => {
  const ids = (seed: string) => ({
    texto: Array.from({ length: 10 }, (_, i) => `id ${seed}${i}`),
  })
  const result = compareReadings(reading(ids('a')), reading(ids('b')), reading(ids('c')))
  assert.match(result.reprovam[0]!.alterada, /não dá para comprovar/)
})

test('a declared change of calls is accepted only when it matches exactly', () => {
  const chamadas = ['GET /api/orders?page=0', 'GET /api/stock']
  const rule = { chamada: 'GET /api/stock', de: 2, para: 1 }
  const run = (declared = [rule], changed = chamadas) =>
    compareReadings(reading(), reading(), reading({ chamadas: changed }), declared)
  const accepted = run()
  assert.deepEqual(accepted.reprovam, [])
  assert.equal(accepted.declaradas.length, 1)
  assert.equal(accepted.chamadas_mudaram, true)
  assert.equal(run([{ ...rule, para: 0 }]).reprovam.length > 0, true)
  assert.equal(run([]).reprovam[0]!.tipo, 'chamadas')
  const otherQuery = ['GET /api/orders?page=1', 'GET /api/stock']
  assert.equal(run([rule], otherQuery).reprovam.length, 1)
  assert.match(run([rule], base.chamadas).reprovam[0]!.alterada, /não aconteceu/)
})

test('order and parallelism flag the calls without refusing', () => {
  const result = compare({ chamadas: [...base.chamadas].reverse(), simultaneas: 3 })
  assert.deepEqual(result.reprovam, [])
  assert.equal(result.chamadas_mudaram, true)
})

test('a failed step, lost focus and a lost download are refused', () => {
  const conferir = { situacao: 'conferir: gráfico', downloads: ['a.xlsx (com conteúdo)'] }
  const run = (change: Partial<SituationReading>) =>
    compareReadings(reading(conferir), reading(conferir), reading({ ...conferir, ...change }))
  assert.match(run({ falhas: ['"canvas" não apareceu'] }).reprovam[0]!.alterada, /canvas/)
  assert.match(run({ foco: 'button "Sair"' }).reprovam[0]!.alterada, /foco/)
  assert.match(run({ downloads: [] }).reprovam[0]!.original, /a\.xlsx/)
})

test('a step that fails already in the original gives no proof', () => {
  const broken = { falhas: ['"#x" não apareceu'] }
  const result = compareReadings(reading(broken), reading(broken), reading(broken))
  assert.match(result.reprovam[0]!.original, /nem na original/)
})

test('pixel differences are reported for analysis and never refuse', () => {
  const result = compare({ print: picture(10) })
  assert.deepEqual(result.reprovam, [])
  assert.equal(result.imagens[0]!.pixels_percentual, 100)
  assert.match(result.imagens[0]!.arquivo, /^comportamento\/1-computador-abertura-diferenca\.png$/)
  assert.equal(decodePng(picture(7)).rgb[0], 7)
})

test('states only intercept reads and declared calls need two different counts', () => {
  const script = { nome: 'T', caminho: '/t', pronto: '#a' }
  assert.throws(
    () =>
      parseMeasureScript({
        ...script,
        estados: [{ nome: 'e', api: 'POST /x', status: 500, esperar: '.a' }],
        chamadas_esperadas: [{ chamada: 'GET /x', de: 1, para: 1 }],
      }),
    (error: Error) =>
      /estados\[0\]\.api/.test(error.message) && /chamadas_esperadas\[0\]/.test(error.message),
  )
})
