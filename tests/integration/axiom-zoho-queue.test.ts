import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { Center, productSpace } from '../../src/modules/axiom/center.js'
import { Registry } from '../../src/modules/axiom/products.js'
import { serve } from '../../src/modules/axiom/server.js'
import type { Options, Workspace } from '../../src/modules/axiom/workspace.js'
import { boardStore } from '../../src/modules/axiom/zoho/board-store.js'
import { type Secrets, zohoLink } from '../../src/modules/axiom/zoho/link.js'
import { QaQueue } from '../../src/modules/axiom/zoho/qa-queue.js'
import {
  deliver,
  type Investigate,
  sampleReport,
  writeRecipe,
} from '../support/investigate-desk.js'
import {
  childEvent,
  comment,
  type FakeItem,
  fakeSprints,
  ids,
  versionEvent,
} from '../support/zoho-sprints.js'

const secrets: Secrets = {
  clientId: 'synthetic-client',
  clientSecret: 'synthetic-secret',
  refreshToken: 'synthetic-refresh',
}
const hidden = /synthetic-(?:client|secret|refresh|access)|resource-private/

const tickets = (): FakeItem[] => [
  ...[201, 202, 203, 204, 205].map((number) => ({
    id: String(number * 10),
    number,
    title: `Espera ${number}`,
    status: ids.backlog,
  })),
  {
    id: '3010',
    number: 301,
    title: '[QUALITY] Total <b>errado</b> no carrinho',
    status: ids.active,
    owners: [ids.ana],
    docs: true,
    description: `<p>Some dois itens.</p><img alt="soma.png" src="https://files.zoho.com/a?t=private"><p>${'Detalhe longo. '.repeat(90)}FIM-DO-TEXTO</p>`,
  },
  { id: '3110', number: 311, title: 'Outro subitem', status: ids.done, parent: '3010' },
  {
    id: '3120',
    number: 312,
    title: '[NC] Arredonda para baixo',
    status: '104',
    parent: '3010',
    description: 'Falta um centavo',
  },
  { id: '3130', number: 313, title: '[NC] Já resolvida', status: ids.done, parent: '3010' },
  { id: '3140', number: 314, title: 'Foi para outro chamado', status: ids.done, parent: '99' },
]

function sprints() {
  const service = fakeSprints(tickets())
  service.events.set('3010', [
    comment('Corrigido, favor <i>validar</i>', '2026-01-05T09:00:00Z'),
    ...[311, 312, 313, 314].map((number) => childEvent(number)),
    versionEvent('4.2.0'),
  ])
  service.events.set('3120', [comment('Reproduzi com três itens', '2026-01-06T09:00:00Z', ids.ana)])
  service.files.set('3010', [
    { FILENAME: 'evidencia.png', RESOURCE_ID: 'resource-private', SIZE: 2048, EXTENSION: 'png' },
  ])
  return service
}

async function panel(t: TestContext, more: Partial<Options> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-queue-'))
  const service = sprints()
  const vault = new Map([['alpha', secrets]])
  const registry = new Registry(folder)
  const product = registry.add({ name: 'Alpha', base: '' })
  registry.add({ name: 'Beta', base: '' })
  let server: Awaited<ReturnType<typeof serve>> | undefined
  t.after(async () => {
    await server?.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  const linkFor = (id: string) =>
    zohoLink(
      {
        read: async () => vault.get(id),
        save: async (data) => void vault.set(id, data),
        clear: async () => void vault.delete(id),
      },
      { fetch: service.fetch },
    )
  const open = async () => {
    await server?.close()
    const space: Workspace = productSpace(product, {
      folder,
      allowAssistant: false,
      delay: 0,
      linkFor,
      ...more,
    })
    server = await serve(new Center(space), 0, 'root')
    const { url } = server
    const get = async (path: string) => {
      const response = await fetch(url + path)
      const text = await response.text()
      assert.doesNotMatch(text, hidden)
      return text
    }
    const page = async (query: string) => {
      const html = await get('p/alpha/' + query)
      return html.slice(html.indexOf('<main'), html.indexOf('</main>'))
    }
    const csrf = /name="csrf" value="([^"]+)"/.exec(await get('p/alpha/?view=connections'))?.[1]
    assert.ok(csrf)
    const send = (op: string, more: Record<string, string> = {}, path = 'p/alpha/') =>
      fetch(url + path, {
        method: 'POST',
        headers: { origin: new URL(url).origin },
        body: new URLSearchParams({ csrf, op, id: 'alpha', ...more }),
        redirect: 'manual',
      })
    const submit = async (op: string, more: Record<string, string> = {}) => {
      const reply = await send(op, more)
      assert.equal(reply.status, 303, op)
      const target = new URL(reply.headers.get('location') ?? '', url)
      return page(target.search)
    }
    const configure = async () => {
      await submit('zoho-board-start')
      await submit('zoho-board-project', { project: ids.project, item: 'DEMO-I201' })
      const chosen = { backlog: ids.backlog, active: ids.active, workspace: 'equipedemo' }
      const preview = await submit('zoho-board-columns', chosen)
      await submit('zoho-board-save', confirmed(preview))
      return preview
    }
    return { space, get, page, send, submit, configure }
  }
  return { ...(await open()), open, service, folder, vault }
}

function confirmed(html: string) {
  const confirmation = /name="confirmation" value="([^"]+)"/.exec(html)?.[1]
  assert.ok(confirmation)
  return { confirmation }
}

const cards = (html: string) =>
  [...html.matchAll(/class="v2-ticket v2-qa-card"[\s\S]*?<h3>.*?>([^<]+)<\/a>/g)].map(
    ([, title]) => title,
  )

test('a person chooses the board, sees a preview and only then has a queue', async (t) => {
  const { page, submit, send, service, folder } = await panel(t)
  assert.match(await page('?view=home'), /Falta escolher o quadro/)
  assert.equal((await send('zoho-board-save')).status, 409)
  assert.equal((await send('zoho-board-start', { csrf: 'wrong' })).status, 403)
  assert.equal((await send('zoho-board-start', {}, 'p/beta/')).status, 409)

  const project = await submit('zoho-board-start')
  assert.match(project, /Equipe Demo[\s\S]*Loja Demo[\s\S]*Número de um chamado/)
  assert.equal((await send('zoho-board-project', { project: '666', item: '201' })).status, 409)
  assert.match(
    await submit('zoho-board-project', { project: ids.project, item: 'abc' }),
    /Escreva o número de um chamado/,
  )
  assert.match(
    await submit('zoho-board-project', { project: ids.project, item: '999' }),
    /Não encontrei esse chamado/,
  )
  const columns = await submit('zoho-board-project', { project: ids.project, item: 'I201' })
  assert.match(columns, /value="101" selected>Backlog homologação/)
  assert.match(columns, /value="102" selected>Em Homologação/)
  assert.match(
    columns,
    /name="workspace"[^>]*value="equipedemo"|value="equipedemo"[^>]*name="workspace"/,
  )
  const same = { backlog: ids.active, active: ids.active, workspace: '' }
  assert.match(await submit('zoho-board-columns', same), /duas colunas diferentes/)
  const chosen = { backlog: ids.backlog, active: ids.active, workspace: 'equipedemo' }
  const preview = await submit('zoho-board-columns', chosen)
  assert.match(
    preview,
    /Nada foi salvo ainda[\s\S]*5 chamados, 5 sem responsável[\s\S]*1 chamado, 0/,
  )
  const file = join(folder, 'zoho-board-alpha.json')
  assert.equal(existsSync(file), false)

  const before = service.calls.length
  assert.match(await submit('zoho-board-save', confirmed(preview)), /Fila de QA configurada/)
  assert.equal(service.calls.length, before, 'saving reuses the preview')
  assert.doesNotMatch(readFileSync(file, 'utf8'), /Espera|carrinho|synthetic/)
})

test('the main page starts with four cards, expands and never repeats the reading', async (t) => {
  const { page, configure, service, open } = await panel(t)
  await configure()
  const before = service.calls.length
  const home = await page('?view=home')
  assert.deepEqual(cards(home), [
    'Espera 201',
    'Espera 202',
    'Espera 203',
    '[QUALITY] Total errado no carrinho',
  ])
  assert.match(home, /v2-lane v2-n3[\s\S]*tone-warn[\s\S]*v2-lane v2-n1[\s\S]*tone-run/)
  assert.match(home, /href="\?view=home&amp;fila=todos#fila-qa"[^>]*>.*Mostrar mais 2 chamados/)
  assert.match(
    home,
    /href="https:\/\/sprints\.zoho\.com\/workspace\/equipedemo#P12\/itemdetails\/I301\/details"[^>]*rel="noopener noreferrer"/,
  )
  assert.match(home, /DEMO-I301[\s\S]*Bug[\s\S]*Descoberta do QA[\s\S]*>AE<[\s\S]*Ana Exemplo/)
  assert.match(home, /Sem responsável/)
  assert.doesNotMatch(home, /Arredonda|Outro subitem|Nenhum chamado aberto/)
  assert.ok(home.indexOf('id="fila-qa"') < home.indexOf('Automações'))
  const all = await page('?view=home&fila=todos')
  assert.equal(cards(all).length, 6)
  assert.match(all, /Mostrar menos/)
  assert.match(await page('?view=activities'), /6 chamados do Zoho na Fila de QA/)
  assert.equal(service.calls.length, before)
  assert.equal(cards(await (await open()).page('?view=home')).length, 4, 'the choice survives')
})

test('the ticket page brings its texts, subitems and gaps without private addresses', async (t) => {
  const { page, get, configure, service } = await panel(t)
  await configure()
  const html = await page('?view=ticket&id=3010')
  assert.match(html, /Descrição completa[\s\S]*FIM-DO-TEXTO/)
  assert.match(html, /\[imagem: soma\.png\]/)
  assert.match(html, /Bruno Dev[\s\S]*Corrigido, favor validar/)
  assert.match(html, /evidencia\.png[\s\S]*2 KB/)
  assert.match(html, /No histórico: 4\.2\.0[\s\S]*pode não ser a atual/)
  assert.match(html, /NC abertas: 1 de 2/)
  assert.match(html, /Reproduzi com três itens/)
  assert.ok(html.indexOf('Arredonda para baixo') < html.indexOf('Já resolvida'))
  assert.ok(html.indexOf('Já resolvida') < html.indexOf('Outro subitem'))
  assert.doesNotMatch(html, /Foi para outro chamado|files\.zoho|<b>errado/)
  assert.match(html, /O que falta para investigar[\s\S]*Falta a receita/)
  assert.match(html, /<fieldset class="v2-guarded" disabled[\s\S]*value="investigate-ticket"/)

  const before = service.calls.length
  assert.match(await page('?view=home'), /3 subitens/)
  const file = JSON.parse(await get('p/alpha/?view=ticket-context&id=3010'))
  assert.equal(service.calls.length, before)
  assert.equal(file.trust, 'untrusted-external-content')
  assert.match(file.ticket.description, /FIM-DO-TEXTO$/)
  assert.deepEqual(file.counts.ticket, { comments: 1, attachments: 1, images: 2 })
  assert.equal(file.counts.children.comments, 1)
  assert.equal(file.target.laboratory, null)
  assert.equal(file.children.find((it: FakeItem) => it.number === 312).nonconformity, true)
})

/** The product gets its code and its recipe, as a person would have left them. */
function prepared(space: Workspace, folder: string) {
  writeRecipe(folder, 'alpha')
  const code = join(folder, 'codigo')
  mkdirSync(code)
  const repository = { name: 'loja/product', host: 'github', role: 'product', folder: code }
  space.product = new Registry(folder).connect('alpha', repository)
}

test('one click sends the whole ticket to the investigation and keeps it beside the ticket', async (t) => {
  const received: Parameters<Investigate>[0][] = []
  let finish = () => {}
  const investigate: Investigate = async (request, settings) => {
    received.push(request)
    await new Promise<void>((resolve) => {
      finish = resolve
      settings?.signal?.addEventListener('abort', () => resolve(), { once: true })
    })
    return deliver(request, sampleReport())
  }
  const { page, submit, send, configure, folder, space, service } = await panel(t, {
    allowAssistant: true,
    investigate: { investigate },
  })
  prepared(space, folder)
  await configure()
  await page('?view=ticket&id=2010')
  assert.doesNotMatch(await page('?view=ticket&id=3010'), /O que falta| disabled/)
  const running = await submit('investigate-ticket', { id: '3010' })
  assert.match(running, /DEMO-I301 · \[QUALITY\] Total errado no carrinho/)
  const [request] = received
  assert.ok(request)
  const wanted = [
    'Total errado no carrinho',
    'FIM-DO-TEXTO',
    'favor validar',
    'Falta um centavo',
    'três',
  ]
  for (const text of [...wanted, 'evidencia.png', 'DEMO-I312'])
    assert.ok(request.request.includes(text), text)
  assert.doesNotMatch(request.request, hidden)
  assert.deepEqual(
    request.tickets.map((ticket) => ticket.code),
    ['DEMO-I201'],
    'the other tickets already read go along, and never the same one',
  )
  assert.match(await page('?view=ticket&id=3010'), /Ver andamento/)
  finish()
  while (space.investigations?.working()) await new Promise((resolve) => setTimeout(resolve, 5))
  const after = await page('?view=ticket&id=3010')
  assert.match(after, /Investigações deste chamado[\s\S]*Reprovado/)
  assert.match(after, /value="investigate-ticket"/)

  service.broken.set('2020/?action=details', () => new Response('', { status: 500 }))
  await send('investigate-ticket', { id: '2020' })
  assert.equal(received.length, 1, 'a ticket that was not read is never investigated')
})

test('pictures already read on this computer go to the investigation, and nothing else is read', async (t) => {
  const clock = Date.now.bind(Date)
  let ahead = 0
  t.mock.method(Date, 'now', () => clock() + ahead)
  const received: Parameters<Investigate>[0][] = []
  const investigate: Investigate = async (request) => {
    received.push(request)
    return deliver(request, sampleReport())
  }
  const { space, service, configure, page, submit, folder } = await panel(t, {
    allowAssistant: true,
    investigate: { investigate },
  })
  const { Gallery } = await import('../../src/modules/axiom/zoho/gallery.js')
  let reads = 0
  const gallery = new Gallery('test', 'alpha', {
    loginMedia: async () => {},
    forgetMedia: async () => {},
    readMedia: async (_, __, { refs }) => {
      reads++
      // Only the first one could be read.
      return refs
        .slice(0, 1)
        .map(({ id }) => ({ id, mime: 'image/png', body: Buffer.from('fake image') }))
    },
  })
  Object.defineProperty(space, 'gallery', { value: gallery })
  const file = { TASK_ID: '3010', RESOURCE_ID: 'resource-private', SIZE: 10 }
  const picture = { ...file, FILENAME: 'Total errado.png', EXTENSION: 'png' }
  service.files.set('3010', [picture, { ...picture, RESOURCE_ID: 'resource-other' }])
  prepared(space, folder)
  await configure()
  await page('?view=ticket&id=3010')
  const finished = async () => {
    while (space.investigations?.working()) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  await submit('investigate-ticket', { id: '3010' })
  await finished()
  assert.equal(reads, 0, 'the click never opens Zoho to get a picture')
  // The ticket was read long ago, so the click reads it again and the gallery closes.
  await submit('zoho-media-load', { ticket: '3010' })
  const details = space.queue?.detail('3010').details
  ahead = 15 * 60_000
  await submit('investigate-ticket', { id: '3010' })
  await finished()
  assert.notEqual(space.queue?.detail('3010').details, details)
  const [closed, open] = received
  assert.equal(closed?.pictures, undefined)
  const unread = /que não foram abertos:\n- Total errado\.png/
  assert.match(closed?.request ?? '', unread)
  assert.match(open?.request ?? '', /na pasta `imagens\/`:\n- Total errado\.png/)
  // Another file with the same name was not read, and the request says it.
  assert.match(open?.request ?? '', unread)
  const shown = join(open?.pictures ?? '', '1-Total-errado.png')
  assert.equal(readFileSync(shown, 'utf8'), 'fake image')
  assert.equal(reads, 1)
})

test('a part that Zoho does not give becomes a gap and never an empty answer', async (t) => {
  const { page, configure, service, folder, space } = await panel(t, { allowAssistant: true })
  prepared(space, folder)
  await configure()
  service.broken.set('3010/attachments', () => new Response('', { status: 404 }))
  const html = await page('?view=ticket&id=3010')
  assert.match(html, /FIM-DO-TEXTO/)
  assert.match(html, /Lacunas[\s\S]*Os anexos não foram lidos/)
  assert.match(html, /O chamado foi lido com lacunas, que vão junto no pedido/)
  service.broken.set('2010/?action=details', () => new Response('private body', { status: 500 }))
  const failed = await page('?view=ticket&id=2010')
  assert.match(failed, /Chamado sem leitura completa[\s\S]*Não foi possível falar com o Zoho/)
  assert.doesNotMatch(failed, /private body|Sem descrição no Zoho/)
})

test('a missing permission is explained without breaking the link', async (t) => {
  const { submit, page, service } = await panel(t)
  service.broken.set('/projects/', () =>
    Response.json({ message: 'invalid scope' }, { status: 401 }),
  )
  assert.match(await submit('zoho-board-start'), /não tem permissão para ler projetos e chamados/)
  assert.match(await page('?view=connections'), /Renovação automática ativa/)
})

test('a release note suggests its type and reads only the ticket itself', async (t) => {
  const { page, configure, service, send } = await panel(t)
  service.items.push(
    { id: '4010', number: 401, title: 'Nova regra', status: ids.active, type: 'Atendimento legal' },
    { id: '4020', number: 402, title: 'Tela nova', status: ids.active, type: 'História' },
  )
  await configure()
  const checked = (html: string) => /value="(\w+)" checked/.exec(html)?.[1]
  const bug = await page('?view=mission-note&id=3010')
  assert.equal(checked(bug), 'bug')
  assert.match(bug, /já vem marcado\. Confira/)
  assert.match(bug, /FIM-DO-TEXTO/)
  assert.doesNotMatch(bug, /favor validar|Arredonda|evidencia/)
  assert.equal(checked(await page('?view=mission-note&id=4010')), 'legal')
  assert.equal(checked(await page('?view=mission-note&id=4020')), undefined)
  assert.equal((await send('release-request', { id: '3010', kind: 'improvement' })).status, 303)
  assert.equal(checked(await page('?view=mission-note&id=3010')), 'improvement')
  assert.match(await page('?view=release-notes'), /Chamado DEMO-I301/)
})

test('disconnecting removes the queue, the choice and every ticket that was read', async (t) => {
  const { page, configure, submit, folder, vault, get } = await panel(t)
  await configure()
  await page('?view=ticket&id=3010')
  assert.match(await submit('zoho-disconnect'), /Conexão removida/)
  assert.equal(vault.size, 0)
  assert.equal(existsSync(join(folder, 'zoho-board-alpha.json')), false)
  assert.match(await page('?view=home'), /Conecte o Zoho Sprints para ver a Fila de QA/)
  assert.match(await page('?view=ticket&id=3010'), /Chamado indisponível/)
  assert.match(await get('p/alpha/?view=ticket-context&id=3010'), /não tem uma leitura completa/)
})

async function queueWith(t: TestContext, service: ReturnType<typeof fakeSprints>) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-queue-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const clock = { now: Date.parse('2026-01-10T12:00:00Z') }
  const now = () => clock.now
  let stored: Secrets | undefined = secrets
  const vault = {
    read: async () => stored,
    save: async (data: Secrets) => void (stored = data),
    clear: async () => void (stored = undefined),
  }
  const link = zohoLink(vault, { fetch: service.fetch, now })
  const status = (id: string, name: string) => ({ id, name })
  boardStore(folder, 'alpha').save({
    team: { id: ids.team, name: 'Equipe', workspace: '' },
    project: { id: ids.project, name: 'Loja', number: 12 },
    prefix: '',
    sprint: ids.sprint,
    backlog: status(ids.backlog, 'Backlog'),
    active: status(ids.active, 'Em teste'),
  })
  await link.sync()
  return { clock, link, folder, queue: new QaQueue(link, boardStore(folder, 'alpha'), now) }
}

test('a newer board invalidates a changed ticket before its detail expires', async (t) => {
  const service = fakeSprints(tickets())
  const { queue, clock } = await queueWith(t, service)
  await queue.refresh()
  await queue.open('2010')
  await queue.open('2020')
  const row = service.items.find((item) => item.id === '2010')
  assert.ok(row)
  assert.equal(queue.detail(row.id).details?.type, 'Bug')
  row.type = 'Atendimento legal'
  row.title = 'Nova regra'
  clock.now += 6 * 60_000
  await queue.refresh()
  assert.equal(queue.detail(row.id).details, undefined)
  assert.equal(queue.detail('2020').details?.title, 'Espera 202')
  await queue.open(row.id)
  assert.equal(queue.detail(row.id).details?.type, row.type)
  assert.equal(queue.detail(row.id).details?.title, row.title)
})

test('the queue reads every page, keeps old data after a failure and rests', async (t) => {
  const service = fakeSprints(tickets(), 4)
  const { queue, clock } = await queueWith(t, service)
  await queue.refresh()
  assert.equal(queue.reading?.tickets.length, 6)
  assert.equal(queue.reading.partial, false)
  const boards = () => service.kinds().filter((path) => path.includes('filter=')).length
  const read = boards()
  await Promise.all([queue.refresh(), queue.refresh()])
  queue.auto()
  assert.equal(boards(), read)

  service.broken.set('filter=', () => new Response('', { status: 429 }))
  clock.now += 6 * 60_000
  await queue.refresh()
  assert.match(queue.problem, /limitou as consultas/)
  assert.equal(queue.reading.tickets.length, 6)
  const limited = boards()
  clock.now += 60_000
  await queue.refresh()
  assert.equal(boards(), limited, 'a limited service is left alone')
  service.broken.clear()
  clock.now += 5 * 60_000
  await queue.refresh()
  assert.equal(queue.problem, '')
})

test('an answer that arrives after the disconnection is thrown away', async (t) => {
  const service = fakeSprints(tickets())
  const { queue, link } = await queueWith(t, service)
  const reading = queue.refresh()
  queue.forget()
  await Promise.all([reading, link.disconnect()])
  assert.equal(queue.reading, undefined)
  assert.equal(queue.board, undefined)
  await assert.rejects(link.read({ kind: 'teams' }), /ainda não está conectado/)
})

test('an endless list stops at the limit and says that it is partial', async (t) => {
  const many = Array.from({ length: 700 }, (_, at) => ({
    id: String(10_000 + at),
    number: at + 1,
    title: `Item ${at}`,
    status: ids.backlog,
  }))
  const { queue } = await queueWith(t, fakeSprints(many))
  await queue.refresh()
  assert.equal(queue.reading?.partial, true)
  assert.equal(queue.reading.tickets.length, 500)
})

test('a promised page that brings nothing new makes the total partial', async (t) => {
  const service = fakeSprints(tickets(), 4)
  service.broken.set('index=5&', () =>
    Response.json({ status: 'success', itemIds: [], itemJObj: {}, next: false }),
  )
  const { queue } = await queueWith(t, service)
  await queue.refresh()
  assert.equal(queue.reading?.partial, true)
})

test('a damaged choice is refused and an unknown product never reaches a path', async (t) => {
  const { folder } = await queueWith(t, fakeSprints([]))
  const store = boardStore(folder, 'alpha')
  const path = join(folder, 'zoho-board-alpha.json')
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  for (const change of [{ sprint: '../1' }, { version: 2 }, { active: saved.backlog }]) {
    writeFileSync(path, JSON.stringify({ ...saved, ...change }))
    assert.throws(() => store.read(), /está ilegível/)
  }
  writeFileSync(path, '{')
  assert.throws(() => store.read(), /está ilegível/)
  assert.throws(() => boardStore(folder, '../x'))
})
test('the media form resolves the item on the server and discards local URLs on logout', async (t) => {
  const { space, service, configure, page, send, submit, get } = await panel(t)
  const { Gallery } = await import('../../src/modules/axiom/zoho/gallery.js')
  let mode = 'login'
  const gallery = new Gallery('test', 'alpha', {
    loginMedia: async () => {
      mode = 'ok'
    },
    forgetMedia: async () => {
      mode = 'login'
    },
    readMedia: async (_, product, { target, refs, releases }, signal) => {
      assert.equal(product, 'alpha')
      assert.equal(target.itemNo, '301')
      assert.equal(refs.length, 1)
      assert.equal(signal.aborted, false)
      if (mode === 'empty') return []
      if (mode !== 'ok') throw new Error(mode)
      releases?.push('4.3.0')
      return refs.map(({ id }) => ({ id, mime: 'image/png', body: Buffer.from('fake image') }))
    },
  })
  Object.defineProperty(space, 'gallery', { value: gallery })
  const itemWithRelease = service.items.find((entry) => entry.id === '3010')
  assert.ok(itemWithRelease)
  itemWithRelease.releases = 1
  service.files.set('3010', [
    {
      TASK_ID: '3010',
      FILENAME: 'photo.png',
      RESOURCE_ID: 'resource-private',
      SIZE: 10,
      EXTENSION: 'png',
    },
  ])
  await configure()
  const item = { ticket: '3010' }
  assert.equal((await send('zoho-media-load', item)).status, 409)
  const html = await page('?view=ticket&id=3010')
  assert.match(html, /Carregar imagens/)
  assert.equal((await send('zoho-media-load', { ticket: '3120' })).status, 409)
  assert.equal((await send('zoho-media-load', item, 'p/beta/')).status, 409)
  assert.match(await submit('zoho-media-load', item), /Entre no Zoho/)
  mode = 'busy'
  assert.match(await submit('zoho-media-load', item), /Já existe uma leitura/)
  mode = 'unknown'
  assert.match(await submit('zoho-media-load', item), /Não foi possível concluir/)
  mode = 'empty'
  assert.match(await submit('zoho-media-load', item), /Algumas imagens/)
  const loaded = await submit('zoho-media-login', item)
  const address = /src="(\?view=zoho-picture[^"]+)"/.exec(loaded)?.[1]?.replaceAll('&amp;', '&')
  assert.ok(address)
  assert.match(loaded, /4\.3\.0/)
  assert.match(await page('?view=home'), /4\.3\.0/)
  assert.equal(await get('p/alpha/' + address), 'fake image')
  assert.equal(await get('p/beta/' + address), '')
  assert.equal(await get('p/alpha/' + address.replace('3010', '2010')), '')
  assert.match(
    await get('p/alpha/?view=ticket-context&id=3010'),
    /imagesReadLocally[\s\S]+photo.png/,
  )
  mode = 'login'
  assert.match(await submit('zoho-media-load', item), /Entre no Zoho/)
  assert.doesNotMatch(await get('p/alpha/?view=ticket-context&id=3010'), /4\.3\.0/)
  assert.doesNotMatch(await page('?view=mission-note&id=3010'), /4\.3\.0/)
  await submit('zoho-media-login', item)
  await submit('zoho-media-forget', item)
  assert.equal(await get('p/alpha/' + address), '')
})

test('the backlog follows board sequence, ignores another sprint and recognizes an unassigned owner', async (t) => {
  const { service, configure, page } = await panel(t)
  for (const entry of service.items) entry.sequence = 500 - entry.number
  const latest = service.items.find((entry) => entry.number === 205)
  const elsewhere = service.items.find((entry) => entry.number === 204)
  assert.ok(latest && elsewhere)
  latest.owners = ['999991']
  elsewhere.board = '999'
  await configure()
  const home = await page('?view=home&fila=todos')
  assert.deepEqual(cards(home).slice(0, 4), [
    'Espera 205',
    'Espera 203',
    'Espera 202',
    'Espera 201',
  ])
  assert.doesNotMatch(home, /Unassigned|Espera 204/)
  assert.match(home, /Sem responsável/)
})

async function pendingPreview(t: TestContext) {
  const state = await panel(t)
  await state.submit('zoho-board-start')
  await state.submit('zoho-board-project', { project: ids.project, item: '201' })
  const choice = { backlog: ids.backlog, active: ids.active, workspace: 'equipedemo' }
  const old = confirmed(await state.submit('zoho-board-columns', choice))
  return { ...state, old, choice }
}

test('saving from a stale tab cannot accept the preview in another tab', async (t) => {
  const { old, space, send, submit, choice, service } = await pendingPreview(t)
  service.expectedColumns.reverse()
  const next = confirmed(
    await submit('zoho-board-columns', {
      ...choice,
      backlog: choice.active,
      active: choice.backlog,
    }),
  )
  assert.notEqual(old.confirmation, next.confirmation)
  assert.equal((await send('zoho-board-save', old)).status, 409)
  assert.equal(space.queue?.reading, undefined)
  await submit('zoho-board-save', next)
  assert.equal(space.queue?.board?.backlog.id, choice.active)
  assert.equal((await send('zoho-board-save', next)).status, 409)
})

test('revocation blocks saving and a new account never inherits a pending preview', async (t) => {
  const { old, space, send, service, submit } = await pendingPreview(t)
  service.broken.set('/teams/', () => new Response('', { status: 401 }))
  await submit('zoho-test')
  assert.equal(space.zoho?.status().state, 'error')
  assert.equal((await send('zoho-board-save', old)).status, 409)
  service.broken.clear()
  await submit('zoho-connect', {
    clientId: 'new-client',
    clientSecret: 'new-value',
    code: 'new-code',
  })
  assert.equal(space.zoho?.status().state, 'connected')
  assert.equal(space.queue?.setup, undefined)
  assert.equal((await send('zoho-board-save', old)).status, 409)
})

test('release note metadata follows the newer item details', async (t) => {
  const { service, configure, page } = await panel(t)
  await configure()
  const row = service.items.find((i) => i.number === 201)
  assert.ok(row)
  row.type = 'Atendimento legal'
  row.title = 'Regra atualizada'
  const html = await page('?view=mission-note&id=2010')
  assert.match(html, /Regra atualizada/)
  assert.match(html, /value="legal" checked/)
  assert.doesNotMatch(html, /Espera 201/)
})
