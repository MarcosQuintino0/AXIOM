import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { Center } from '../../src/modules/axiom/center.js'
import { loadProfile } from '../../src/modules/axiom/config.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { operate } from '../../src/modules/axiom/operations.js'
import type { Product } from '../../src/modules/axiom/products.js'
import { render } from '../../src/modules/axiom/view.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

const hostile = '"><img src=x onerror=alert(1)>'
const project = 'acme/shop-qa'
const testName = 'visitas › recusa data antiga [VIS-02]'

const main = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'))

const temp = () => mkdtempSync(join(tmpdir(), 'axiom-tickets-'))

/** The database has to be closed before its folder can be removed. */
function dispose(context: TestContext, space: Workspace, folders: string[]) {
  context.after(async () => {
    await space.close()
    for (const folder of folders) rmSync(folder, { recursive: true, force: true })
  })
}

function shop(context: TestContext, repositories = true) {
  const clone = temp()
  const product: Product = {
    id: 'shop',
    name: 'Shop',
    base: 'http://127.0.0.1:1',
    repositories: repositories
      ? [{ name: project, host: 'github', role: 'tests', folder: clone }]
      : [],
  }
  const profile = {
    product: 'Shop',
    base: product.base,
    scopes: [],
    sources: { zoho: {}, ids: [], projects: repositories ? [project] : [] },
  }
  const options = { folder: temp(), demo: false, allowAssistant: false, delay: 1 }
  const space = new Workspace(profile, options, product)
  dispose(context, space, [clone, options.folder])
  const center = new Center(space)
  const page = (query: string) => main(render(space, new URLSearchParams(query), 'key', center))
  return { space, page, clone, center }
}

test('only the configured Sprints permalink can open the source from a received ticket', (t) => {
  const { space, page, clone } = shop(t, false)
  const path = join(clone, 'profile.json')
  const zohoUrl = 'https://sprints.zoho.com/team/example#item/128'
  const item = { id: '128', version: 'v1', changes: [], coverage: [], probes: [] }
  const base = { product: 'Shop', base: space.profile.base, projects: [], zoho: {} }
  const configure = (url?: string) => {
    const items = [{ ...item, zohoUrl: url }]
    writeFileSync(path, JSON.stringify({ ...base, items }))
    space.profile = loadProfile(path)
    return page('view=ticket&id=128')
  }
  const received = { id: '128', title: 'Example', description: zohoUrl, acceptanceCriteria: [] }
  space.snapshot.tickets = [received]
  assert.doesNotMatch(configure(), /Abrir no Zoho/)
  const signature = space.signature(received)
  const ticket = configure(zohoUrl)
  assert.ok(ticket.includes('href="' + zohoUrl + '"'))
  assert.match(ticket, /Abrir no Zoho/)
  assert.match(ticket, /Criar Release Note/)
  assert.equal(space.signature(received), signature)
  const run = space.journal.start('128', received.title, 'none', signature)
  assert.match(page('view=flow&id=' + run), /Abrir no Zoho/)
  for (const url of [
    undefined,
    'http://sprints.zoho.com/',
    'https://sprints.zoho.com.example.org/',
    'https://user@sprints.zoho.com/',
    'bad',
  ]) {
    assert.doesNotMatch(configure(url), /Abrir no Zoho/)
  }
})

const pipeline = (id: number, status: string) => ({
  project,
  id,
  number: id,
  status,
  ref: 'main',
  sha: '0'.repeat(40),
  updated: `2020-01-0${id}T10:00:00.000Z`,
  started: `2020-01-0${id}T09:00:00.000Z`,
})

function report(space: Workspace, names: string[]) {
  const job = (id: number, status: string) => ({
    id,
    name: 'job',
    status,
    started: '',
    ended: '',
    steps: [],
  })
  const tests = names.map((name) => ({
    name,
    file: 'x',
    status: 'passed' as const,
    seconds: 1,
    message: '',
    expected: '',
    received: '',
    detail: '',
  }))
  space.details.get = () => ({ jobs: [job(1, 'success'), job(2, 'running')], tests, gap: '' })
}

const draft = (title: string, version = '1.0', tests = [testName]) => ({
  title,
  description: 'Recusar data antiga.',
  criteria: ['Recusar', 'Explicar'],
  version,
  tests,
})

async function until(check: () => boolean) {
  for (let attempt = 0; !check() && attempt < 500; attempt++) await wait(5)
  assert.ok(check())
}

test('an empty product shows the first step and never calm success', (context) => {
  const { page } = shop(context, false)
  const home = page('view=home')
  assert.match(home, /Vincule os repositórios deste produto[\s\S]*href="\?view=repos"/)
  assert.match(home, /Nenhum chamado aberto[\s\S]*Nenhum repositório de testes vinculado/)
  assert.doesNotMatch(home, /GitLab|tone-pass|v2-cell pass/)
  const reports = page('view=reports')
  assert.match(reports, /Ainda não há leitura para avaliar/)
  assert.match(reports, /<dt>Zoho Sprints<\/dt><dd>Desligado/)
  assert.match(reports, /<dt>Pipelines<\/dt>/)
  assert.doesNotMatch(reports, /GitLab/)
  const list = page('view=activities')
  assert.match(list, /Nenhum chamado disponível/)
  assert.match(list, /href="\?view=simulate"/)
})

test('the demo has no simulation', async (context) => {
  const lab = await laboratory()
  const options = { folder: temp(), demo: true, allowAssistant: false, delay: 1 }
  const space = new Workspace(lab.profile, options)
  await space.sync()
  dispose(context, space, [options.folder])
  context.after(() => lab.close())
  const page = (query: string) => main(render(space, new URLSearchParams(query), 'key'))
  assert.doesNotMatch(page('view=activities'), /view=simulate|Simulado/)
  assert.match(page('view=simulate'), /Simulação indisponível/)
  assert.doesNotMatch(page('view=simulate'), /<form/)
  assert.doesNotMatch(page('view=ticket&id=1842'), /Encerrar chamado|Simulado/)
})

test('the panorama shows what runs and links the failed run and the suite', (context) => {
  const { space, page } = shop(context)
  space.snapshot.pipelines = [pipeline(3, 'running'), pipeline(2, 'failed')]
  space.snapshot.gaps = [`GitHub, ${project}: falha na consulta.`]
  report(space, [testName])
  const home = page('view=home')
  assert.match(home, /está rodando<\/b><small>Execução 3, 1 de 2 jobs concluídos/)
  assert.match(home, /<progress[^>]*max="2" value="1"/)
  assert.match(home, /href="\?view=suite&amp;project=acme%2Fshop-qa"/)
  assert.doesNotMatch(home, /Vincule os repositórios deste produto|GitLab/)
  const needs = page('view=reports')
  assert.match(needs, /class="entry need" href="\?view=run&amp;project=acme%2Fshop-qa&amp;id=2"/)
  assert.match(page('view=suites'), /class="timeline"/)
  assert.doesNotMatch(page('view=activities'), /GitHub/)
})

test('a simulated ticket is new, marked, escaped and can be closed', (context) => {
  const { space, page } = shop(context)
  const id = space.arrive({ ...draft(hostile, '', []), description: hostile, criteria: [hostile] })
  const home = page('view=home')
  assert.match(home, /#SIM-1<\/b><span>Simulado<\/span>[\s\S]*href="\?view=ticket&amp;id=SIM-1"/)
  const needs = page('view=reports')
  assert.match(needs, /class="entry need" href="\?view=ticket&amp;id=SIM-1"/)
  assert.match(needs, /Falta a sua análise[\s\S]*Simulado/)
  const list = page('view=activities')
  assert.match(list, />Novos<\/h2>[\s\S]*Chegou[\s\S]*Simulado/)
  const ticket = page('view=ticket&id=' + id)
  assert.match(ticket, /Chamado SIM-1, simulado/)
  assert.doesNotMatch(ticket, /do Zoho Sprints|Declarado na configuração/)
  assert.match(ticket, /Sem versão · Apenas planejamento/)
  assert.match(ticket, /Sem testes escolhidos/)
  assert.match(ticket, /aria-current="step"><span><span class="step-mark">2<\/span><span>Análise/)
  assert.match(ticket, /name="op" value="finish-ticket"/)
  for (const html of [home, needs, list, ticket]) assert.doesNotMatch(html, /<img/)
  assert.equal(space.finishTicket(id), true)
  assert.doesNotMatch(page('view=home'), /SIM-1/)
  assert.doesNotMatch(page('view=reports'), /Falta a sua análise/)
  assert.doesNotMatch(page('view=activities'), /class="ticket"/)
  assert.match(page('view=activities&show=done'), /Encerrado[\s\S]*Simulado/)
  const closed = page('view=ticket&id=' + id)
  assert.match(closed, /Chamado encerrado/)
  assert.doesNotMatch(closed, /value="start"|value="finish-ticket"/)
  assert.equal(closed.match(/class="done"/g)?.length, 5)
})

test('a plan waits for approval everywhere, then asks for a decision', async (context) => {
  const { space, page } = shop(context)
  const id = space.arrive(draft('Data antiga'))
  const planned = page('view=ticket&id=' + id)
  assert.match(
    planned,
    /O que vai ser testado[\s\S]*duas vezes[\s\S]*recusa data antiga \[VIS-02\]/,
  )
  const run = space.launch(id, 'local')
  assert.ok(run)
  await until(() => space.status(run, '') === 'waiting')
  assert.match(page('view=home'), /Aguarda aprovação[\s\S]*>Acompanhar</)
  assert.match(
    page('view=reports'),
    /Aguarda aprovação[\s\S]*plano de teste espera a sua aprovação/,
  )
  assert.match(page('view=activities'), />Em análise<\/h2>/)
  const waiting = page('view=ticket&id=' + id)
  assert.match(waiting, /name="op" value="approve"/)
  assert.match(waiting, new RegExp(`name="id" value="${run}"`))
  assert.match(waiting, /<button[^>]*disabled>Encerrar chamado/)
  const other = space.arrive(draft('Outro'))
  assert.match(page('view=ticket&id=' + other), /Acompanhar execução/)
  assert.doesNotMatch(page('view=ticket&id=' + other), /value="approve"/)
  assert.ok(space.control(run, 'approve'))
  await until(() => !space.active)
  assert.match(page('view=activities'), />Para decidir<\/h2>/)
  const after = page('view=ticket&id=' + id)
  assert.match(after, /Ver o resultado/)
  assert.match(after, /step-mark">4<\/span><span>Parecer/)
  assert.match(page('view=home'), />Inconclusivo<[\s\S]*>Ver resultado</)
  assert.match(page('view=reports'), /1 verificação sem resultado conclusivo/)
})

test('a ready ticket fills the form and checks the matching test', (context) => {
  const { space, page, clone } = shop(context)
  const chamados = [
    { nome: hostile, titulo: hostile, resumo: hostile, testes: [hostile] },
    { nome: 'Regra', titulo: 'Impedir data antiga', criterios: ['A', 'B'], testes: ['VIS-02'] },
  ]
  writeFileSync(join(clone, 'axiom.json'), JSON.stringify({ chamados }))
  const unread = page('view=simulate&sample=1')
  assert.match(unread, /ainda não foram lidos/)
  assert.match(unread, /Ainda não dá para usar os testes do cenário: VIS-02/)
  assert.doesNotMatch(unread, /type="checkbox"/)
  space.snapshot.pipelines = [pipeline(2, 'success')]
  report(space, ['outro [VIS-01]', testName])
  const filled = page('view=simulate&sample=1')
  assert.match(filled, /name="title" value="Impedir data antiga"/)
  assert.match(filled, />A\nB<\/textarea>/)
  assert.match(filled, /value="visitas › recusa data antiga \[VIS-02\]" checked/)
  assert.match(filled, /value="outro \[VIS-01\]"><span>/)
  assert.match(filled, /Escolhido/)
  assert.match(filled, /Nada é enviado ao Zoho/)
  assert.doesNotMatch(page('view=simulate&sample=0'), /<img/)
  assert.match(page('view=simulate&sample=99'), /name="title" value=""/)
})

test('typed values survive an error and a broken file is explained', async (context) => {
  const { space, page, clone, center } = shop(context)
  writeFileSync(join(clone, 'axiom.json'), '{')
  space.snapshot.pipelines = [pipeline(2, 'success')]
  report(space, [testName])
  const form = new URLSearchParams({
    op: 'arrive',
    title: ' ',
    description: hostile,
    criteria: 'um\ndois',
    version: '2.0',
    test: testName,
  })
  const target = await operate({ center, space, form, back: 'view=simulate' })
  const html = page(target?.slice(1) ?? '')
  assert.match(html, /não é um JSON válido/)
  assert.match(html, /um\ndois<\/textarea>/)
  assert.match(html, /name="version" value="2\.0"/)
  assert.match(html, /\[VIS-02\]" checked/)
  assert.doesNotMatch(html, /<img/)
})
