import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { examples, laboratory, type Snapshot } from '../../src/modules/axiom/lab.js'
import { agents } from '../../src/modules/axiom/views/agents.js'
import { connections } from '../../src/modules/axiom/views/connections.js'
import { repos } from '../../src/modules/axiom/views/repos.js'
import { runs } from '../../src/modules/axiom/views/runs.js'
import { suites } from '../../src/modules/axiom/views/suites.js'
import { period } from '../../src/modules/axiom/views/tests-breakage.js'
import { solution } from '../../src/modules/axiom/views/tests-sources.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

async function fixture(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-views-'))
  const lab = await laboratory()
  const options = { folder, demo: true, allowAssistant: false, delay: 1 }
  const space = new Workspace(lab.profile, options)
  await space.sync()
  context.after(async () => {
    await space.close()
    lab.close()
    rmSync(folder, { recursive: true, force: true })
  })
  const props = (query = '') => ({
    space,
    key: 'key',
    id: '',
    view: '',
    params: new URLSearchParams(query),
  })
  return { space, props }
}

const only = (snapshot: Snapshot, statuses: string[]): Snapshot => ({
  ...snapshot,
  pipelines: snapshot.pipelines
    .filter((run) => run.project === 'demo/api')
    .slice(0, statuses.length)
    .map((run, position) => ({ ...run, status: statuses[position] ?? '' })),
})

test('automations list the failure first and warn about the project without a reading', async (t) => {
  const { props } = await fixture(t)
  const html = suites(props())
  assert.ok(html.indexOf('demo/api') < html.indexOf('demo/confiabilidade'))
  assert.ok(html.indexOf('demo/confiabilidade') < html.indexOf('demo/web'))
  assert.match(html, /Confiabilidade está sem leitura\./)
  assert.doesNotMatch(html, /Outra situação/)
})

test('runs prove when an automation broke and filter by project', async (t) => {
  const { space, props } = await fixture(t)
  const all = runs(props())
  assert.match(all, /API quebrou .*entre/)
  assert.match(all, /Passou na execução 4572 e falhou nas 2 seguintes, 4577 e 4582\./)
  const web = runs(props('project=demo%2Fweb'))
  assert.doesNotMatch(web, /class="banner|4582/)
  assert.match(web, /Ver todas/)
  space.snapshot = only(examples(), ['failed', 'failed'])
  assert.match(runs(props()), /API falhou em todas as execuções com resultado/)
  space.snapshot = only(examples(), ['failed', 'canceled', 'success'])
  assert.match(runs(props()), /API quebrou .*Passou na execução 4572 e falhou na 4582\./)
})

test('external text is escaped on every screen about tests', async (t) => {
  const { space, props } = await fixture(t)
  const snapshot = examples()
  space.snapshot = {
    ...snapshot,
    pipelines: snapshot.pipelines.map((run) => ({ ...run, ref: '<b>x</b>', sha: '<i>y</i>' })),
    gaps: ['GitLab, projeto <img>: erro HTTP 500.'],
  }
  const html = runs(props()) + repos(props()) + connections(props('project=<img>'))
  assert.doesNotMatch(html, /<b>x|<i>y<|<img>/)
  assert.match(html, /&lt;b&gt;x/)
  assert.doesNotMatch(runs(props('project=<img>')), /<img>/)
})

test('screens without a reading never show success', async (t) => {
  const { space, props } = await fixture(t)
  space.snapshot = { tickets: [], pipelines: [], gaps: [] }
  assert.match(runs(props()), /Nenhuma execução lida/)
  assert.doesNotMatch(suites(props()) + repos(props()), /tone-pass"><svg|>Lido</)
  assert.doesNotMatch(connections(props()), />(Lido|Conectado|Respondendo)</)
})

test('integrations claim only what the reading proved', async (t) => {
  const { space, props } = await fixture(t)
  const html = connections(props())
  assert.match(html, /5 de 5/)
  assert.match(html, /5 de 6/)
  assert.match(html, /Parcial/)
  assert.match(html, /Não testado/)
  assert.match(html, /Desativado/)
  assert.doesNotMatch(html, /Conectado|>Respondendo</)
  space.launch('1843', 'local')
  for (let attempt = 0; space.active && attempt < 500; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 10))
  assert.match(connections(props()), />Respondendo</)
  assert.match(agents(props()), /Última execução[\s\S]*Consulta do valor líquido/)
})

test('agents link to the run in progress and tell when the assistants are off', async (t) => {
  const { space, props } = await fixture(t)
  assert.match(agents(props()), /IA desativada[\s\S]*Nenhuma agora/)
  space.launch('1842', 'local')
  assert.match(agents(props()), /Acompanhar execução/)
  space.control(space.active?.id ?? '', 'cancel')
})

test('the broken period names the day only when it is not today', () => {
  const at = (day: number, hour: number) => new Date(2026, 0, day, hour, 5).toISOString()
  const now = new Date(2026, 0, 10, 18)
  assert.equal(period(at(10, 9), at(10, 10), now), 'entre 09:05 e 10:05')
  assert.equal(period(at(9, 9), at(9, 10), now), 'ontem, entre 09:05 e 10:05')
  assert.equal(period(at(2, 9), at(2, 10), now), 'em 02/01/2026, entre 09:05 e 10:05')
  assert.equal(period(at(9, 9), at(10, 10), now), 'entre ontem, 09:05 e hoje, 10:05')
})

test('each kind of gap has its own next step', () => {
  assert.match(solution('GitLab: GITLAB_TOKEN ausente ou inválido.'), /variável de ambiente/)
  assert.match(solution('GitLab, projeto a/b: acesso recusado (HTTP 403).'), /acesso do token/)
  assert.match(solution('Zoho: limite de 20 excedido; 1 item(ns).'), /Reduza a lista/)
  assert.match(solution('GitLab, projeto a/b: tempo limite excedido.'), /Confira a rede/)
})

test('the ids of the example grow with time, as they do in the service', () => {
  const { pipelines } = examples()
  const by = (field: 'id' | 'updated') =>
    pipelines.toSorted((a, b) => (a[field] < b[field] ? 1 : -1)).map((run) => run.id)
  assert.deepEqual(by('id'), by('updated'))
  assert.equal(new Set(by('id')).size, pipelines.length)
})
