import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { Center } from '../../src/modules/axiom/center.js'
import type { FailureLab } from '../../src/modules/axiom/failure-lab/lab.js'
import type { FailureView } from '../../src/modules/axiom/failure-lab/model.js'
import { suite } from '../../src/modules/axiom/failure-lab/specs.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { marketSpace } from '../../src/modules/axiom/market.js'
import { Refusal } from '../../src/modules/axiom/missions/model.js'
import { operate } from '../../src/modules/axiom/operations.js'
import { render } from '../../src/modules/axiom/view.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'
import { knowledgeFixture, scopeFor, seedBase } from '../support/axiom-knowledge.js'
import { present } from '../support/fixtures.js'

const mainOf = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'))
const menuOf = (html: string) => html.slice(html.indexOf('<aside'), html.indexOf('</aside>'))

async function demo(context: TestContext, failures?: Partial<FailureLab>) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-panel-v2-'))
  const lab = await laboratory()
  const options = { folder, allowAssistant: false, delay: 1 }
  const market = marketSpace({ ...options, ...(failures && { failures: failures as FailureLab }) })
  const root = new Workspace(lab.profile, { ...options, demo: true })
  const center = new Center(root, undefined, market)
  await Promise.all([root.sync(), market.sync()])
  context.after(async () => {
    await center.close()
    lab.close()
    // The databases must be closed before their folder can be removed.
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  const show = (space: Workspace, query: string) =>
    render(space, new URLSearchParams(query), 'key', center)
  const send = (space: Workspace, fields: Record<string, string>) =>
    operate({ center, space, form: new URLSearchParams(fields), back: 'view=home' })
  return { center, root, market, show, send }
}

test('the menu has six places and no copy of the settings', async (t) => {
  const { root, market, show } = await demo(t)
  for (const space of [root, market]) {
    const html = show(space, 'view=home')
    const names = [...menuOf(html).matchAll(/<\/svg>([A-ZÀ-Ú][^<]+)<\/?[a-z]/g)].map(
      ([, name]) => name,
    )
    assert.deepEqual(names.slice(-6), [
      'Painel',
      'Investigações',
      'Release Notes',
      'Biblioteca',
      'Repositórios',
      'Configurações',
    ])
    assert.doesNotMatch(menuOf(html), /Tema|Simular|cenário/i)
    assert.equal(html.match(/id="theme"/g)?.length, 1)
    assert.doesNotMatch(html, /data-tone="/)
    assert.doesNotMatch(mainOf(html), /mission-receive|Receber lote/)
  }
})

test('settings hold the four palettes, and scenarios only in a demonstration', async (t) => {
  const { center, root, market, show } = await demo(t)
  const desk = mainOf(show(market, 'view=settings'))
  assert.deepEqual(
    [...desk.matchAll(/data-tone="([a-z]+)"/g)].map(([, tone]) => tone),
    ['azul', 'lagoa', 'ambar', 'orquidea'],
  )
  assert.match(desk, /data-mode="light"[\s\S]*data-mode="dark"/)
  assert.equal(desk.match(/name="op" value="mission-receive"/g)?.length, 2)
  assert.match(mainOf(show(root, 'view=settings')), /href="\/p\/mercado-demo\/"/)
  center.add({ name: 'Loja', base: '' })
  const shop = mainOf(show(present(center.space('loja')), 'view=settings'))
  assert.match(shop, /data-tone="lagoa"/)
  assert.doesNotMatch(shop, /cenarios|Cenários|<form|Mercado Demo/)
  for (const view of ['products', 'connections', 'activities', 'suites', 'runs', 'reports'])
    assert.ok(shop.includes(`href="?view=${view}"`), view)
})

test('a card starts with one click, has its options and later shows what happened', async (t) => {
  const { market, show, send } = await demo(t)
  assert.match(
    mainOf(show(market, '')),
    /Nenhum chamado recebido[\s\S]*href="\?view=settings#cenarios"/,
  )
  assert.ok(await send(market, { op: 'mission-receive', id: 'batch' }))
  const home = mainOf(show(market, ''))
  assert.equal(home.match(/<article class="v2-ticket">/g)?.length, 6)
  assert.match(home, /Ver todos \(10\)/)
  assert.match(home, /a investigação é uma simulação/)
  const [form] = /<form(?:(?!<\/form>)[\s\S])*mission-start[\s\S]*?<\/form>/.exec(home) ?? []
  const value = (name: string) =>
    present(new RegExp(`name="${name}" value="([^"]*)"`).exec(form ?? '')?.[1])
  assert.match(home, new RegExp(`href="\\?view=mission-team&amp;id=${value('id')}"`))
  const target = await send(market, {
    op: 'mission-start',
    id: value('id'),
    expected: value('expected'),
    effort: value('effort'),
  })
  assert.match(target ?? '', /view=mission&id=/)
  await present(market.options.desk).idle()
  const after = mainOf(show(market, 'view=activities'))
  assert.ok(after.includes(value('id')))
})

const spec = present(suite()[0])
const failed = {
  id: '2-' + spec.id,
  project: 'mercado-demo/automacao-web',
  pipeline: 2,
  job: 21,
  spec,
  run: { expected: 'R$ 0', observed: '<img src=x>' },
  history: [],
} as unknown as FailureView

/** Only what the panel reads. The laboratory itself has its own tests. */
function stub(change: Partial<FailureLab> = {}) {
  const calls: string[] = []
  const lab: Partial<FailureLab> = {
    ready: true,
    pipelines: () => [],
    failures: () => [failed],
    investigations: () => [],
    busy: () => false,
    close: () => Promise.resolve(),
    execute: () => calls.push('execute'),
    investigate: (id) => {
      calls.push('investigate ' + id)
      return 'F-1'
    },
    review: (id) => {
      if (id !== 'F-1') throw new Refusal('Ainda não terminou.')
      calls.push('review ' + id)
    },
    cancel: (id) => {
      calls.push('cancel ' + id)
    },
    ...change,
  }
  return { lab, calls }
}

test('a failure is investigated and reviewed from the panel, and a refusal is told', async (t) => {
  const { lab, calls } = stub()
  const { root, market, show, send } = await demo(t, lab)
  const home = mainOf(show(market, ''))
  assert.match(home, /Falhas da última execução[\s\S]*Obtido: &lt;img src=x&gt;/)
  assert.match(home, /name="op" value="failure-investigate"[^>]*><input[^>]*value="2-/)
  assert.equal(await send(market, { op: 'failure-run' }), '?view=home')
  const opened = '?view=failure&id=F-1'
  assert.equal(await send(market, { op: 'failure-investigate', id: failed.id }), opened)
  assert.equal(await send(market, { op: 'failure-reviewed', id: 'F-1' }), opened)
  assert.equal(await send(market, { op: 'failure-cancel', id: 'F-1' }), opened)
  assert.deepEqual(calls, ['execute', 'investigate ' + failed.id, 'review F-1', 'cancel F-1'])
  assert.match((await send(market, { op: 'failure-reviewed', id: 'F-2' })) ?? '', /notice=/)
  assert.equal(await send(market, { op: 'failure-erase', id: 'F-1' }), undefined)
  // The laboratory belongs to Mercado Demo: no other product reaches it.
  assert.equal(await send(root, { op: 'failure-run' }), undefined)
  assert.equal(calls.length, 4)
})

test('without the real client the panel explains it and offers no investigation', async (t) => {
  const { lab } = stub({ ready: false })
  const { market, show } = await demo(t, lab)
  const home = mainOf(show(market, ''))
  assert.match(home, /AXIOM_AGENTS=1/)
  assert.doesNotMatch(home, /failure-investigate/)
})

test('the library of the simulation shows each module, its search and full pages', async (t) => {
  const { market, show, send } = await demo(t)
  assert.ok(await send(market, { op: 'mission-receive', id: 'one' }))
  const first = mainOf(show(market, 'view=knowledge'))
  const modules = [
    ...first.matchAll(/class="v2-module" href="\?view=knowledge&amp;module=([^"]+)"/g),
  ]
  assert.ok(modules.length > 2)
  assert.match(first, /são fictícios/)
  const rule = present(/href="(\?view=rule&amp;id=[^"]+)"/.exec(first)?.[1]).replace('&amp;', '&')
  const page = mainOf(show(market, rule.slice(1)))
  assert.match(page, /<h1>[^<]+<\/h1>/)
  assert.match(page, /href="\?view=knowledge/)
  const found = mainOf(show(market, 'view=knowledge&q=REEMBOLSO'))
  assert.match(found, /<h2 role="status">\d+ resultados?<\/h2>/)
  const nothing = mainOf(show(market, 'view=knowledge&q=%3Cimg%3E'))
  assert.match(nothing, /0 resultados[\s\S]*Nenhum resultado/)
  assert.doesNotMatch(nothing, /<img/)
})

test('the library of a product keeps approved and doubtful rules apart', (t) => {
  const { home, space, entry, link, props } = knowledgeFixture(t)
  seedBase(home('shop'), scopeFor('shop'))
  link(entry('shop'))
  const shop = space('shop')
  const show = (query: string) => mainOf(render(shop, props(shop, query).params, 'key'))
  const shelf = show('view=knowledge')
  assert.match(shelf, /Reembolso é aceito em até trinta dias/)
  assert.match(shelf, /Aprovada[\s\S]*Hipótese|Hipótese[\s\S]*Aprovada/)
  assert.match(shelf, /href="\?view=knowledge&amp;tab=rules"/)
  assert.doesNotMatch(shelf, /private\/exports/)
  assert.match(show('view=knowledge&tab=rules'), /<table/)
  assert.match(show('view=document&id=rules'), /<h1>/)
  assert.doesNotMatch(show('view=document&id=%3Cimg%3E'), /<img/)
})
