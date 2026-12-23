import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { type Analysis, analyze } from '../../src/modules/axiom/analysis.js'
import type { Profile } from '../../src/modules/axiom/config.js'
import type { Observation } from '../../src/modules/axiom/probes.js'
import { flow } from '../../src/modules/axiom/views/flow.js'
import { sentence } from '../../src/modules/axiom/views/flow-record.js'
import { investigations } from '../../src/modules/axiom/views/investigations.js'
import { reports } from '../../src/modules/axiom/views/reports.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

const profile: Profile = {
  product: 'Synthetic',
  base: 'http://127.0.0.1:1',
  sources: { zoho: {}, projects: [], ids: [] },
  scopes: [],
}

function workspace(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-views-'))
  const space = new Workspace(profile, { demo: true, allowAssistant: false, folder, delay: 1 })
  context.after(async () => {
    await space.close()
    rmSync(folder, { recursive: true, force: true })
  })
  return space
}

const observation = (actual: string, status: Observation['status']): Observation => ({
  name: 'Total <b>',
  expected: '150',
  actual,
  repeat: actual,
  status,
  steps: ['Read <i> once'],
})

const analysis = (observations: Observation[], version = 'lab-1'): Analysis => ({
  title: 'Discount <script>',
  description: '',
  criteria: ['Keep the total'],
  version,
  changes: [],
  coverage: [],
  scenarios: observations.map((item) => item.name),
  advice: '',
  observations,
})

function record(space: Workspace, data: Analysis, state: string, total = 8) {
  const id = space.journal.start('7', data.title, 'local', 'signature')
  analyze(data)
    .slice(0, total)
    .forEach((stage, position) => space.journal.append(id, stage, position))
  if (state !== 'interrupted') space.journal.finish(id, state)
  return id
}

const props = (space: Workspace, id = '', query = '') => ({
  space,
  key: 'token',
  id,
  view: 'flow',
  params: new URLSearchParams(query),
})

const banner = /<section class="banner [^"]*">.*?<\/section>/

test('each recorded verdict gets its own result sentence', (context) => {
  const space = workspace(context)
  const cases = [
    [[observation('140', 'failed')], 'failed', /Reprovado.*1 de 1 verificação deu um valor/],
    [[observation('150', 'passed')], 'passed', /Aprovado.*somente as verificações.*versão lab-1/],
    [[observation('', 'unknown')], 'unknown', /Inconclusivo.*1 de 1 verificação sem resultado/],
  ] as const
  for (const [observations, state, expected] of cases) {
    const id = record(space, analysis([...observations]), state)
    const html = flow(props(space, id))
    assert.match(banner.exec(html)?.[0] ?? '', expected)
    assert.match(html, /Salvar rascunho local/)
  }
})

test('the view shows the recorded verdict instead of recalculating it', (context) => {
  const space = workspace(context)
  const id = record(space, analysis([observation('150', 'passed')]), 'unknown')
  const html = flow(props(space, id))
  assert.match(banner.exec(html)?.[0] ?? '', /Inconclusivo.*pendências nos registros/)
})

test('an execution that did not conclude is never shown as a verdict', (context) => {
  const space = workspace(context)
  for (const [state, expected] of [
    ['interrupted', /Execução interrompida/],
    ['cancelled', /Execução cancelada/],
    ['error', /Não foi possível concluir/],
  ] as const) {
    const id = record(space, analysis([observation('140', 'failed')]), state)
    const html = flow(props(space, id))
    assert.match(html, expected)
    assert.match(html, /Executar novamente/)
    assert.doesNotMatch(html, /class="banner|class="verdict"|<textarea/)
    assert.match(flow(props(space, id, 'step=7')), /não vale como parecer/)
    assert.doesNotMatch(reports(props(space)), /class="entry"/)
  }
})

test('a record without readable checks shows its recorded text', (context) => {
  const space = workspace(context)
  const id = space.journal.start('7', 'Legacy', 'local', 'signature')
  analyze(analysis([])).forEach((stage, position) => {
    const lines = position === 4 ? ['Old <free> text'] : stage.lines
    space.journal.append(id, { title: stage.title, lines }, position)
  })
  space.journal.finish(id, 'unknown')
  const html = flow(props(space, id))
  assert.match(html, /Registro da execução.*Old &lt;free&gt; text/)
  assert.doesNotMatch(html, /class="compare"|class="history"/)
  const run = space.journal.read(id)
  assert.ok(run)
  assert.match(sentence(run, 'unknown'), /não permite resumir/)
})

test('an absent version explains why nothing was tested', (context) => {
  const space = workspace(context)
  const data = analysis([], '')
  const id = space.journal.start('7', data.title, 'local', 'signature')
  analyze(data).forEach((stage, position) => {
    if (position === 4) stage.lines.push('Aguardando versão. Nenhum teste foi disparado.')
    space.journal.append(id, stage, position)
  })
  space.journal.finish(id, 'unknown')
  assert.match(reports(props(space)), /porque a versão não foi informada/)
})

test('recorded text is escaped on every screen and in selected steps', (context) => {
  const space = workspace(context)
  const id = record(space, analysis([observation('<img>', 'failed')]), 'failed')
  const screens = [
    flow(props(space, id)),
    flow(props(space, id, 'step=4')),
    flow(props(space, id, 'step=5')),
    investigations(props(space)),
    reports(props(space)),
  ]
  for (const html of screens) assert.doesNotMatch(html, /<script>|<img>|<i> once|Total <b>/)
  assert.match(screens[1] ?? '', /Observado: &lt;img&gt;/)
  assert.doesNotMatch(screens[1] ?? '', /class="compare"/)
})

test('attempts are numbered and counted, with a notice for interrupted ones', (context) => {
  const space = workspace(context)
  const first = record(space, analysis([observation('140', 'failed')]), 'failed')
  const second = record(space, analysis([]), 'interrupted', 3)
  assert.match(flow(props(space, first)), /1ª tentativa · Verificações locais · versão lab-1/)
  assert.match(flow(props(space, second)), /Ver parecer da 1ª tentativa/)
  const list = investigations(props(space))
  assert.match(list, /3 de 8/)
  assert.match(list, /Uma tentativa interrompida não vira parecer/)
})

test('empty lists offer the next step', (context) => {
  const space = workspace(context)
  for (const html of [investigations(props(space)), reports(props(space))]) {
    assert.match(html, /class="empty"/)
    assert.match(html, /href="\?view=activities"/)
  }
})
