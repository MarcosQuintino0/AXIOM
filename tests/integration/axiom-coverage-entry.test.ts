import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { Center, productSpace } from '../../src/modules/axiom/center.js'
import type { Command } from '../../src/modules/axiom/command.js'
import { GitHub } from '../../src/modules/axiom/github.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { Registry } from '../../src/modules/axiom/products.js'
import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'
import { openShop, sandbox } from '../support/coverage-product.js'
import { present } from '../support/fixtures.js'

const api = 'demo/loja-api'
const web = 'demo/loja-web'
const registered = ['demo/loja-jobs', 'demo/loja-k6']
/** The last one is linked by the synthetic product and its name says no test type. */
const others = [...registered, 'demo/loja-testes']
const suiteOf = (project: string) => `?view=suite&project=${encodeURIComponent(project)}`

/** Every repository answers with one run of today. */
const oneRun: Command = async () => {
  const now = new Date().toISOString()
  const run = {
    ...{ id: 7, run_number: 7, head_sha: 'a'.repeat(40), head_branch: 'main' },
    ...{ status: 'completed', conclusion: 'success' },
    ...{ created_at: now, run_started_at: now, updated_at: now },
  }
  const answer = { workflow_runs: [run], jobs: [], artifacts: [] }
  return { code: 0, stderr: '', stdout: Buffer.from(JSON.stringify(answer)) }
}

/** Serve the real panel until the test ends. */
async function open(context: TestContext, space: Workspace) {
  const panel = await serve(new Center(space), 0, 'root')
  context.after(() => panel.close())
  return async (query: string) => {
    const response = await fetch(`${panel.url}${query}`)
    assert.equal(response.status, 200, query)
    return (await response.text()).replace(/<style>[^]*?<\/style>/, '')
  }
}

/** The registered synthetic product, with automations of several types. */
async function shop(context: TestContext) {
  const box = sandbox()
  const registry = new Registry(join(box.folder, 'home'))
  const { id } = registry.add({ name: 'Loja Teste', base: '' })
  for (const name of [api, web, ...registered])
    registry.connect(id, { name, host: 'github', role: 'tests', folder: '' })
  const offline = openShop(box)
  await offline.close()
  const github = new GitHub(oneRun)
  const space = productSpace(present(offline.product), { ...offline.options, github })
  await space.sync()
  const get = await open(context, space)
  context.after(() => box.dispose())
  return { space, get }
}

const attribute = (tag: string, name: string) =>
  new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1]?.replaceAll('&amp;', '&')

/** The links of one row of the calendar. */
function rowOf(html: string, project: string) {
  const row = present(
    html
      .split('<div class="v2-suite v2-suite-row">')
      .slice(1)
      .find((part) => part.includes(`<small>${project}</small>`)),
  )
  const link = (name: string) => present(new RegExp(`<a class="${name}"[^>]*>`).exec(row)?.[0])
  return {
    name: link('v2-suite-name'),
    // An automation without a reading has words here instead of a link.
    latest: /<a class="v2-latest"[^>]*>/.exec(row)?.[0],
    total: link('v2-total'),
    arrow: link('v2-link v2-expand'),
    today: present(row.match(/<a class="v2-day"[^>]*>/g)?.at(-1)),
  }
}

/** Check the links that no shortcut may change and return the row. */
function keepsRuns(html: string, project: string) {
  const row = rowOf(html, project)
  const run = `?view=run&project=${encodeURIComponent(project)}&id=7`
  assert.equal(attribute(row.today, 'href'), run)
  assert.equal(attribute(present(row.latest), 'href'), run)
  assert.equal(attribute(row.total, 'href'), suiteOf(project))
  assert.equal(attribute(row.arrow, 'href'), suiteOf(project))
  return row
}

function keepsSuite({ name, arrow }: ReturnType<typeof rowOf>, project: string) {
  assert.equal(attribute(name, 'href'), suiteOf(project))
  assert.equal(attribute(name, 'aria-label'), undefined)
  assert.equal(attribute(name, 'title'), undefined)
  assert.match(present(attribute(arrow, 'aria-label')), /^Abrir (?!execuções de)/)
}

test('without a map, the name of an API or frontend automation opens the first step', async (t) => {
  const { get } = await shop(t)
  const home = await get('?view=home')
  for (const project of [api, web]) {
    const { name } = keepsRuns(home, project)
    assert.equal(attribute(name, 'href'), '?view=coverage-setup')
    assert.match(present(attribute(name, 'aria-label')), /: Configurar mapa de cobertura$/)
    assert.doesNotMatch(await get(suiteOf(project)), />Mapa de cobertura</)
  }
  for (const project of others) keepsSuite(keepsRuns(home, project), project)
})

test('with a map, each name opens its own layer and the arrow still opens the runs', async (t) => {
  const { space, get } = await shop(t)
  await present(space.coverage).start({ version: '2.4.0', picked: ['frontend', 'contract'] })
  const home = await get('?view=home')
  const expected = [
    [api, 'API', 'api', 'Abrir mapa de cobertura da API', /Backend · 2 operações em/],
    [web, 'Front-end', 'telas', 'Abrir mapa de cobertura do frontend', /Frontend · 3 telas em/],
  ] as const
  for (const [project, kind, layer, words, content] of expected) {
    const { name, arrow } = keepsRuns(home, project)
    const address = `?view=coverage&layer=${layer}`
    assert.equal(attribute(name, 'href'), address)
    assert.equal(attribute(name, 'title'), words)
    assert.equal(attribute(name, 'aria-label'), `${kind} ${project}: ${words}`)
    assert.equal(attribute(arrow, 'aria-label'), `Abrir execuções de ${kind}`)
    assert.match(await get(address), content)
    const suite = await get(suiteOf(project))
    assert.ok(suite.includes(`href="${address.replace('&', '&amp;')}"`), project)
  }
})

test('with a map, other test types keep the suite and never point to a layer', async (t) => {
  const { space, get } = await shop(t)
  await present(space.coverage).start({ version: '2.4.0', picked: ['frontend', 'contract'] })
  const home = await get('?view=home')
  for (const project of others) {
    keepsSuite(keepsRuns(home, project), project)
    const suite = await get(suiteOf(project))
    assert.match(suite, /Últimas 10 execuções/)
    assert.doesNotMatch(suite, /view=coverage&amp;layer=/)
  }
})

test('Clínica Demo has no coverage and keeps every link of its automations', async (t) => {
  const box = sandbox()
  const { profile, close } = await laboratory()
  t.after(close)
  const folder = join(box.folder, 'clinic')
  const space = new Workspace(profile, { folder, allowAssistant: false, delay: 0, demo: true })
  await space.sync()
  const get = await open(t, space)
  t.after(() => box.dispose())
  const home = await get('?view=home')
  assert.equal(space.coverage, undefined)
  assert.ok(profile.sources.projects.length)
  for (const project of profile.sources.projects) {
    const row = rowOf(home, project)
    keepsSuite(row, project)
    assert.equal(attribute(row.total, 'href'), suiteOf(project))
    assert.equal(attribute(row.arrow, 'href'), suiteOf(project))
    assert.doesNotMatch(await get(suiteOf(project)), /Mapa de cobertura/)
  }
  assert.doesNotMatch(home, /view=coverage/)
})
