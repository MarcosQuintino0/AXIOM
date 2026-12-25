import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { laboratory } from '../../src/modules/axiom/lab.js'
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

test('the menu opens the Knowledge Core and the path names the inner page', async (context) => {
  const get = await demo(context)
  const list = await get('?view=knowledge')
  assert.match(list, /<a href="\?view=knowledge" aria-current="page">[\s\S]*?Knowledge Core<\/a>/)
  assert.match(list, /aria-label="Caminho">[\s\S]*<span aria-current="page">Knowledge Core</)
  const inner = [
    ['?view=rule&id=none', 'knowledge', 'Regra'],
    ['?view=repo-new', 'repos', 'Dados do repositório'],
    ['?view=permissions&name=demo%2Fapi', 'repos', 'Permissões'],
    ['?view=isolation', 'repos', 'Isolamento'],
  ] as const
  for (const [query, parent, name] of inner) {
    const page = await get(query)
    assert.match(page, new RegExp(`<a href="\\?view=${parent}" aria-current="page">`), query)
    assert.match(page, new RegExp(`<span aria-current="page">${name}</span></nav>`), query)
  }
})

test('the Panorama has no path and every new screen has one main title', async (context) => {
  const get = await demo(context)
  assert.doesNotMatch(await get(), /aria-label="Caminho"/)
  for (const view of ['repos', 'repo-new', 'permissions', 'isolation', 'knowledge', 'rule'])
    assert.equal(mainOf(await get('?view=' + view)).match(/<h1>/g)?.length, 1, view)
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
