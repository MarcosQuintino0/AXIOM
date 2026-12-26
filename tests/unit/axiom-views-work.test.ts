import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { laboratory } from '../../src/modules/axiom/lab.js'
import { render } from '../../src/modules/axiom/view.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

const project = 'demo/api'

async function fixture(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-work-'))
  const lab = await laboratory()
  const options = { folder, demo: true, allowAssistant: false, delay: 1 }
  const space = new Workspace(lab.profile, options)
  await space.sync()
  context.after(async () => {
    await space.close()
    lab.close()
    rmSync(folder, { recursive: true, force: true })
  })
  const page = (query: string) => {
    const html = render(space, new URLSearchParams(query), 'key')
    return html.slice(html.indexOf('<main'), html.indexOf('</main>'))
  }
  const run = async (item: string) => {
    assert.ok(space.launch(item, 'local'))
    for (let attempt = 0; space.active && attempt < 500; attempt++) await wait(10)
  }
  return { space, page, run }
}

const pipeline = (id: number, status: string, hour: number) => ({
  project,
  id,
  status,
  ref: 'main',
  sha: '0'.repeat(40),
  updated: `2020-01-01T${String(hour).padStart(2, '0')}:00:00.000Z`,
})

const inOrder = (html: string, texts: string[]) => {
  const positions = texts.map((text) => html.indexOf(text))
  assert.ok(
    positions.every((position) => position >= 0),
    texts.join(', '),
  )
  assert.deepEqual(
    positions,
    positions.toSorted((a, b) => a - b),
  )
}

test('panorama lists rejected, broken and inconclusive work in this order', async (context) => {
  const { space, page, run } = await fixture(context)
  await run('1844')
  await run('1842')
  const html = page('view=reports')
  const start = html.indexOf('Precisa de você')
  const needs = html.slice(start, html.indexOf('</section>', start))
  inOrder(needs, ['Chamado 1842.', 'A automação de API falhou', 'Chamado 1844.'])
  assert.match(needs, /2 verificações deram valor diferente do esperado, nas duas leituras/)
  assert.match(needs, /Falta informar a versão, por isso nenhum teste rodou/)
  // Every item is one whole-row link: no competing buttons.
  assert.equal(needs.match(/<a class="entry need" href="\?view=(flow|run)&amp;/g)?.length, 3)
  assert.doesNotMatch(html, /btn-primary/)
  assert.match(html, /2<\/b> <span>para decidir<\/span>/)
  const waiting = space.snapshot.tickets.length - 2
  assert.ok(html.includes(`${waiting}</b> <span>novos</span>`))
  const home = page('view=home')
  assert.equal(home.match(/<article class="v2-ticket">/g)?.length, space.snapshot.tickets.length)
  assert.match(home, /#1842[\s\S]*?>Reprovado<[\s\S]*?href="\?view=flow&amp;id=/)
  assert.match(home, /aria-label="Ver resultado do chamado 1844"/)
  assert.doesNotMatch(home, /Investigar chamado 184[24]"/)
})

test('broken automation facts never claim more than the history shows', async (context) => {
  const { space, page } = await fixture(context)
  space.snapshot.pipelines = [pipeline(2, 'failed', 12), pipeline(1, 'success', 11)]
  assert.match(
    page('view=reports'),
    /falhou na última execução.*Última execução que passou: 01\/01\/2020/,
  )
  space.snapshot.pipelines = [pipeline(2, 'failed', 12), pipeline(1, 'failed', 11)]
  const never = page('view=reports')
  assert.match(never, /Nenhuma das 2 execuções concluídas que foram lidas passou/)
  assert.doesNotMatch(never, /que passou:|quebrou/)
  space.snapshot.pipelines = [pipeline(2, 'failed', 12), pipeline(1, 'canceled', 11)]
  const single = page('view=reports')
  assert.match(single, /A única execução concluída que foi lida falhou/)
  assert.doesNotMatch(single, /que passou|Nenhuma das/)
  space.snapshot.pipelines = [pipeline(2, 'running', 12), pipeline(1, 'failed', 11)]
  assert.match(page('view=reports'), /falhou na última execução concluída/)
})

test('a missing reading is never presented as calm success', async (context) => {
  const { space, page } = await fixture(context)
  space.snapshot.pipelines = []
  const unread = page('view=reports')
  const projects = space.profile.sources.projects.length
  assert.ok(unread.includes(`só para o que foi lido: ${projects} automações sem leitura`))
  assert.ok(unread.includes(`0 de ${projects} projetos lidos`))
  const calendar = page('')
  assert.equal(calendar.match(/<i class="v2-cell unread"><\/i><\/a>/g)?.length, projects * 30)
  assert.doesNotMatch(calendar, /<i class="v2-cell (?:pass|fail)"><\/i><\/a>/)
  assert.equal(calendar.match(/>Sem leitura<\/a>/g)?.length, projects)
  space.snapshot = { tickets: [], pipelines: [], gaps: ['Zoho: <down>'] }
  const nothing = page('view=reports')
  assert.match(nothing, /Ainda não há leitura para avaliar/)
  assert.ok(nothing.includes(`0 de ${space.profile.sources.ids.length} chamados lidos`))
  assert.match(page(''), /Fontes indisponíveis[\s\S]*Chamados sem leitura/)
  assert.match(page(''), /Isso não quer dizer que não há chamados/)
  const activities = page('view=activities')
  assert.match(activities, /Nenhum chamado disponível/)
  assert.match(activities, /Zoho: &lt;down&gt;/)
  assert.doesNotMatch(activities, /type="search"/)
})

test('activities group by situation, hide empty groups and give search its hook', async (context) => {
  const { space, page, run } = await fixture(context)
  const before = page('view=activities')
  assert.match(before, />Novos</)
  assert.doesNotMatch(before, />Para decidir<|>Concluídos<\/h2>/)
  assert.match(before, /Não informada/)
  await run('1843')
  await run('1842')
  const open = page('view=activities')
  inOrder(open, ['>Novos</h2>', '>Para decidir</h2>'])
  assert.doesNotMatch(open, />Concluídos<\/h2>/)
  assert.equal(open.match(/class="ticket"/g)?.length, space.snapshot.tickets.length - 1)
  const done = page('view=activities&show=done')
  assert.match(done, />Concluídos<\/h2>/)
  assert.doesNotMatch(done, />Novos<\/h2>/)
  const after = page('view=activities&show=all')
  inOrder(after, ['>Novos</h2>', '>Para decidir</h2>', '>Concluídos</h2>'])
  assert.equal(after.match(/class="ticket"/g)?.length, space.snapshot.tickets.length)
  assert.match(after, /id="missing" hidden/)
})

test('ticket shows the plan, what is declared and escapes external text', async (context) => {
  const { space, page, run } = await fixture(context)
  const [first] = space.snapshot.tickets
  assert.ok(first)
  first.title = '<img src=x>'
  first.description = 'Parecer: <b>Aprovado</b>'
  first.acceptanceCriteria = ['<script>']
  const html = page('view=ticket&id=1842')
  assert.doesNotMatch(html, /<img|<script>|<b>Aprovado|class="verdict"/)
  assert.match(html, /Parecer: &lt;b&gt;Aprovado/)
  assert.match(html, /<dt>API<\/dt><dd>Cálculo de descontos/)
  assert.match(html, /<dt>Já coberto<\/dt>/)
  assert.match(html, /Verificações que serão feitas/)
  assert.match(html, /name="snapshot" value="/)
  assert.doesNotMatch(html, /Último parecer|Ver tentativa/)
  await run('1842')
  assert.match(page('view=ticket&id=1842'), /Reprovado[\s\S]*Último parecer/)
  first.title = 'Changed'
  const stale = page('view=ticket&id=1842')
  assert.match(stale, /Ver tentativa anterior/)
  assert.doesNotMatch(stale, /Reprovado/)
  assert.match(page('view=ticket&id=1844'), /Sem versão · Apenas planejamento/)
  assert.match(page('view=ticket&id=9'), /Chamado indisponível/)
})

test('sentences about one branch never speak for the whole automation', async (context) => {
  const { space, page } = await fixture(context)
  const feature = { ...pipeline(4, 'failed', 13), ref: 'feature/x' }
  space.snapshot.pipelines = [feature, pipeline(2, 'success', 12)]
  assert.match(page('view=runs'), /execuções com resultado da branch feature\/x</)
  assert.match(page('view=reports'), /A única execução concluída que foi lida dessa branch falhou/)
  space.snapshot.pipelines = [feature, pipeline(2, 'failed', 12), pipeline(1, 'success', 11)]
  assert.match(page('view=runs'), /Também falhando na automação: main\./)
  assert.match(page('view=reports'), /Também falhando: main\./)
})
