/** A second run costs as much as the first one, so it only happens when it can tell something new. */
import assert from 'node:assert/strict'
import test from 'node:test'

import { answerText } from '../../src/modules/axiom/investigate/answer.js'
import type { Ran } from '../../src/modules/axiom/investigate/bench.js'
import { readOpinion } from '../../src/modules/axiom/investigate/opinion.js'
import { aFewAtOnce } from '../../src/modules/axiom/investigate/pair.js'
import { Repeats } from '../../src/modules/axiom/investigate/repeats.js'
import { originOf } from '../../src/modules/axiom/investigate/review.js'

let drawn = 0
/** The product draws another code at each run, such as the reference of a reservation. */
const draw = () => `${String(++drawn).padStart(4, '0')}a8f54013ffde0b0a7a8a180f`
const at = Date.parse('2027-01-01T10:00:00Z')
const ran = (body: unknown, more: Partial<Ran> = {}): Ran => ({
  steps: [
    { n: 1, kind: 'pedido', label: 'POST /reservas', who: '', status: 201, body },
    { n: 2, kind: 'tela', label: 'fim', who: '', body: [`Referência ${draw()}`, 'Sala A'] },
  ],
  checks: [],
  error: '',
  videos: [],
  born: at,
  seeded: at,
  started: at,
  ended: at + 1000,
  folder: '/provas/a',
  ...more,
})
/** Both versions always answer like this, and it counts how many times they ran. */
function product(after: () => Ran, before: () => Ran) {
  let runs = 0
  const run = (): Promise<[Ran, Ran]> => {
    runs++
    return Promise.resolve([after(), before()])
  }
  return { run, runs: () => runs }
}
const reservation = (sala: string) => () => ran({ referencia: draw(), sala })

void test('a code that the product draws is learned once, and never hides another change', async () => {
  const repeats = new Repeats(1)
  const same = product(reservation('A'), reservation('A'))
  for (const file of ['a.mjs', 'b.mjs', 'c.mjs'])
    assert.deepEqual(await repeats.compare(same, file, await same.run()), [])
  // Three tests and a single repetition, which was the one that taught the code.
  assert.equal(same.runs(), 4)
  const moved = product(reservation('B'), reservation('A'))
  const [found] = await repeats.compare(moved, 'd.mjs', await moved.run())
  assert.deepEqual(found?.changed, ['sala: A → B'])
})

void test('a code learned in one request hides nothing in another one, nor beside one that stays', async () => {
  const repeats = new Repeats(1)
  const [ana, bia] = ['aa01a8f54013ffde0b0a7a8a180f', 'bb02a8f54013ffde0b0a7a8a180f']
  const taught = product(reservation('A'), reservation('A'))
  await repeats.compare(taught, 'a.mjs', await taught.run())
  assert.match(repeats.learned(), /POST \/reservas referencia: #28/)
  assert.equal(repeats.learned(), '')
  const order = (referencia: string) => () => {
    const { steps, ...rest } = ran({ referencia })
    return { ...rest, steps: [{ ...steps[0]!, label: 'GET /pedidos/1' }] }
  }
  const moved = product(order(bia), order(ana))
  const found = await repeats.compare(moved, 'b.mjs', await moved.run())
  assert.match(JSON.stringify(found), /referencia: aa01.* → bb02/)
  const list = (owner: string) => () => ran([{ ref: draw() }, { ref: owner }])
  const swapped = product(list(bia), list(ana))
  const seen = await repeats.compare(swapped, 'c.mjs', await swapped.run())
  assert.match(JSON.stringify(seen), /ref: aa01.* → bb02/)
  // What was learned is forgotten when the same place later keeps its code.
  const same = product(
    () => ran({ referencia: bia, sala: 'B' }),
    () => ran({ referencia: ana, sala: 'A' }),
  )
  const late = await repeats.compare(same, 'd.mjs', await same.run())
  assert.match(JSON.stringify(late), /referencia: aa01.* → bb02/)
})

void test('a check that passed once and failed once is never only a pass', async () => {
  const repeats = new Repeats(1)
  let turn = 0
  const check = (...all: boolean[]) => ({
    checks: all.map((passed) => ({
      name: 'total',
      got: passed,
      wanted: true,
      passed,
      rule: '',
      after: 1,
    })),
  })
  const race = product(
    () => ran({ total: turn++ ? 0 : 10 }, check(turn === 1)),
    () => ran({ total: 5 }, check(true)),
  )
  const [after, before] = await race.run()
  await repeats.compare(race, 'a.mjs', [after, before])
  assert.deepEqual(repeats.swung('a.mjs', after), ['total'])
  assert.deepEqual(repeats.swung('b.mjs', after), [])
  // Looking twice in one run and three times in the other is not a failure.
  let looks = 1
  const list = product(
    () => ran({ total: ++looks }, check(...Array.from({ length: looks }, () => true))),
    () => ran({ total: 0 }, check(true)),
  )
  const [now, old] = await list.run()
  await repeats.compare(list, 'c.mjs', [now, old])
  assert.deepEqual(repeats.swung('c.mjs', now), [])
})

void test('a code that only one version draws is a change', async () => {
  const repeats = new Repeats(1)
  const fixed = 'aa01a8f54013ffde0b0a7a8a180f'
  const now = product(reservation('A'), () => ran({ referencia: fixed, sala: 'A' }))
  for (const file of ['a.mjs', 'b.mjs']) {
    const found = await repeats.compare(now, file, await now.run())
    assert.match(JSON.stringify(found), /referencia: aa01/)
  }
})

void test('a test that stopped in both versions is corrected, and not repeated', async () => {
  const repeats = new Repeats(1)
  const stopped =
    (sala: string, error = 'o botão não apareceu') =>
    () =>
      ran({ sala }, { error })
  const broken = product(stopped('B'), stopped('A'))
  assert.deepEqual(await repeats.compare(broken, 'a.mjs', await broken.run()), [])
  assert.equal(broken.runs(), 1)
  const [after, before] = await broken.run()
  const result = { id: 'a', title: 'A', before, after, differences: [] }
  const text = answerText([result], () => undefined)
  assert.match(text, /A tela onde parou:\n.*Referência/)
  assert.match(text, /Parou no mesmo lugar nas duas versões, então nada foi comparado/)
  assert.equal(text.match(/A tela onde parou/g)?.length, 1)
  assert.doesNotMatch(text, /Cada corrida levou/)
  const slow = { ...result, after: { ...after, started: 0, ended: 118_600 } }
  assert.match(
    answerText([slow], () => undefined),
    /Cada corrida levou 119 s/,
  )
  // Two stops in different places are a difference, and the product may be the cause of one.
  const apart = product(stopped('B', 'Erro interno'), stopped('A'))
  const found = await repeats.compare(apart, 'b.mjs', await apart.run())
  assert.match(JSON.stringify(found), /sala: A → B/)
})

void test('the proof of a defect runs again only when it ran once', async () => {
  const check = (passed: boolean) => ({
    checks: [{ name: 'sala', got: passed, wanted: true, passed, rule: '', after: 1 }],
  })
  const broke = (sala: string) =>
    product(
      () => ran({ sala }, check(false)),
      () => ran({ sala: 'A' }, check(true)),
    )
  const opinion = readOpinion({
    tipo: 'chamado',
    entendi: 'x',
    veredito: 'reprovar',
    resumo: 'x',
    defeitos: [{ titulo: 'Sala errada', gravidade: 'grave', regra: 'x', provas: ['a: sala'] }],
  })
  const tools = { fileOf: (id: string) => `/provas/${id}/${id}.mjs`, onProgress: () => undefined }
  for (const [sala, runs] of [
    ['B', 2],
    ['A', 2],
  ] as const) {
    const repeats = new Repeats(1)
    const both = broke(sala)
    const [after, before] = await both.run()
    const file = tools.fileOf('a')
    const differences = await repeats.compare(both, file, [after, before])
    const results = new Map([['a', { id: 'a', title: 'A', before, after, differences }]])
    assert.deepEqual(await repeats.confirm(both, opinion, results, tools), [])
    assert.equal(both.runs(), runs)
    // The second time it passed, so the condition is still unknown.
    const other = product(
      () => ran({ sala }, check(true)),
      () => ran({ sala: 'A' }, check(true)),
    )
    const again = await new Repeats(1).confirm(other, opinion, results, tools)
    assert.match(again.join(), /"Sala errada": na repetição, "sala" deu outro resultado/)
  }
})

void test('a defect that only happens sometimes is accepted with its condition, and is never called new', async () => {
  const check = (passed: boolean) => ({
    checks: [{ name: 'sala', got: passed, wanted: true, passed, rule: '', after: 1 }],
  })
  const opinion = (explicacoes: object) =>
    readOpinion({
      tipo: 'chamado',
      entendi: 'x',
      veredito: 'aprovar',
      resumo: 'x',
      defeitos: [
        { titulo: 'Duas na mesma sala', gravidade: 'grave', regra: 'x', provas: ['a: sala'] },
      ],
      explicacoes,
    })
  const tools = { fileOf: (id: string) => `/provas/${id}/${id}.mjs`, onProgress: () => undefined }
  for (const [failsBefore, origin] of [
    [true, 'antes'],
    [false, 'indeterminada'],
  ] as const) {
    const [after, before] = [ran({}, check(false)), ran({}, check(true))]
    const results = new Map([['a', { id: 'a', title: 'A', before, after, differences: [] }]])
    const asked = opinion({})
    assert.equal(originOf(asked.defects[0]!, results), 'entrega')
    const again = product(
      () => ran({}, check(true)),
      () => ran({}, check(!failsBefore)),
    )
    const repeats = new Repeats(1)
    const [problem = ''] = await repeats.confirm(again, asked, results, tools)
    assert.match(problem, /às vezes[^]*"instavel a"/)
    const told = opinion({ 'instavel a': 'Dois pedidos no mesmo instante.' })
    assert.deepEqual(await repeats.confirm(again, told, results, tools), [])
    assert.equal(originOf(told.defects[0]!, results), origin)
  }
})

void test('a few at a time, and the answers keep the order', async () => {
  let [now, most] = [0, 0]
  const answers = await aFewAtOnce([30, 10, 20, 5], 2, async (time) => {
    most = Math.max(most, ++now)
    await new Promise((done) => setTimeout(done, time))
    now--
    return time
  })
  assert.deepEqual(answers, [30, 10, 20, 5])
  assert.equal(most, 2)
  await assert.rejects(
    aFewAtOnce([1], 1, () => Promise.reject(new Error('parou'))),
    /parou/,
  )
})
