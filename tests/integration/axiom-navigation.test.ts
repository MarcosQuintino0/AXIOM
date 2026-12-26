import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { dayKey } from '../../src/modules/axiom/calendar.js'
import { runDate } from '../../src/modules/axiom/health.js'
import { examples, laboratory } from '../../src/modules/axiom/lab.js'
import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

async function demo(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-navigation-'))
  const lab = await laboratory()
  const space = new Workspace(lab.profile, { demo: true, allowAssistant: false, folder, delay: 1 })
  const panel = await serve(space)
  context.after(async () => {
    await panel.close()
    lab.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  return async (query = '') => {
    const answer = await fetch(panel.url + query)
    assert.equal(answer.status, 200, query)
    return answer.text()
  }
}
const mainOf = (html: string) => /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? ''

test('the menu opens the Biblioteca and each inner page leads back to its section', async (context) => {
  const get = await demo(context)
  const list = await get('?view=knowledge')
  assert.match(list, /<a href="\?view=knowledge" aria-current="page">[\s\S]*?Biblioteca<\/a>/)
  assert.match(list, /<header class="topbar">[\s\S]*<h1>Biblioteca<\/h1>/)
  const inner = [
    ['?view=rule&id=none', 'knowledge', 'Biblioteca'],
    ['?view=repo-new', 'repos', 'Repositórios'],
    ['?view=permissions&name=demo%2Fapi', 'repos', 'Repositórios'],
    ['?view=isolation', 'repos', 'Repositórios'],
  ] as const
  for (const [query, parent, name] of inner) {
    const page = await get(query)
    assert.match(page, new RegExp(`<a href="\\?view=${parent}" aria-current="page">`), query)
    assert.match(page, new RegExp(`<header class="topbar">[\\s\\S]*<p>${name}</p>`), query)
    assert.match(mainOf(page), new RegExp(`<a [^>]*href="\\?view=${parent}[&"]`), query)
  }
})

test('the page of a day reads the tests of its runs instead of promising them', async (context) => {
  const get = await demo(context)
  const [run] = examples().pipelines
  assert.ok(run)
  const query = `?view=history&project=${run.project}&day=${dayKey(runDate(run))}`
  let page = await get(query)
  assert.match(page, new RegExp(`id=${run.id}`))
  for (let turn = 0; page.includes('Lendo os testes') && turn < 100; turn++) {
    await wait(20)
    page = await get(query)
  }
  assert.match(mainOf(page), /\d+ (?:passou|passaram|falhou|falharam)/)
  assert.doesNotMatch(page, /Lendo os testes/)
})

test('the Painel has no way back and every screen has one main title', async (context) => {
  const get = await demo(context)
  assert.doesNotMatch(await get(), /aria-label="Página anterior"/)
  const setup = ['repos', 'repo-new', 'permissions', 'isolation', 'knowledge', 'rule', 'document']
  const others = ['home', 'settings', 'activities', 'reports', 'suites', 'suite', 'runs', 'run']
  for (const view of [...setup, ...others, 'history', 'products', 'connections', 'unknown'])
    assert.equal((await get('?view=' + view)).match(/<h1[ >]/g)?.length, 1, view)
})

test('the address never adds markup, a path or a change to the new screens', async (context) => {
  const get = await demo(context)
  const hostile = encodeURIComponent('"><img src=x onerror=alert(1)>../../scope.json')
  const queries = [
    `knowledge&q=${hostile}`,
    `knowledge&tab=${hostile}&source=${hostile}`,
    `rule&id=${hostile}`,
    `permissions&name=${hostile}`,
    `isolation&name=${hostile}`,
    `repo-new&edit=${hostile}`,
  ]
  for (const query of queries) {
    const html = mainOf(await get('?view=' + query))
    assert.doesNotMatch(html, /<img/, query)
    assert.doesNotMatch(html, /value="(?:repo-connect|repo-disconnect|guard)"/, query)
  }
})
