import assert from 'node:assert/strict'
import { test } from 'node:test'

import { compareReadings } from '../../src/modules/performance/screen/behavior/compare.js'
import { decodePng, encodePng } from '../../src/modules/performance/screen/behavior/png.js'
import {
  readChanged,
  type Reader,
  readOriginals,
} from '../../src/modules/performance/screen/behavior/reread.js'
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
  assert.match(difference!.original, /estava na tela: "Total R\$ 10,00"/)
  assert.equal(difference!.alterada, 'sumiu (1 linha)')
})

test('the same lines in another order are refused', () => {
  const result = compare({ texto: ['Pedidos', 'Ana', 'Exportar', 'Total R$ 10,00'] })
  assert.match(result.reprovam[0]!.alterada, /ordem mudou/)
})

test('a disabled button is refused', () => {
  const estrutura = base.estrutura.map((line) =>
    line.replace('"Exportar"', '"Exportar" [disabled]'),
  )
  assert.match(
    compare({ estrutura }).reprovam[0]!.alterada,
    /virou botão "Exportar" \(desabilitado\)/,
  )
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
  assert.equal(result.leitura_confiavel, false)
  assert.match(result.problemas[0]!, /mudam sozinhas/)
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
  assert.deepEqual(accepted.chamadas_por_situacao, [
    {
      situacao: 'abertura',
      janela: 'computador',
      original: { total: 3, simultaneas: 1 },
      alterada: { total: 2, simultaneas: 1 },
    },
  ])
  assert.equal(run([{ ...rule, para: 0 }]).reprovam.length > 0, true)
  assert.equal(run([]).reprovam[0]!.tipo, 'chamadas')
  const otherQuery = ['GET /api/orders?page=1', 'GET /api/stock']
  assert.equal(run([rule], otherQuery).reprovam.length, 1)
  assert.match(run([rule], base.chamadas).reprovam[0]!.alterada, /não aconteceu/)
})

test('more calls at once flag the calls without refusing; order alone does not', () => {
  const faster = compare({ simultaneas: 3 })
  assert.deepEqual(faster.reprovam, [])
  assert.equal(faster.chamadas_mudaram, true)
  assert.equal(compare({ chamadas: [...base.chamadas].reverse() }).chamadas_mudaram, false)
  assert.equal(compare({ simultaneas: 3 }, { simultaneas: 3 }).chamadas_mudaram, false)
  assert.equal(compare({ simultaneas: 2 }, { simultaneas: 3 }).chamadas_mudaram, false)
})

// The dashboard of the lab: the same seven calls, in the order each run happened to start them.
test('the dashboard with its empty text removed does not say that the calls changed', () => {
  const orders = (status: string) => `GET /api/v1/orders?size=1&status=${status}`
  const stock = 'GET /api/v1/reports/low-stock?threshold=50'
  const commissions = 'GET /api/v1/reports/commissions?from=2025-01-01&to=2025-12-31'
  const rest = [orders('APPROVED'), orders('PROCESSING'), commissions]
  const usual = [orders('SUBMITTED'), stock, stock, ...rest, 'GET /avisos.json']
  const late = [orders('SUBMITTED'), stock, rest[0]!, stock, ...rest.slice(1), 'GET /avisos.json']
  const run = (chamadas: string[]) => reading({ chamadas, simultaneas: 3 })
  const result = compareReadings(run(usual), run(usual), run(late))
  assert.equal(result.chamadas_mudaram, false)
})

test('a failed step, lost focus and a lost download are refused', () => {
  const conferir = { situacao: 'conferir: gráfico', downloads: ['a.xlsx (com conteúdo)'] }
  const run = (change: Partial<SituationReading>) =>
    compareReadings(reading(conferir), reading(conferir), reading({ ...conferir, ...change }))
  assert.match(run({ falhas: ['"canvas" não apareceu'] }).reprovam[0]!.alterada, /canvas/)
  assert.match(run({ foco: 'button "Sair"' }).reprovam[0]!.alterada, /foco/)
  assert.match(run({ downloads: [] }).reprovam[0]!.original, /a\.xlsx/)
})

test('a step that fails in the original, or in only one of its readings, gives no proof', () => {
  const broken = { falhas: ['"#x" não apareceu'] }
  const always = compareReadings(reading(broken), reading(broken), reading(broken))
  assert.equal(always.leitura_confiavel, false)
  assert.match(always.problemas[0]!, /nem na original/)
  const once = compareReadings(reading(broken), reading(), reading())
  assert.equal(once.leitura_confiavel, false)
  assert.match(once.problemas[0]!, /não se comportou igual/)
})

test('a changed column is told with its name, an example and the number of rows', () => {
  const table = (balance: (row: number) => string) => ({
    texto: [
      'Extrato',
      'Vencimento\tValor\tSaldo',
      ...Array.from({ length: 1507 }, (_, row) => `dia ${row}\tR$ 1,00\t${balance(row)}`),
    ],
  })
  const before = table((row) => `R$ ${row},00`)
  const result = compareReadings(
    reading(before),
    reading(before),
    reading(table((row) => `R$ ${row},50`)),
  )
  assert.equal(
    result.reprovam[0]!.alterada,
    'a coluna "Saldo" mudou em 1.507 linhas; exemplo: R$ 0,00 virou R$ 0,50',
  )
  const hidden = {
    texto: before.texto.map((line) => line.split('\t').slice(0, 2).join('\t')),
  }
  const narrow = compareReadings(reading(before), reading(before), reading(hidden))
  assert.match(narrow.reprovam[0]!.alterada, /a coluna "Saldo" não aparece mais/)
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

/** A reader that hands out the given readings in order and remembers what was asked. */
function scripted(...changes: Partial<SituationReading>[]) {
  const asked: (number | undefined)[] = []
  const read: Reader = (only) => {
    asked.push(only?.length)
    return Promise.resolve(reading(changes[asked.length - 1]))
  }
  return { read, asked }
}

const failed = { falhas: ['o passo 1 não funcionou'] }

test('originals that disagree on a step are read a third time and the agreeing two count', async () => {
  for (const order of [
    [failed, {}, {}],
    [{}, failed, {}],
  ]) {
    const { read, asked } = scripted(...order)
    const [first, second] = await readOriginals(read)
    const result = compareReadings(first, second, reading())
    assert.deepEqual(asked, [undefined, undefined, 1])
    assert.equal(result.leitura_confiavel, true)
    assert.match(result.instaveis[0]!, /uma das três leituras da original/)
  }
  const agreeing = scripted({}, {})
  await readOriginals(agreeing.read)
  assert.equal(agreeing.asked.length, 2)
  const hopeless = scripted(failed, {}, { falhas: ['outra falha'] })
  const [first, second] = await readOriginals(hopeless.read)
  assert.equal(compareReadings(first, second, reading()).leitura_confiavel, false)
})

test('a changed version that fails is read once more and only passes if that one works', async () => {
  const originals = await readOriginals(scripted({}, {}).read)
  const broken = scripted(failed, failed)
  const refused = compareReadings(...originals, await readChanged(broken.read, originals))
  assert.equal(refused.reprovam.length, 1)
  assert.deepEqual(broken.asked, [undefined, 1])
  const flaky = scripted(failed, {})
  const passed = compareReadings(...originals, await readChanged(flaky.read, originals))
  assert.deepEqual(passed.reprovam, [])
  assert.match(passed.instaveis[0]!, /falhou uma vez e funcionou na releitura/)
  const noisy = scripted({ ...failed, console: ['erro da página: x'] }, {})
  const kept = compareReadings(...originals, await readChanged(noisy.read, originals))
  assert.equal(kept.reprovam[0]!.tipo, 'console')
})

test('a screen seen without data calls does not need "estados"', () => {
  const read = (data?: number) => ({
    situacoes: ['abertura', 'conferir: ordenar'].map((situacao) => ({
      ...base,
      situacao,
      ...(data === undefined ? {} : { chamadas_de_dados: data }),
    })),
  })
  const none = compareReadings(read(0), read(0), read(0))
  assert.equal(none.roteiro_completo, true)
  assert.equal(none.sem_chamadas_de_dados, true)
  for (const changed of [read(1), read()]) {
    const result = compareReadings(read(0), read(0), changed)
    assert.equal(result.roteiro_completo, false)
    assert.equal(result.sem_chamadas_de_dados, undefined)
  }
  const onlyOpening = { situacoes: [{ ...base, chamadas_de_dados: 0 }] }
  assert.equal(compareReadings(onlyOpening, onlyOpening, onlyOpening).roteiro_completo, false)
})
