import assert from 'node:assert/strict'
import { test } from 'node:test'

import { firstCards } from '../../src/modules/axiom/views/qa-queue.js'
import { isNonconformity, isQuality, looksEnded } from '../../src/modules/axiom/zoho/board-model.js'
import { historyOf, isoDate } from '../../src/modules/axiom/zoho/sprints-activity.js'
import { itemNumber } from '../../src/modules/axiom/zoho/sprints-reader.js'
import { routeUrl } from '../../src/modules/axiom/zoho/sprints-routes.js'
import { itemOf, nextPage, rowsOf } from '../../src/modules/axiom/zoho/sprints-table.js'
import { plainLabel, plainText } from '../../src/modules/axiom/zoho/sprints-text.js'
import { activity, childEvent, comment, versionEvent } from '../support/zoho-sprints.js'

const place = { team: '1', project: '2', sprint: '3', item: '4' }

test('every route is a fixed address and a strange value never becomes one', () => {
  const base = 'https://sprintsapi.zoho.com/zsapi'
  assert.equal(routeUrl({ kind: 'teams' }), base + '/teams/')
  assert.equal(
    routeUrl({ kind: 'item', ...place }),
    base + '/team/1/projects/2/sprints/3/item/4/?action=details',
  )
  assert.equal(
    routeUrl({ kind: 'activity', ...place, index: 51 }),
    base + '/team/1/projects/2/sprints/3/item/4/activity/?index=51&range=50',
  )
  const numbers = new URL(routeUrl({ kind: 'numbers', team: '1', project: '2', numbers: [128] }))
  assert.equal(numbers.searchParams.get('itemnoarr'), '[128]')
  for (const item of ['', '0', '4/../5', '4?x=1', '-1', '%2e'])
    assert.throws(() => routeUrl({ kind: 'item', ...place, item }), /não reconhece/)
  assert.throws(() => routeUrl({ kind: 'activity', ...place, index: 0 }))
  assert.throws(() => routeUrl({ kind: 'numbers', team: '1', project: '2', numbers: [1.5] }))
})

test('rich text becomes plain text without scripts, addresses of images or credentials', () => {
  const { text, images } = plainText(
    '<p>A soma n&atilde;o fecha: 2 &lt; 3 &amp; 1 < 2</p><script>steal()</script><ul><li>Passo&nbsp;1</li><li>Passo 2</li></ul><!-- oculto --><img alt="tela.png" src="https://files.zoho.com/x?ticket=private"><style>p{}</style>',
  )
  assert.equal(text, 'A soma não fecha: 2 < 3 & 1 < 2\n\n• Passo 1\n• Passo 2\n[imagem: tela.png]')
  assert.deepEqual(images, ['tela.png'])
  assert.equal(plainText('<b>fim').text, 'fim')
  assert.equal(plainText('antes <img src="cortada').text, 'antes <img src="cortada')
  assert.equal(plainText('<!-- sem fim').text, '')
  assert.equal(plainText('A&Ccedil;&Atilde;O &#233; &#x1F600; &#55296;').text, 'AÇÃO é 😀')
  assert.equal(plainText('&lt;img src=x onerror=1&gt;').text, '<img src=x onerror=1>')
  assert.doesNotMatch(
    plainText('https://download.zoho.com/file?access=abc password=synthetic').text,
    /abc|synthetic/,
  )
  assert.equal(plainText('https://loja.test/pedido?id=7').text, 'https://loja.test/pedido?id=7')
  assert.equal(plainText(undefined).text, '')
  assert.equal(plainText('a'.repeat(200_001)).cut, true)
  assert.equal(plainLabel(' Título\n  em <b>duas</b> linhas '), 'Título em duas linhas')
})

test('a hostile text costs only its size', () => {
  const start = performance.now()
  plainText('<'.repeat(200_000))
  plainText('<a'.repeat(100_000))
  plainText('<!--'.repeat(50_000))
  assert.ok(performance.now() - start < 2000)
})

test('lists are read by the position of each name and refused when they do not match', () => {
  const answer = {
    statusIds: ['11', '12'],
    statusJObj: { 11: ['x', 'Aberto'], 12: ['y', 'Fechado'] },
    status_prop: { statusName: 1 },
  }
  const names = rowsOf(answer, 'statuses').map((row) => [row.id, row.get('statusName')])
  assert.deepEqual(names, [
    ['11', 'Aberto'],
    ['12', 'Fechado'],
  ])
  assert.deepEqual(rowsOf({ itemIds: [], itemJObj: {} }, 'items'), [])
  const bad = [
    {},
    { ...answer, statusIds: ['13'] },
    { ...answer, statusIds: 'x' },
    { statusIds: ['11'] },
    null,
  ]
  for (const value of bad) assert.throws(() => rowsOf(value, 'statuses'), /não reconhece/)
  const single = { items: [{ itemId: '4', itemName: 'Um' }] }
  assert.equal(itemOf(single, '4').get('itemName'), 'Um')
  assert.throws(() => itemOf(single, '5'))
})

test('the next page follows the source and is only deduced from a full page', () => {
  assert.equal(nextPage({ next: false }, 1, 50), undefined)
  assert.deepEqual(nextPage({ next: true }, 1, 50), { index: 51, sure: true })
  assert.deepEqual(nextPage({ next: true }, 1, 20), { index: 21, sure: true })
  assert.deepEqual(nextPage({ next: 51 }, 1, 50), { index: 51, sure: true })
  assert.equal(nextPage({ next: 1 }, 1, 50), undefined)
  assert.deepEqual(nextPage({}, 1, 50), { index: 51, sure: false })
  assert.equal(nextPage({}, 1, 49), undefined)
})

test('the history gives dated comments, subitems of the project and a past version', () => {
  const page = activity([
    comment('<p>Corrigido na origem</p>', '2026-01-05T09:00:00Z'),
    comment('Ainda ocorre', 1_767_690_000_000, 'unknown'),
    childEvent(130),
    childEvent(130),
    childEvent(131, 99),
    { kind: 8, time: '', values: { 2: { url: 'https://elsewhere.test/#itemdetails/P12/Ix' } } },
    versionEvent('4.2.0'),
  ])
  const { comments, children, pastVersion } = historyOf([page, page], 12)
  assert.deepEqual(
    comments.map(({ author, text }) => [author, text]),
    [
      ['Autor não informado', 'Ainda ocorre'],
      ['Bruno Dev', 'Corrigido na origem'],
    ],
  )
  assert.equal(comments[1]?.date, '2026-01-05T09:00:00.000Z')
  assert.deepEqual(children, [130])
  assert.deepEqual(pastVersion, { name: '4.2.0', date: '2026-01-03T10:00:00.000Z' })
  assert.deepEqual(historyOf([{ status: 'success' }], 12).comments, [])
  assert.throws(() => historyOf([{ auditJObj: {} }], 12))
  assert.equal(isoDate('ontem'), '')
})

test('marks and situations of an item are read from its own words', () => {
  assert.ok(isQuality({ title: '[QUALITY] Total errado' }))
  assert.ok(isNonconformity({ title: '[nc] Falta validação' }))
  assert.ok(!isNonconformity({ title: 'NC sem marca' }))
  const ended = (name: string) => looksEnded({ status: { id: '1', name } })
  for (const name of ['Concluído', 'Fechada', 'Aprovado', 'Done', 'Cancelado'])
    assert.ok(ended(name))
  for (const name of [
    'Em Homologação',
    'Reprovado',
    'Não concluído',
    'Backlog homologação',
    'Novo',
  ])
    assert.ok(!ended(name), name)
})

test('a ticket number is accepted as people write it', () => {
  for (const typed of ['128', '#128', 'I128', ' DEMO-I128 ', 'demo-128'])
    assert.equal(itemNumber(typed), 128)
  for (const typed of ['', '0', 'abc', '12 8', '1/2', '-5'])
    assert.throws(() => itemNumber(typed), /número de um chamado/)
})

test('the first four cards reserve two active ones and never leave a gap', () => {
  const cases: [number, number, number, number][] = [
    [12, 5, 2, 2],
    [12, 1, 3, 1],
    [12, 0, 4, 0],
    [1, 9, 1, 3],
    [0, 9, 0, 4],
    [1, 1, 1, 1],
    [0, 0, 0, 0],
  ]
  for (const [backlog, active, left, right] of cases)
    assert.deepEqual(firstCards(backlog, active), { backlog: left, active: right })
})
