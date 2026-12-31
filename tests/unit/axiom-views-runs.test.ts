import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { RunDetail } from '../../src/modules/axiom/github.js'
import type { TestResult } from '../../src/modules/axiom/junit.js'
import { examples, laboratory } from '../../src/modules/axiom/lab.js'
import type { Pipeline } from '../../src/modules/axiom/sources.js'
import { connections } from '../../src/modules/axiom/views/connections.js'
import { repos } from '../../src/modules/axiom/views/repos.js'
import { run } from '../../src/modules/axiom/views/run.js'
import { runs } from '../../src/modules/axiom/views/runs.js'
import { suite } from '../../src/modules/axiom/views/suite.js'
import { suites } from '../../src/modules/axiom/views/suites.js'
import {
  counts,
  dayLabel,
  duration,
  external,
  readsDetails,
} from '../../src/modules/axiom/views/tests-parts.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

const api = 'project=demo%2Fapi'
const hostile = '"><img src=x onerror=alert(1)>'

async function fixture(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-runs-'))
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
  const read = async (project = 'demo/api') => {
    for (const item of space.snapshot.pipelines)
      if (item.project === project) await space.details.read(item)
  }
  return { space, props, read }
}

/** Replace what was read about the runs of the panel. */
function answer(space: Workspace, detail: (run: Pipeline) => RunDetail | undefined) {
  space.details.get = detail
}

const result = (name: string, change: Partial<TestResult> = {}): TestResult => ({
  name,
  file: 'visitas',
  status: 'failed',
  seconds: 0.5,
  message: '',
  expected: '',
  received: '',
  detail: '',
  ...change,
})

test('the automations table opens the automation and each bar opens its run', async (t) => {
  const { props } = await fixture(t)
  const html = suites(props())
  assert.match(html, /href="\?view=suite&amp;project=demo%2Fapi"/)
  assert.match(html, /href="\?view=run&amp;project=demo%2Fapi&amp;id=4582"/)
  assert.match(html, /aria-label="Execução 4582, branch main, [^"]+: Falhou"/)
  assert.match(html, /Mais antiga à esquerda/)
  // The failure comes first, then the project without a reading, never passed off as fine.
  assert.ok(html.indexOf('demo/api') < html.indexOf('demo/confiabilidade'))
  assert.ok(html.indexOf('demo/confiabilidade') < html.indexOf('demo/web'))
  assert.match(html, /Confiabilidade está sem leitura\./)
  assert.doesNotMatch(html, /Outra situação/)
})

test('an automation shows its last failures, its runs and when it broke', async (t) => {
  const { props, read } = await fixture(t)
  assert.match(suite(props(api)), /Lendo os testes/)
  await read()
  const html = suite(props(api))
  assert.match(html, /Abrir última falha/)
  assert.match(html, /Testes que falharam na execução 4582/)
  assert.match(html, /id=4582&amp;test=Benef/)
  assert.match(html, /Falhou 2 vezes seguidas/)
  assert.match(html, /1 passou, 1 falhou/)
  assert.match(html, /Passou por último[\s\S]*Execução 4572[\s\S]*Primeira que falhou/)
  assert.match(html, /coincidência de horário é uma pista, não a causa/)
})

test('an automation that is passing has no failure action nor breakage', async (t) => {
  const { props, read } = await fixture(t)
  await read('demo/web')
  const html = suite(props('project=demo%2Fweb'))
  assert.doesNotMatch(html, /Abrir última falha|Quando quebrou/)
  assert.match(html, /O relatório não tem teste com falha/)
})

test('an unknown automation and one without a reading never show success', async (t) => {
  const { props } = await fixture(t)
  assert.match(suite(props('project=<img>')), /Automação não encontrada/)
  assert.doesNotMatch(suite(props('project=<img>')), /<img>/)
  const unread = suite(props('project=demo%2Fconfiabilidade'))
  assert.match(unread, /Isso não quer dizer que os testes passaram/)
  assert.doesNotMatch(unread, /tone-pass/)
})

test('runs are grouped by day, filtered by status and keep the automation', async (t) => {
  const { props } = await fixture(t)
  const all = runs(props())
  assert.match(all, /<h2>Rodando agora<\/h2>/)
  assert.match(all, /de dezembro<\/h2>/)
  assert.match(all, />Rodando <span>1<\/span>/)
  const failed = runs(props(api + '&status=failed'))
  assert.match(failed, />Falharam <span>2<\/span>/)
  assert.match(failed, /href="\?view=runs&amp;project=demo%2Fapi&amp;status=passed"/)
  assert.match(failed, /href="\?view=runs&amp;project=demo%2Fweb&amp;status=failed"/)
  assert.doesNotMatch(failed, /id=4572"/)
  const none = runs(props('project=demo%2Fweb&status=failed'))
  assert.match(none, /Nenhuma execução neste filtro/)
})

test('a failed run compares the values and tells the past of the test', async (t) => {
  const { props, read } = await fixture(t)
  await read()
  const html = run(props(api + '&id=4582'))
  assert.match(html, /<h1>API, execução 4582<\/h1>/)
  assert.match(
    html,
    /<div><small>Esperado<\/small><strong>150<\/strong><\/div><div class="v2-off"><small>Obtido<\/small><strong>140<\/strong>/,
  )
  assert.match(html, /Pode ser defeito ou teste desatualizado/)
  assert.match(html, /Histórico deste teste/)
  assert.match(html, /Falhas seguidas<\/dt><dd>2</)
  assert.match(html, /Primeira falha<\/dt>[\s\S]*Execução 4577/)
  assert.match(html, /Última vez que passou<\/dt>[\s\S]*Execução 4572/)
  assert.match(html, />Falharam <span>1<\/span>/)
  assert.doesNotMatch(html, /Conv[^<]*R\$ 200<\/a>/)
})

test('the chosen test, list and log stay in the links of the page', async (t) => {
  const { space, props, read } = await fixture(t)
  await read()
  space.details.log = () => 'linha <script>'
  const name = encodeURIComponent('Convênio de 20% sobre R$ 200')
  const html = run(props(`${api}&id=4582&test=${name}&show=all&job=45821`))
  assert.match(html, /Este teste passou nesta execução/)
  assert.match(html, /show=all&amp;job=45821/)
  assert.match(html, /<details[^>]* open><summary>Ver registro do job[\s\S]*linha &lt;script&gt;/)
  // The log says which job it belongs to.
  assert.match(html, /<pre [^>]*aria-label="Log do job Testes">linha &lt;script&gt;<\/pre>/)
  space.details.log = () => undefined
  assert.match(run(props(api + '&id=4582&job=45821')), /O log deste job não está disponível/)
  assert.match(run(props(api + '&id=4582&test=sumiu')), /“sumiu” não está no relatório/)
})

test('a running run shows its jobs and never a result of tests', async (t) => {
  const { space, props } = await fixture(t)
  const open = space.snapshot.pipelines.find((item) => item.status === 'running')
  assert.ok(open)
  const query = `project=demo%2Fperformance&id=${open.id}`
  assert.match(run(props(query)), /Lendo os jobs/)
  await space.details.read(open)
  const html = run(props(query))
  assert.match(html, /1 de 2 jobs concluídos/)
  assert.match(html, /<progress class="progress" max="2" value="1"/)
  assert.match(html, /Rodar os testes/)
  assert.match(html, /aparece quando o job termina/)
  assert.match(html, /se atualiza sozinha/)
  assert.doesNotMatch(html, /Testes desta execução|Pistas/)
})

test('a run without a report says why and which step stopped', async (t) => {
  const { space, props } = await fixture(t)
  const job = {
    id: 1,
    name: 'Testes',
    status: 'failed',
    started: '2026-12-23T10:00:00Z',
    ended: '2026-12-23T10:01:05Z',
    steps: [{ name: 'Subir o produto', status: 'failed' }],
  }
  answer(space, () => ({ jobs: [job], tests: undefined, gap: 'sem artefato' }))
  const html = run(props(api + '&id=4582'))
  assert.match(html, /Sem relatório de testes\.[\s\S]*Motivo: sem artefato\./)
  assert.match(html, /não quer dizer que os testes passaram/)
  assert.match(html, /O job “Testes” parou na etapa “Subir o produto”\./)
  assert.match(html, /Levou 1 min 05 s/)
  assert.doesNotMatch(html, /tone-pass"><svg/)
  answer(space, () => undefined)
  assert.match(run(props(api + '&id=4582')), /Lendo os testes/)
})

test('an empty report or a failure without failed tests is not a success', async (t) => {
  const { space, props } = await fixture(t)
  answer(space, () => ({ jobs: [], tests: [], gap: '' }))
  assert.match(run(props(api + '&id=4582')), /relatório não tem nenhum teste/)
  answer(space, () => ({ jobs: [], tests: [result('a', { status: 'passed' })], gap: '' }))
  assert.match(run(props(api + '&id=4582')), /falhou, mas o relatório não tem teste com falha/)
  assert.match(suite(props(api)), /falhou, mas o relatório não tem teste com falha/)
})

test('connection words are only a clue about the environment', async (t) => {
  const { space, props } = await fixture(t)
  const tests = [result('a', { message: 'connect ECONNREFUSED 127.0.0.1:8080' })]
  answer(space, () => ({ jobs: [], tests, gap: '' }))
  const html = run(props(api + '&id=4582'))
  assert.match(html, /Pode ser o ambiente, não o produto/)
  assert.doesNotMatch(html, /respondeu diferente/)
  answer(space, () => ({ jobs: [], tests: [result('b')], gap: '' }))
  assert.match(run(props(api + '&id=4582')), /não dão uma pista[\s\S]*/)
})

test('hostile names from the report and the service are escaped', async (t) => {
  const { space, props } = await fixture(t)
  const snapshot = examples()
  space.snapshot = {
    ...snapshot,
    pipelines: snapshot.pipelines.map((item) => ({
      ...item,
      ref: hostile,
      sha: '<i>y</i>',
      title: hostile,
      url: 'javascript:alert(1)',
    })),
  }
  const text = { message: hostile, detail: hostile, expected: hostile, file: hostile }
  const job = { id: 1, name: hostile, status: 'failed', started: '', ended: '', steps: [] }
  answer(space, () => ({ jobs: [job], tests: [result(hostile, text)], gap: '' }))
  space.snapshot.gaps = ['GitLab, projeto <img>: erro HTTP 500.']
  const query = `${api}&id=4582&test=${encodeURIComponent(hostile)}`
  const html = run(props(query)) + suite(props(api)) + suites(props()) + runs(props())
  assert.doesNotMatch(html, /<img|javascript:/)
  assert.doesNotMatch(html, /<i>y</)
  assert.match(html, /&lt;img src=x/)
  const others = repos(props()) + connections(props('project=<img>')) + runs(props('project=<img>'))
  assert.doesNotMatch(others, /<i>y<|<img/)
})

test('a run that was not read has a way back', async (t) => {
  const { props } = await fixture(t)
  for (const query of ['', api + '&id=1', 'project=demo%2Fweb&id=4582']) {
    const html = run(props(query))
    assert.match(html, /Execução não encontrada/)
    assert.match(html, /href="\?view=runs"/)
  }
})

test('GitHub runs show their number, duration and a safe link', async (t) => {
  const { space, props } = await fixture(t)
  const [first] = examples().pipelines
  assert.ok(first)
  const item = {
    ...first,
    number: 188,
    started: '2026-12-23T14:28:00Z',
    updated: '2026-12-23T14:32:10Z',
    url: 'https://github.com/demo/api/actions/runs/4582',
  }
  space.snapshot = { ...space.snapshot, pipelines: [item] }
  const html = run(props(api + '&id=4582'))
  assert.match(html, /execução 188/)
  assert.match(html, /durou 4 min 10 s/)
  assert.match(html, /target="_blank" rel="noreferrer"/)
  assert.equal(external({ ...item, url: 'http://x' }), '')
  assert.equal(duration({ ...item, status: 'running' }, Date.parse(item.started) + 9000), '9 s')
  assert.equal(duration(first), '')
})

test('projects on GitLab never pretend their tests are being read', async (t) => {
  const { space } = await fixture(t)
  assert.equal(readsDetails(space, 'demo/api'), true)
  const real = { options: { demo: false }, profile: { sources: { github: ['a/b'] } } }
  assert.equal(readsDetails(real as unknown as Workspace, 'a/b'), true)
  assert.equal(readsDetails(real as unknown as Workspace, 'c/d'), false)
})

test('counts agree with their numbers and days are named', () => {
  const passed = result('a', { status: 'passed' })
  assert.equal(counts([passed, passed, result('b')]), '2 passaram, 1 falhou')
  assert.equal(counts([result('c', { status: 'skipped' })]), '1 ignorado')
  assert.equal(counts([]), 'Relatório sem testes')
  const now = new Date(2026, 11, 23, 18)
  const at = (year: number, day: number) => new Date(year, 11, day, 10).toISOString()
  assert.equal(dayLabel(at(2026, 23), now), 'Hoje, 23 de dezembro')
  assert.equal(dayLabel(at(2026, 22), now), 'Ontem, 22 de dezembro')
  assert.equal(dayLabel(at(2026, 2), now), '2 de dezembro')
  assert.equal(dayLabel(at(2025, 2), now), '2 de dezembro de 2025')
  assert.equal(dayLabel('x', now), 'Data desconhecida')
})

test('the chosen file survives namesakes, reordered reports and a missing case', async (t) => {
  const { space, props } = await fixture(t)
  const first = result('Cancelar', { file: 'a.ts', message: 'Wrong evidence' })
  const second = result('Cancelar', { file: 'b.ts', message: 'Correct evidence' })
  for (const tests of [
    [first, second],
    [second, first],
  ]) {
    answer(space, () => ({ jobs: [], tests, gap: '' }))
    const page = api + '&id=4582'
    const html = run(props(page + '&test=Cancelar&file=b.ts'))
    assert.match(html, /Correct evidence/)
    assert.doesNotMatch(html, /Wrong evidence/)
    assert.match(html, /test=Cancelar&amp;file=b.ts/)
    assert.match(suite(props(api)), /test=Cancelar&amp;file=b.ts/)
    for (const query of ['&test=Cancelar', '&test=Cancelar&file=c.ts']) {
      const uncertain = run(props(page + query))
      assert.match(uncertain, /Inconclusivo/)
      assert.doesNotMatch(uncertain, /v2-evidence/)
      if (query.includes('file=')) assert.doesNotMatch(uncertain, /Wrong evidence|Correct evidence/)
      else {
        assert.match(uncertain, /Wrong evidence/)
        assert.match(uncertain, /Correct evidence/)
      }
    }
  }
})

test('repeated results never identify an individual attempt by position', async (t) => {
  const { space, props } = await fixture(t)
  const one = result('Retry', { status: 'passed' })
  const two = result('Retry', { message: 'Ambiguous evidence' })
  for (const tests of [
    [one, two],
    [two, one],
  ]) {
    answer(space, () => ({ jobs: [], tests, gap: '' }))
    const html = run(props(api + '&id=4582&test=Retry&file=visitas'))
    assert.match(html, /Inconclusivo/)
    assert.match(html, /Ambiguous evidence/)
    assert.doesNotMatch(html, /v2-evidence|Este teste passou nesta execução/)
    answer(space, () => ({
      jobs: [],
      tests: [...tests, result('Unique', { message: 'only certain failure' })],
      gap: '',
    }))
    assert.match(run(props(api + '&id=4582')), /only certain failure/)
  }
})

test('a workflow retry invalidates the link and a job log is not test evidence', async (t) => {
  const { space, props, read } = await fixture(t)
  await read()
  const address = api + '&id=4582'
  const detail = space.snapshot.pipelines.find((item) => item.id === 4582)
  assert.ok(detail)
  space.profile.sources.github = [detail.project]
  space.details.log = () => 'unrelated log'
  const data = space.details.get(detail)
  assert.ok(data)
  const job = data.jobs[0]
  assert.ok(job)
  answer(space, () => ({
    jobs: [job, { ...job, id: 23 }],
    tests: [result('stock', { artifact: 18, message: 'stock message' })],
    gap: '',
  }))
  const html = suite(props(api))
  const link = /href="([^"]*test=stock[^"]*)"/.exec(html)?.[1]
  assert.ok(link)
  const query = link.split('?')[1]?.replaceAll('&amp;', '&')
  assert.ok(query)
  const shown = run(props(query))
  assert.match(shown, /stock message/)
  assert.match(shown, /Artefato JUnit 18/)
  assert.match(shown, /vínculo entre teste e job é inconclusivo/)
  assert.doesNotMatch(shown, /unrelated log/)
  assert.doesNotMatch(run(props(address + '&job=9999')), /unrelated log/)
  const byJob = run(props(address + '&job=' + String(job.id)))
  assert.match(byJob, /unrelated log/)
  assert.doesNotMatch(byJob, /stock message|test=stock[^"]*job=/)
  assert.doesNotMatch(shown, /test=stock[^"]*job=/)
  detail.attempt = 2
  const changed = run(props(query))
  assert.match(changed, /execução foi atualizada/)
  assert.doesNotMatch(changed, /stock message/)
  const summary = run(props(address + '&summary=1'))
  assert.match(summary, /Resultado agregado/)
  assert.match(summary, /summary=1&amp;show=all/)
  assert.match(run(props(address + '&test=stock')), /Tentativa do fluxo 2/)
  answer(space, () => ({
    jobs: [{ ...job, status: 'failed' }],
    tests: [result('ok', { status: 'passed' })],
    gap: '',
  }))
  assert.match(run(props(address)), /unrelated log/)
  assert.doesNotMatch(run(props(address + '&test=ok')), /unrelated log/)
  space.snapshot.pipelines.push({ ...detail, project: 'other/repo' })
  assert.match(run(props('id=4582')), /Execução não encontrada/)
  assert.match(run(props(address)), /unrelated log/)
})
