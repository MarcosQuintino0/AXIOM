import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import { Center } from '../../src/modules/axiom/center.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { marketSpace } from '../../src/modules/axiom/market.js'
import { operate } from '../../src/modules/axiom/operations.js'
import { ReleaseNoteStore } from '../../src/modules/axiom/release-note-store.js'
import { findNoteTicket } from '../../src/modules/axiom/release-notes.js'
import { render } from '../../src/modules/axiom/view.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'
import { present } from '../support/fixtures.js'

const mainOf = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'))

const temporary = () => mkdtempSync(join(tmpdir(), 'axiom-release-notes-'))
const removeFolder = (folder: string) =>
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 })

async function demo(context: TestContext) {
  const folder = temporary()
  const lab = await laboratory()
  const options = { folder, allowAssistant: false, delay: 1 }
  const market = marketSpace(options)
  const root = new Workspace(lab.profile, { ...options, demo: true })
  const center = new Center(root, undefined, market)
  await Promise.all([root.sync(), market.sync()])
  context.after(async () => {
    await center.close()
    lab.close()
    removeFolder(folder)
  })
  const show = (space: Workspace, query: string) =>
    mainOf(render(space, new URLSearchParams(query), 'key', center))
  const send = (space: Workspace, fields: Record<string, string>) =>
    operate({ center, space, form: new URLSearchParams(fields), back: 'view=release-notes' })
  const ask = (space: Workspace, id: string, kind: string) =>
    send(space, { op: 'release-request', id, kind })
  const desk = present(market.options.desk)
  return { center, root, market, desk, show, send, ask }
}

test('every received ticket may have a note, and none is created alone', async (t) => {
  const { market, desk, show } = await demo(t)
  assert.match(show(market, 'view=release-notes'), /Nenhum chamado recebido/)
  desk.receive('batch')
  assert.equal(desk.attempts().length, 0)
  const list = show(market, 'view=release-notes')
  assert.equal(list.match(/>Criar Release Note</g)?.length, 10)
  assert.match(list, /href="\?view=mission-note&amp;id=4521"/)
  assert.match(list, /type="search"/)
  assert.doesNotMatch(list, /Solicitadas|<form/)
  assert.deepEqual(market.notes.list(), [])
})

test('the page asks for one of three types and says that the models do not exist yet', async (t) => {
  const { market, desk, show } = await demo(t)
  desk.receive('one')
  const page = show(market, 'view=mission-note&id=4521')
  const types = [...page.matchAll(/type="radio" name="kind" value="(\w+)"( checked)? required/g)]
  assert.deepEqual(
    types.map(([, value, checked]) => [value, checked]),
    [
      ['bug', undefined],
      ['improvement', undefined],
      ['legal', undefined],
    ],
  )
  assert.match(page, /BUG[\s\S]*Melhoria[\s\S]*Atendimento legal/)
  assert.equal(page.match(/Modelo em breve/g)?.length, 3)
  assert.doesNotMatch(page, /<textarea|Desfazer|Solicitação guardada/)
})

test('a request is kept once, changes its type and can be undone', async (t) => {
  const { market, desk, show, send, ask } = await demo(t)
  desk.receive('one')
  assert.equal(await ask(market, '4521', 'bug'), '?view=mission-note&id=4521#request')
  const [first] = market.notes.list()
  await ask(market, '4521', 'bug')
  assert.deepEqual(market.notes.list(), [first], 'a second click changes nothing')

  const saved = show(market, 'view=mission-note&id=4521')
  assert.match(saved, /value="bug" checked/)
  assert.match(saved, /Solicitação guardada[\s\S]*texto ainda não foi gerado e nada foi enviado/)
  assert.match(show(market, 'view=release-notes'), /Solicitadas[\s\S]*Solicitada · BUG/)

  await ask(market, '4521', 'legal')
  const [changed, ...others] = market.notes.list()
  assert.equal(changed?.kind, 'legal')
  assert.equal(changed.created, first?.created)
  assert.deepEqual(others, [])

  const undo = { op: 'release-undo', id: '4521' }
  assert.equal(await send(market, undo), '?view=mission-note&id=4521#request')
  assert.equal(await send(market, undo), '?view=mission-note&id=4521#request')
  assert.deepEqual(market.notes.list(), [])
})

test('an unknown ticket or type is refused with a sentence and keeps nothing', async (t) => {
  const { market, desk, ask, show } = await demo(t)
  desk.receive('one')
  const refused = [
    ['4521', ''],
    ['4521', 'BUG'],
    ['4521', '__proto__'],
    ['4522', 'bug'],
    ['', 'bug'],
  ] as const
  for (const [id, kind] of refused)
    assert.match((await ask(market, id, kind)) ?? '', /notice=/, `${id} ${kind}`)
  assert.deepEqual(market.notes.list(), [])
  assert.match(show(market, 'view=mission-note&id=%3Cimg%3E'), /Release Note indisponível<\/h1>/)
})

test('one product never sees or changes the requests of another', async (t) => {
  const { center, root, market, desk, ask, send, show } = await demo(t)
  desk.receive('one')
  center.add({ name: 'Loja', base: '' })
  const shop = present(center.space('loja'))
  const mine = shop.arrive({ title: 'Novo', description: '', criteria: [], version: '', tests: [] })
  const [clinic] = root.snapshot.tickets
  assert.ok(clinic)
  await ask(root, clinic.id, 'improvement')
  await ask(shop, mine, 'legal')
  await ask(market, '4521', 'bug')
  assert.match((await ask(shop, clinic.id, 'bug')) ?? '', /notice=/)
  assert.match((await ask(root, '4521', 'bug')) ?? '', /notice=/)
  await send(shop, { op: 'release-undo', id: clinic.id })
  const kept = [root, shop, market].map((space) =>
    space.notes.list().map(({ ticket, kind }) => [ticket, kind]),
  )
  assert.deepEqual(kept, [[[clinic.id, 'improvement']], [[mine, 'legal']], [['4521', 'bug']]])
  assert.doesNotMatch(show(shop, 'view=release-notes'), /4521/)
})

test('the ticket is the only content, before and after an investigation', async (t) => {
  const { market, desk, show, send, ask } = await demo(t)
  const [arrival] = desk.receive('one')
  const ticket = present(arrival)
  const before = show(market, 'view=mission-note&id=4521')
  const start = { op: 'mission-start', id: ticket.id, expected: '1', effort: 'light' }
  assert.match((await send(market, start)) ?? '', /view=mission&id=/)
  await desk.idle()
  const [attempt] = desk.attempts()
  assert.equal(attempt?.outcome, 'failed')
  assert.equal(show(market, 'view=mission-note&id=4521'), before)
  // An older address had the ID of the attempt. It opens the same page of the ticket.
  assert.equal(show(market, 'view=mission-note&id=' + attempt.id), before)
  assert.equal(show(market, 'view=mission-note&id=' + ticket.id), before)
  assert.doesNotMatch(before, /4\.18\.|Laboratório|CT-0|Defeito do produto|Executor/)
  assert.deepEqual(Object.keys(present(findNoteTicket(market, attempt.id))).toSorted(), [
    'code',
    'criteria',
    'description',
    'href',
    'id',
    'source',
    'suggestion',
    'summary',
    'title',
    'type',
    'unread',
  ])
  await ask(market, attempt.id, 'bug')
  assert.deepEqual(
    market.notes.list().map((request) => request.ticket),
    ['4521'],
    'the request belongs to the ticket, not to the attempt',
  )
  assert.equal(desk.publication(attempt.id, 'note'), undefined)
})

test('a Sprints item keeps its request across sprints while local inbox identifiers stay local', async (t) => {
  const folder = temporary()
  const spaces: Workspace[] = []
  t.after(async () => {
    for (const space of spaces) await space.close()
    removeFolder(folder)
  })
  const open = (sprintId: string, projectId = '20', teamId = '10') => {
    const zoho = { teamId, projectId, sprintId }
    const sources = { zoho, ids: ['128'], projects: [] }
    const profile = { product: 'Shop', base: '', sources, scopes: [] }
    const space = new Workspace(profile, { folder, allowAssistant: false, delay: 1, demo: false })
    spaces.push(space)
    return space.notes
  }
  const old = open('1')
  old.save('128', 'bug')
  old.save('SIM-1', 'legal')
  const current = open('2')
  assert.equal(current.find('128')?.kind, 'bug')
  assert.equal(current.find('SIM-1'), undefined)
  current.save('128', 'improvement')
  current.remove('SIM-1')
  assert.equal(old.find('SIM-1')?.kind, 'legal')
  assert.equal(old.find('128')?.kind, 'improvement')
  assert.equal(current.list().length, 1)
  assert.deepEqual(open('1', '21').list(), [])
  assert.deepEqual(open('1', '20', '11').list(), [])
})

test('the demo labels its original tickets and never loads an investigation to read a note', async (t) => {
  const { root, market, desk, show } = await demo(t)
  for (const query of ['view=release-notes', 'view=mission-note&id=1842']) {
    assert.match(show(root, query), /Chamado simulado/)
    assert.doesNotMatch(show(root, query), /Zoho Sprints/)
  }
  desk.receive('one')
  const unexpected = () => assert.fail('no investigation needed')
  t.mock.method(desk, 'attempt', unexpected)
  t.mock.method(desk, 'ticket', unexpected)
  t.mock.method(desk, 'tickets', unexpected)
  assert.equal(findNoteTicket(market, '4521-1')?.id, '4521')
  assert.equal(findNoteTicket(market, 'missing'), undefined)
})

test('a request whose ticket left the source is still shown and can be undone', async (t) => {
  const { root, show, send, ask } = await demo(t)
  const [ticket] = root.snapshot.tickets
  assert.ok(ticket)
  await ask(root, ticket.id, 'bug')
  root.snapshot = { ...root.snapshot, tickets: [], gaps: ['Zoho sem resposta'] }
  assert.match(show(root, 'view=release-notes'), /Chamado fora da leitura atual/)
  const page = show(root, 'view=mission-note&id=' + ticket.id)
  assert.match(page, /A solicitação continua guardada/)
  assert.doesNotMatch(page, /release-request/)
  assert.equal(await send(root, { op: 'release-undo', id: ticket.id }), '?view=release-notes')
  assert.match(show(root, 'view=release-notes'), /O Zoho não respondeu/)
})

test('text of a ticket never becomes markup', async (t) => {
  const { center, show, ask } = await demo(t)
  const hostile = '"><img src=x onerror=alert(1)>'
  center.add({ name: 'Loja', base: '' })
  const shop = present(center.space('loja'))
  const draft = { title: hostile, description: hostile, criteria: [hostile] }
  const id = shop.arrive({ ...draft, version: '', tests: [] })
  await ask(shop, id, 'bug')
  for (const query of ['view=release-notes', 'view=mission-note&id=' + id])
    assert.doesNotMatch(show(shop, query), /<img/, query)
})

test('requests survive a restart, and a damaged type is never shown as another one', (t) => {
  const folder = temporary()
  t.after(() => removeFolder(folder))
  const first = new ReleaseNoteStore(folder, 'a')
  first.save('1', 'legal')
  first.save('2', 'bug')
  first.dispose()
  const db = new DatabaseSync(join(folder, 'axiom.db'))
  db.exec("UPDATE release_requests SET kind='outro' WHERE ticket='2'")
  db.close()
  const again = new ReleaseNoteStore(folder, 'a')
  const other = new ReleaseNoteStore(folder, 'b')
  try {
    assert.equal(again.find('1')?.kind, 'legal')
    assert.equal(again.find('2'), undefined)
    assert.deepEqual(other.list(), [])
    other.remove('1')
    assert.equal(again.list().length, 1)
  } finally {
    again.dispose()
    other.dispose()
  }
})
