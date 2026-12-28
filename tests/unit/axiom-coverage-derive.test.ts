import assert from 'node:assert/strict'
import { test } from 'node:test'

import { findAreas, screenPath } from '../../src/modules/axiom/coverage/areas.js'
import { answersOf, attemptsOf } from '../../src/modules/axiom/coverage/contract-cases.js'
import {
  deriveDraft,
  type Material,
  unplacedArea,
} from '../../src/modules/axiom/coverage/derive.js'
import { sourceGroups } from '../../src/modules/axiom/coverage/model.js'
import { fitsScreen, isOpenPath } from '../../src/modules/axiom/coverage/photo.js'
import { type FileKind, kindOf, type SourceFile } from '../../src/modules/axiom/coverage/sources.js'
import type { Rule } from '../../src/modules/axiom/knowledge-rules.js'
import { contract, manual, nav } from '../support/coverage-product.js'

const file = (path: string, kind: FileKind, content: string): SourceFile => ({
  ...{ key: `loja:${path}`, path, kind, content, digest: content, changed: 0 },
})
const sources = [
  file('index.html', 'frontend', nav),
  file('docs/manual.md', 'document', manual),
  file('docs/openapi.json', 'contract', JSON.stringify(contract)),
]
const material = (over: Partial<Material> = {}): Material => ({
  ...{ files: sources, gaps: [], unread: [], knowledge: [], tickets: [] },
  ...over,
})
const draft = deriveDraft(material(), sourceGroups)
const inArea = (name: string) => {
  const area = draft.areas.find((item) => item.name === name)
  assert.ok(area, name)
  return draft.cases.filter((item) => item.area === area.id)
}

test('only known kinds of files are read and private names never are', () => {
  assert.equal(kindOf('src/App.tsx', 'product'), 'frontend')
  assert.equal(kindOf('docs/regras.md', 'product'), 'document')
  assert.equal(kindOf('README.md', 'product'), undefined)
  assert.equal(kindOf('src/a.test.ts', 'product'), 'test')
  assert.equal(kindOf('specs/login.ts', 'tests'), 'test')
  assert.equal(kindOf('out/junit.xml', 'tests'), 'junit')
  assert.equal(kindOf('docs/regras.md', 'tests'), undefined)
  assert.equal(kindOf('data.sqlite', 'product'), undefined)
})

test('screens come from the navigation with the names that people see', () => {
  const screens = draft.areas.filter((area) => area.layer === 'frontend' && area.path)
  assert.deepEqual(screens.map(({ name, path }) => [name, path]).toSorted(), [
    ['Estoque', '/estoque'],
    ['Pedidos', '/pedidos'],
    ['Visão geral', '/'],
  ])
  assert.equal(screenPath('/api/pedidos'), undefined)
  assert.equal(screenPath('/ajuda.md'), undefined)
  assert.equal(screenPath('/pedidos/'), '/pedidos')
})

test('a link that a script builds never names a screen', () => {
  const script = `const link = (label) => '<a class="b" href="/estoque">' + label + ' ↗</a>'`
  const { areas } = findAreas([...sources, file('app.js', 'script', script)], sourceGroups)
  assert.equal(areas.find((area) => area.path === '/estoque')?.name, 'Estoque')
})

test('the same operation in the contract and in the code is one area', () => {
  const code = file(
    'server.js',
    'script',
    "app.patch('/api/pedidos/:id', change)\napp.post('/api/fretes', create)",
  )
  const { areas, documented } = findAreas([...sources, code], sourceGroups)
  const operations = areas.filter((area) => area.layer === 'backend')
  assert.deepEqual(operations.map((area) => area.detail).toSorted(), [
    'GET /api/clientes',
    'PATCH /api/pedidos/{id}',
    'POST /api/fretes',
  ])
  assert.equal(documented.size, 2)
  // The operation joins the module that the screens already have for the same subject.
  assert.equal(operations.find((area) => area.method === 'PATCH')?.module, 'Pedidos')
  const shop = deriveDraft(material({ files: [...sources, code] }), sourceGroups)
  const freight = shop.areas.find((area) => area.detail === 'POST /api/fretes')
  const [question, ...others] = shop.cases.filter((item) => item.area === freight?.id)
  assert.equal(others.length, 0)
  assert.equal(question?.state, 'question')
})

test('limits of the contract give the exact values on each side', () => {
  const field = { field: 'x', required: true, review: false, type: 'integer' }
  const values = (limits: Record<string, number>, over = {}) =>
    Object.fromEntries(
      attemptsOf({ ...field, limits, ...over }).map(({ kind, input, accepted }) => [
        kind,
        `${input} ${accepted ? 'ok' : 'no'}`,
      ]),
    )
  assert.deepEqual(values({ minimum: 0, maximum: 5000 }), {
    ...{ absent: 'Campo ausente no', type: '"texto" no', fraction: '1.5 no', null: 'null no' },
    ...{ min: '0 ok', 'below-min': '-1 no', max: '5000 ok', 'above-max': '5001 no' },
  })
  const open = values({ exclusiveMinimum: 0, exclusiveMaximum: 1 }, { type: 'number' })
  assert.equal(open.min, '0.01 ok')
  assert.equal(open['below-min'], '0 no')
  assert.equal(open['above-max'], '1 no')
  const optional = values({}, { required: false, nullable: true })
  assert.equal(optional.absent, 'Campo ausente ok')
  assert.equal(optional.null, undefined)
  assert.equal(optional.min, undefined)
  const text = values({ minLength: 5, maxLength: 200 }, { type: 'string' })
  assert.equal(text['above-length'], 'Texto com 201 caracteres no')
  assert.equal(text['below-length'], 'Texto com 4 caracteres no')
  assert.equal(values({}, { enum: ['a'], enumSize: 2 })['outside-list'], undefined)
  assert.ok(values({}, { enum: ['a'], enumSize: 1 })['outside-list'])
})

test('two answers of the same kind are not a rule', () => {
  assert.deepEqual(answersOf(['200', '422']), { accept: '200', refuse: '422' })
  assert.deepEqual(answersOf(['200', '201', '400', '422']), { accept: '', refuse: '' })
  assert.deepEqual(answersOf(['default', '404']), { accept: '', refuse: '' })
  const clients = inArea('Listar clientes')
  assert.deepEqual(
    clients.map((item) => [item.kind, item.state, item.expected]),
    [['no-success', 'question', '']],
  )
})

test('a compound field is a question and every other case has code and steps', () => {
  const cases = inArea('Alterar pedido')
  const above = cases.find((item) => item.title === 'desconto · Acima do máximo')
  assert.equal(above?.expected, 'Recusar · 422')
  assert.match(above.steps.join(' '), /5001/)
  const items = cases.filter((item) => item.title.includes('itens'))
  assert.deepEqual(
    items.map((item) => item.state),
    ['question'],
  )
  for (const item of cases.filter(({ state }) => state === 'defined')) {
    assert.match(item.expected, /^(?:Aceitar · 200|Recusar · 422)$/)
    assert.ok(item.steps.length >= 3)
  }
})

test('documents give rules with their exact text, and the rest is a question', () => {
  const orders = inArea('Pedidos')
  assert.deepEqual(
    orders.map((item) => item.expected),
    [
      'O desconto de um pedido pode ser de no máximo R$ 50,00.',
      'Reabrir o pedido mantém o desconto gravado.',
    ],
  )
  const rule = draft.rules.find((item) => item.id === orders[0]?.rule)
  assert.deepEqual([rule?.line, rule?.title], [5, 'manual.md'])
  assert.equal(inArea('Estoque')[0]?.state, 'defined')
  // No screen has this name, so nobody may expect a result yet.
  const lost = draft.cases.filter((item) => item.area === unplacedArea.id)
  assert.deepEqual(
    lost.map((item) => [item.state, item.expected]),
    [['question', '']],
  )
  const [silent] = inArea('Visão geral')
  assert.deepEqual([silent?.state, silent?.kind], ['question', 'no-rule'])
})

test('scenarios keep their steps and their result', () => {
  const feature = `# language: pt
Funcionalidade: Pedidos
  Cenário: Salvar pedido com desconto
    Dado um pedido de R$ 100,00
    Quando aplico R$ 10,00 de desconto
    Então o total fica em R$ 90,00
    E o desconto aparece na lista`
  const found = deriveDraft(
    material({ files: [...sources, file('docs/pedidos.feature', 'document', feature)] }),
    sourceGroups,
  )
  const item = found.cases.find((entry) => entry.title.startsWith('Salvar pedido'))
  assert.equal(item?.expected, 'o total fica em R$ 90,00 o desconto aparece na lista')
  assert.match(item.steps.join('|'), /Dado um pedido.*Quando aplico/)
})

const known = (over: Partial<Rule>): Rule => ({
  ...{ id: 'r1', title: 'Total do pedido', state: 'approved', stale: false, blocked: false },
  ...{ observed: [], contests: [], version: '1', sources: [], area: 'Pedidos' },
  ...over,
})

test('what was observed never becomes the expected result', () => {
  const knowledge = [
    known({ approved: { text: 'O total soma o frete.', origin: 'manual.md · linha 3' } }),
    known({
      ...{ id: 'r2', state: 'divergence', title: 'Arredondamento' },
      observed: [{ text: 'A tela mostra 10,01.', origin: 'nota.md', stale: false }],
    }),
    known({ id: 'r3', state: 'hypothesis', hypothesis: { text: 'Talvez some.', origin: 'x' } }),
  ]
  const { cases } = deriveDraft(
    material({ files: [sources[0] ?? file('', 'frontend', '')], knowledge }),
    sourceGroups,
  )
  const approved = cases.find((item) => item.expected === 'O total soma o frete.')
  assert.equal(approved?.state, 'defined')
  const divergence = cases.find((item) => item.title === 'Arredondamento')
  assert.deepEqual(
    [divergence?.state, divergence?.expected, divergence?.observed],
    ['question', '', 'A tela mostra 10,01.'],
  )
  assert.equal(cases.filter((item) => item.state === 'defined').length, 1)
})

test('a criterion of a ticket is a question until someone confirms it', () => {
  const tickets = [
    { id: 'SIM-1', title: 'Pedidos', description: '', acceptanceCriteria: ['Avisar o limite.'] },
  ]
  const { cases } = deriveDraft(material({ tickets }), sourceGroups)
  const asked = cases.find((item) => item.kind === 'asked')
  assert.deepEqual([asked?.state, asked?.expected], ['question', ''])
  assert.ok(
    !deriveDraft(material({ tickets }), ['frontend']).cases.some((item) => item.kind === 'asked'),
  )
})

test('a contract that cannot be read is a gap, never an empty API', () => {
  const broken = [...sources.slice(0, 2), file('docs/openapi.json', 'contract', '{"paths":')]
  const found = deriveDraft(material({ files: broken }), sourceGroups)
  assert.deepEqual(found.unread, ['loja:docs/openapi.json'])
  assert.match(found.gaps.join(' '), /não é um JSON válido/)
})

test('a picture only opens the address of its own screen', () => {
  assert.equal(isOpenPath('/pedidos/:id'), true)
  assert.equal(fitsScreen('/pedidos/:id', '/pedidos/P-10'), true)
  for (const path of [
    '/pedidos',
    '//evil.test/x',
    '/pedidos/../x',
    '/estoque/1',
    'http://x',
    '/pedidos/1?a=b',
  ])
    assert.equal(fitsScreen('/pedidos/:id', path), false, path)
})
