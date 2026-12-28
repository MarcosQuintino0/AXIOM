import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import type { AgentCall } from '../../src/modules/axiom/claude-agent.js'
import { applyAnswer, questionFor, unanalysed } from '../../src/modules/axiom/coverage/analysis.js'
import { confirmRule } from '../../src/modules/axiom/coverage/choices.js'
import {
  type Area,
  type Case,
  type CoverageMap,
  emptyMap,
  type KnownTest,
  type RuleOrigin,
  type SourceGroup,
  sourceGroups,
} from '../../src/modules/axiom/coverage/model.js'
import { definedCase, doubtCase, ruleOf } from '../../src/modules/axiom/coverage/rule-cases.js'
import type { FileKind, SourceFile } from '../../src/modules/axiom/coverage/sources.js'
import type { Rule as KnownRule } from '../../src/modules/axiom/knowledge-rules.js'
import { openShop, sandbox } from '../support/coverage-product.js'

interface Asked {
  sources: { id: string; kind: string; text: string }[]
  areas: { id: string; name: string; module: string; detail: string }[]
  known: { id: string; area: string; title: string; expected: string }[]
  tests: { file: string; title: string }[]
}
// type rationale: the context is the JSON that the module under test wrote.
const askedIn = (call: AgentCall) => JSON.parse(call.context) as Asked

/** One word for each private source, so that any part of it is noticed in the question. */
const contractWords = ['campo_do_contrato', 'Resumo do contrato', 'ModuloContrato', 'Recusar · 422']
const serverWords = ['/interno', 'comando_do_servidor']
const privateWords = ['palavra_da_biblioteca', 'palavra_do_chamado']
const screenWords = ['Tela de rotas', '/rotas', 'Estoque']
const documentWords = ['no máximo R$ 50,00', 'prazo de entrega']

const contract = {
  openapi: '3.0.3',
  info: { title: 'Loja', version: '1' },
  paths: {
    '/api/entregas': {
      post: {
        ...{ tags: ['ModuloContrato'], summary: 'Resumo do contrato' },
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { campo_do_contrato: { type: 'integer', minimum: 1, maximum: 9 } },
              },
            },
          },
        },
        responses: { 201: {}, 422: {} },
      },
    },
  },
}
const documentText = `# Manual

## Pedidos

O desconto de um pedido pode ser de no máximo R$ 50,00.

## POST /api/entregas

O prazo de entrega deve ser de até 9 dias.
`
const server = `app.get('/interno', comando_do_servidor)
res.cookie('s', id, { path: '/' })`
const observed = [{ text: 'palavra_da_biblioteca na tela.', origin: 'n.md', stale: false }]
const knowledge: KnownRule[] = [
  {
    ...{ id: 'k1', title: 'palavra_da_biblioteca', state: 'approved', stale: false },
    ...{ blocked: false, version: '1', observed, contests: [], sources: [], area: 'Pedidos' },
    approved: { text: 'O pedido deve ter palavra_da_biblioteca.', origin: 'a.md' },
  },
]
const tickets = [
  { id: '7', title: 'Pedidos', acceptanceCriteria: ['O pedido deve ter palavra_do_chamado.'] },
]
const noAnswer = { cases: [], questions: [], links: [], findings: [] }

/** The real update over files on disk, with a fake agent that records the whole call. */
async function shop(
  t: TestContext,
  picked: SourceGroup[],
  answer: (asked: Asked) => unknown = () => noAnswer,
) {
  const box = sandbox()
  box.write('web', 'docs/openapi.json', JSON.stringify(contract))
  box.write('web', 'docs/manual.md', documentText)
  box.write(
    'web',
    'src/routes.ts',
    "export const routes = [{ path: '/rotas', label: 'Tela de rotas', component: Rotas }]",
  )
  box.write('web', 'src/server.ts', server)
  box.write('qa', 'a.spec.ts', "test('entrega no prazo', () => { expect(1).toBe(1) })")
  const calls: AgentCall[] = []
  const agent = async (call: AgentCall) => {
    calls.push(call)
    return {
      ...{ answer: answer(askedIn(call)), text: '', remark: '', model: 'fake', session: '' },
      ...{ durationMs: 1, costUsd: undefined },
    }
  }
  const space = openShop(box, { allowed: true, agents: { claude: agent } })
  t.after(async () => {
    await space.close()
    box.dispose()
  })
  const map = space.coverage
  assert.ok(map)
  const read = map.read.bind(map)
  map.read = async (selection) => Object.assign(await read(selection), { knowledge, tickets })
  await map.start({ version: '1', picked })
  const update = async () => {
    map.update.start('claude')
    for (let turn = 0; map.update.running && turn < 500; turn++)
      await new Promise((done) => setTimeout(done, 5))
    assert.equal(map.need().update?.status, 'done', map.need().update?.problem)
    return calls.at(-1)
  }
  return { box, map, calls, update }
}
const has = (call: AgentCall, words: readonly string[], wanted: boolean) => {
  const whole = JSON.stringify(call)
  for (const word of words) assert.equal(whole.includes(word), wanted, word)
}

test('with every source selected only documents and screens reach the agent', async (t) => {
  const { map, update } = await shop(t, [...sourceGroups])
  const everything = JSON.stringify(map.need())
  for (const word of [...contractWords, ...privateWords, '/interno'])
    assert.ok(everything.includes(word), `the local map has ${word}`)
  const call = await update()
  assert.ok(call)
  has(call, [...contractWords, ...serverWords, ...privateWords], false)
  has(call, [...screenWords, ...documentWords, 'entrega no prazo'], true)
  const { sources, areas, known } = askedIn(call)
  assert.deepEqual(sources.map(({ id }) => id).toSorted(), [
    'demo/loja:docs/manual.md',
    'demo/loja:index.html',
    'demo/loja:src/routes.ts',
  ])
  assert.ok(areas.every(({ detail }) => !/^(?:GET|POST) /.test(detail)))
  const ids = new Set(areas.map(({ id }) => id))
  const delivery = known.find(({ title }) => title.includes('prazo de entrega'))
  assert.equal(delivery?.area, '', 'the sentence is known without its operation')
  assert.ok(known.some(({ area, title }) => ids.has(area) && title.includes('no máximo')))
})

test('only the contract selected never starts an agent', async (t) => {
  const { map, calls, update } = await shop(t, ['contract', 'tickets'])
  assert.ok(map.need().files['demo/loja:src/routes.ts'], 'the local reading still uses scripts')
  assert.deepEqual(map.unread, [])
  await update()
  assert.equal(calls.length, 0)
  assert.match(map.need().history[0]?.summary ?? '', /Nenhuma fonte nova/)
})

test('documents and contract selected do not share any screen', async (t) => {
  const { update } = await shop(t, ['documents', 'contract'])
  const call = await update()
  assert.ok(call)
  has(call, [...contractWords, ...serverWords, ...privateWords, ...screenWords], false)
  has(call, documentWords, true)
  assert.deepEqual(askedIn(call).areas, [])
})

test('only the frontend selected does not share documents', async (t) => {
  const { update } = await shop(t, ['frontend'])
  const call = await update()
  assert.ok(call)
  has(call, [...contractWords, ...serverWords, ...privateWords, ...documentWords], false)
  has(call, screenWords, true)
})

test('a source that the person takes out leaves the next question', async (t) => {
  const { map, box, update } = await shop(t, [...sourceGroups])
  await update()
  const change = (text: string) => {
    box.write('web', 'docs/manual.md', `${documentText}\n${text}\n`)
    box.write('web', 'index.html', `<title>Loja</title><a href="/estoque">Estoque</a>${text}`)
  }
  await map.start({ version: '1', picked: ['frontend', 'contract'] })
  assert.ok(JSON.stringify(map.need().cases).includes('no máximo'), 'the confirmed case stays')
  change('primeira')
  const screens = await update()
  assert.ok(screens)
  has(screens, documentWords, false)
  has(screens, ['Estoque'], true)
  await map.start({ version: '1', picked: ['documents', 'contract'] })
  change('segunda')
  const documents = await update()
  assert.ok(documents)
  has(documents, screenWords, false)
  has(documents, documentWords, true)
})

test('a rule confirmed by the person survives the update and is not shared', async (t) => {
  const { map, update } = await shop(t, [...sourceGroups], ({ areas, sources }) => ({
    ...noAnswer,
    cases: [
      {
        area: areas.find(({ name }) => name === 'Estoque')?.id,
        source: sources.find(({ kind }) => kind === 'document')?.id,
        ...{ title: 'Desconto de R$ 50,00', why: '', steps: ['Abra o pedido.'], risk: 'low' },
        quote: 'O desconto de um pedido pode ser de no máximo R$ 50,00.',
        expected: 'O desconto de um pedido pode ser de no máximo R$ 50,00.',
      },
    ],
    questions: [
      {
        area: areas.find(({ name }) => name === 'Estoque')?.id,
        ...{ title: 'Quem altera o saldo?', missing: 'O perfil.', source: '' },
      },
    ],
  }))
  const question = map.need().cases.find(({ title }) => title === 'Qual é a regra para Estoque?')
  assert.ok(question)
  const id = confirmRule(map, question.id, { expected: 'frase_confirmada', source: 'reunião_x' })
  const call = await update()
  assert.ok(call)
  has(call, ['frase_confirmada', 'reunião_x'], false)
  assert.equal(map.caseOf(id)?.expected, 'frase_confirmada')
  assert.equal(map.caseOf(id)?.origin, 'person')
  assert.ok(
    map.need().cases.some(({ title }) => title === 'Quem altera o saldo?'),
    'the answer about the allowed sources is still used',
  )
})

const file = (path: string, kind: FileKind, content: string): SourceFile => ({
  ...{ key: `d:${path}`, path, kind, content, digest: `${path}\n${content}`, changed: 0 },
})
const mapWith = (picked: SourceGroup[], over: Partial<CoverageMap> = {}): CoverageMap => ({
  ...emptyMap('1', picked, 't0'),
  ...over,
})
const sentTo = (map: CoverageMap, files: SourceFile[]) =>
  questionFor(map, files).sent.map(({ path }) => path)

test('each kind of file needs its own source, even when it is given directly', () => {
  const files = [
    file('a.md', 'document', 'Regra.'),
    file('a.vue', 'frontend', '<template/>'),
    file('routes.ts', 'script', "[{ path: '/a', component: A }]"),
    file('openapi.json', 'contract', '{}'),
    file('a.spec.ts', 'test', "[{ path: '/a', component: A }]"),
    file('junit.xml', 'junit', '<a/>'),
    file('package.json', 'package', '{}'),
  ]
  const expected: [SourceGroup[], string[]][] = [
    [[], []],
    [['contract', 'tickets'], []],
    [['documents'], ['a.md']],
    [['frontend'], ['a.vue', 'routes.ts']],
    [[...sourceGroups], ['a.md', 'a.vue', 'routes.ts']],
  ]
  for (const [picked, paths] of expected) {
    const map = mapWith(picked)
    assert.deepEqual(sentTo(map, files), paths, picked.join())
    assert.equal(questionFor(map, files).waiting, 0, 'a private file is not waiting')
    for (const { key, digest } of files) map.files[key] = { digest, group: 'code', title: key }
    assert.deepEqual(
      unanalysed(map, files).map(({ path }) => path),
      paths,
    )
  }
})

test('server scripts that look like a screen stay on this computer', () => {
  const map = mapWith([...sourceGroups])
  const servers = [
    file('middleware.ts', 'script', "res.cookie('s', id, { path: '/' })"),
    file('mixed.tsx', 'frontend', "app.get('/x', h)\nexport const App = () => <div/>"),
    file('mixed.jsx', 'frontend', "app.post('/save', h)\nexport const App = () => <div/>"),
    file('cookie.ts', 'script', "app.get('/x', h); res.cookie('s', v, { path: '/' })"),
    file('options.ts', 'script', "const c = { path: '/', httpOnly: true }"),
    file('hapi.ts', 'script', "server.route({ path: '/x', method: 'GET', handler: h })"),
    file('mixed.ts', 'script', "app.get('/x', h)\nconst r = [{ path: '/a', component: A }]"),
    file('urls.py', 'script', "routes = [{'path': '/a', 'component': 'A'}]"),
    file('sum.ts', 'script', 'export const sum = 1'),
  ]
  assert.deepEqual(sentTo(map, servers), [])
  const screen = file('src/router.ts', 'script', "[{ path: '/a', component: A }]")
  assert.deepEqual(sentTo(map, [...servers, screen]), ['src/router.ts'])
})

const area = (id: string, layer: Area['layer'], path = `/${id}`): Area => ({
  ...{ id, layer, module: id, name: id, detail: path, path, file: 'd:a' },
})
const screen = area('tela', 'frontend')
const operation = area('operacao', 'backend')
const ruled = (origin: RuleOrigin, place = screen) => {
  const text = `Frase de ${origin} em ${place.id}.`
  const statement = { text, file: 'd:a', title: 'a', line: 1, section: '', origin }
  const rule = ruleOf(statement)
  return { rule, item: definedCase(place, rule, statement) }
}

test('a known case is shared only with the origin of its rule and its sources', () => {
  const origins: RuleOrigin[] = ['document', 'contract', 'knowledge', 'ticket', 'code', 'person']
  const entries = [...origins.map((origin) => ruled(origin)), ruled('document', operation)]
  const doubt = (place: Area, kind: string, origin: Case['origin'] = 'derived'): Case => ({
    ...doubtCase(place, undefined, { kind, title: `${kind} ${place.id}`, missing: '', next: '' }),
    origin,
  })
  const orphan = { ...ruled('document').item, id: 'c-orphan', rule: 'r-lost', title: 'orphan' }
  const cases = [
    ...entries.map(({ item }) => item),
    ...[doubt(screen, 'no-rule'), doubt(operation, 'no-rule'), doubt(operation, 'no-refusal')],
    ...[doubt(screen, 'agent:q', 'agent'), doubt(operation, 'agent:q', 'agent')],
    ...[doubt(screen, 'other'), doubt(screen, 'mine', 'person'), orphan],
  ]
  const titles = (picked: SourceGroup[]) => {
    const rules = entries.map(({ rule }) => rule)
    const map = mapWith(picked, { areas: [screen, operation], rules, cases })
    const { known } = askedIn(questionFor(map, []).call)
    return known.map((item) => `${item.title} @${item.area}`)
  }
  const document = ['Frase de document em tela @tela', 'Frase de document em operacao @']
  assert.deepEqual(titles([...sourceGroups]), [
    ...document,
    'no-rule tela @tela',
    'agent:q tela @tela',
  ])
  assert.deepEqual(titles(['frontend', 'contract', 'tickets']), ['no-rule tela @tela'])
  assert.deepEqual(titles(['documents', 'contract']), [
    'Frase de document em tela @',
    'Frase de document em operacao @',
  ])
  assert.deepEqual(titles(['contract', 'tickets']), [])
})

test('credentials leave every text of the question and a test can still be linked', () => {
  const secret = 'ghp_abcdefghijklmnopqrstuvwx'
  const { rule, item } = ruled('document')
  const named = (title: string): KnownTest => ({
    ...{ file: 'qa:a.spec.ts', path: 'a.spec.ts', title, line: 1, digest: 'd' },
    ...{ skipped: false, compares: true },
  })
  const place = { ...screen, name: `A ${secret}`, module: secret, detail: `/${secret}` }
  const known = { ...item, title: `B ${secret}`, expected: `C ${secret}` }
  const build = (tests: KnownTest[]) =>
    mapWith([...sourceGroups], { areas: [place], rules: [rule], cases: [known], tests })
  const map = build([named(`D ${secret}`)])
  const { call } = questionFor(map, [file('a.md', 'document', `E ${secret}`)])
  assert.ok(!JSON.stringify(call).includes(secret))
  const [seen] = askedIn(call).tests
  assert.equal(seen?.title, 'D [REDACTED]')
  const answer = { ...noAnswer, links: [{ case: item.id, ...seen }] }
  assert.equal(applyAnswer(map, answer, [])?.links, 1)
  assert.equal(map.links[0]?.title, `D ${secret}`, 'the map keeps the real title')
  const twins = build([named(`D ${secret}`), named(`D ${secret}zz`)])
  assert.equal(applyAnswer(twins, answer, [])?.refused, 1, 'nobody knows which test it is')
})

test('the encoded context fits the agent even with escaped text and many long titles', () => {
  const tests = Array.from({ length: 400 }, (_, line) => ({
    file: 'qa:a.spec.ts',
    path: 'a.spec.ts',
    title: 'Pedido '.repeat(120),
    line,
    digest: 'd',
    skipped: false,
    compares: true,
  }))
  const map = mapWith([...sourceGroups], { tests })
  const files = ['a', 'b', 'c'].map((name) => file(name + '.md', 'document', '"'.repeat(39000)))
  const { sent, call, waiting } = questionFor(map, files)
  assert.ok(Buffer.byteLength(call.context) <= 200_000)
  assert.equal(waiting, 1)
  assert.deepEqual(
    askedIn(call).sources.map((source) => source.id),
    sent.map((entry) => entry.key),
  )
  assert.equal(sent.length, 2)
  assert.ok(askedIn(call).tests.length < tests.length)
})
