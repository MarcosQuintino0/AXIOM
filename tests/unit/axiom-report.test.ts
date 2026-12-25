import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { type Analysis, analyze } from '../../src/modules/axiom/analysis.js'
import type { Profile } from '../../src/modules/axiom/config.js'
import { checks } from '../../src/modules/axiom/evidence.js'
import { type RecordView, report } from '../../src/modules/axiom/journal.js'
import type { Observation } from '../../src/modules/axiom/probes.js'
import { flow } from '../../src/modules/axiom/views/flow.js'
import { readyComment } from '../../src/modules/axiom/views/flow-comment.js'
import { sentence } from '../../src/modules/axiom/views/flow-record.js'
import { reports } from '../../src/modules/axiom/views/reports.js'
import { clock, dayName } from '../../src/modules/axiom/views/reports-days.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

const long = 'Visitas › [VIS-02] visita anterior ao nascimento é recusada'
const hostile = 'Título\n# Falso\n[clique](javascript:x) <img onerror=1>'

const test1 = (change: Partial<Observation> = {}): Observation => ({
  name: long,
  expected: '400',
  actual: '201',
  repeat: '201',
  status: 'failed',
  steps: [
    '1ª rodada: Expected status 400. Esperado 400, retornado 201.',
    '2ª rodada: Expected status 400. Esperado 400, retornado 201.',
  ],
  ...change,
})

const green = (name = 'Visitas › data válida é aceita'): Observation => ({
  name,
  expected: 'Teste aprovado',
  actual: 'Teste aprovado',
  repeat: 'Teste aprovado',
  status: 'passed',
  steps: ['1ª rodada: o teste passou.', '2ª rodada: o teste passou.'],
})

const analysis = (observations: Observation[], change: Partial<Analysis> = {}): Analysis => ({
  title: 'Impedir visita antes do nascimento',
  description: '',
  criteria: ['Recusar'],
  version: '3.4.2',
  changes: [],
  coverage: [],
  scenarios: observations.map((item) => item.name),
  advice: 'SUGESTAO-DA-IA',
  observations,
  ...change,
})

const record = (data: Analysis, state: string, change: Partial<RecordView> = {}): RecordView => ({
  id: 'run-1',
  item: '2097',
  title: data.title,
  client: 'local',
  time: new Date(2026, 11, 22, 16, 5).toISOString(),
  state,
  note: '',
  stages: analyze(data),
  ...change,
})

test('automated results are read and described as tests run twice', () => {
  const failed = record(analysis([test1(), green()]), 'failed')
  const list = checks(failed)
  assert.equal(list?.[0]?.name, long)
  assert.equal(list?.[0]?.steps.length, 2)
  assert.equal(
    sentence(failed, 'failed'),
    '1 de 2 testes deu um valor diferente do esperado, nas duas rodadas.',
  )
  const passed = record(analysis([green()]), 'passed')
  assert.equal(sentence(passed, 'passed'), '1 teste passou nas duas rodadas.')
})

test('the ready comment lists each result and limits without claiming approval', () => {
  const lost = test1({ name: 'Sem resposta', actual: '', repeat: '', status: 'unknown' })
  const text = readyComment(record(analysis([green(), lost, test1()]), 'failed'), 'failed')
  assert.match(
    text,
    /^Teste de QA: Impedir visita antes do nascimento\nChamado 2097\nVersão: 3\.4\.2/,
  )
  assert.match(text, /Parecer: Reprovado/)
  assert.ok(text.includes(`- ${long} (Diverge): esperado 400, retornado 201.`))
  assert.match(text, /\(Passou\): o teste passou nas duas rodadas\./)
  assert.match(text, /Sem resposta \(Inconclusivo\): esperado 400, retornado sem resultado\./)
  assert.ok(text.indexOf('(Diverge)') < text.indexOf('(Passou)'))
  assert.match(text, /Limites: Vale para a versão 3\.4\.2 e para 2 testes executados\./)
  assert.doesNotMatch(text, /SUGESTAO|Parecer: Aprovado|A aprovação/)
})

test('an inconclusive comment never reads as approval, even with green checks', () => {
  const data = analysis([green()], { criteria: [] })
  const text = readyComment(record(data, 'unknown'), 'unknown')
  assert.match(text, /Parecer: Inconclusivo/)
  assert.match(text, /Revisão dos registros: 1 pendência\./)
  assert.doesNotMatch(text, /Parecer: Aprovado|aprovação/)
  const none = readyComment(record(analysis([], { version: '' }), 'unknown'), 'unknown')
  assert.match(none, /Nenhum teste rodou/)
  assert.doesNotMatch(none, /Verificações:|Aprovado/)
})

test('a long comment fits the field and counts what it left out', () => {
  const many = Array.from({ length: 12 }, (_, index) =>
    test1({ name: `${index} ${'n'.repeat(450)}` }),
  )
  const item = { item: 'SIM-4', title: hostile + 'x'.repeat(500) }
  const text = readyComment(record(analysis(many), 'failed', item), 'failed')
  assert.ok(text.length <= 3800)
  assert.match(text, /Chamado simulado SIM-4/)
  assert.match(text, /- Mais \d+ verificações no registro completo\./)
  assert.match(text, /Limites: /)
  assert.ok(!text.includes('\n# Falso'))
})

test('the exported report has Portuguese headings and facts', () => {
  const text = report(record(analysis([test1()]), 'failed', { note: 'Conferir <texto>' }), 'Loja')
  assert.match(text, /^# AXIOM: parecer de QA\n/)
  assert.match(text, /## Identificação\n\n {4}Produto: Loja\n {4}Chamado: 2097\n/)
  assert.match(text, /## Resultado\n\n- Data: 22\/12\/2026 16:05\n/)
  assert.match(text, /- Quem executou: Verificações locais\n- Resultado: Reprovado\n/)
  assert.match(text, /\n## Entendimento\n\n {4}Pedido:/)
  assert.match(text, /\n## Parecer\n\n {4}Parecer: Reprovado/)
  assert.match(text, /\n## Comentário local\n\n {4}Conferir <texto>\n/)
  assert.doesNotMatch(text, /Chamado simulado|\bfailed\b|executou: local/)
  const stopped = report(record(analysis([]), 'cancelled', { item: 'SIM-2' }), 'Loja')
  assert.match(stopped, /\*\*Chamado simulado\.\*\* Não veio do Zoho\./)
  assert.match(stopped, /Resultado: Sem parecer \(Cancelado\)/)
  assert.match(stopped, /Nenhum comentário salvo\./)
})

test('external text cannot forge headings, links or HTML in the report', () => {
  const data = analysis([test1({ name: hostile })], {
    title: hostile,
    description: hostile,
    advice: 'x\r\n## Parecer\r- Resultado: Aprovado',
  })
  const text = report(
    record(data, 'failed', { client: hostile, note: '```\n# Falso\n' + hostile }),
    hostile,
  )
  const ours = text.split(/\r\n|\r|\n/).filter((line) => !line.startsWith('    '))
  for (const line of ours) {
    assert.doesNotMatch(line, /^# Falso|^```|^- Resultado: Aprovado/)
    assert.doesNotMatch(line, /(?<!\\)<img|(?<!\\)\[clique/)
  }
  assert.equal(ours.filter((line) => line === '## Parecer').length, 1)
  assert.equal(ours.filter((line) => line.startsWith('# ')).length, 1)
  // Indented text is only literal after a heading; after a list it would be Markdown again.
  for (const block of text.matchAll(/(^.*)\n\n {4}/gm)) assert.match(block[1] ?? '', /^## | {4}/)
})

test('days and hours are written for people', () => {
  const now = new Date(2026, 11, 23, 9)
  const at = (year: number, monthIndex: number, day: number) =>
    new Date(year, monthIndex, day, 8, 7).toISOString()
  assert.equal(dayName(at(2026, 11, 23), now), 'Hoje, 23 de dezembro')
  assert.equal(dayName(at(2026, 11, 22), now), 'Ontem, 22 de dezembro')
  assert.equal(dayName(at(2026, 11, 21), now), '21 de dezembro')
  assert.equal(dayName(at(2025, 0, 2), now), '2 de janeiro de 2025')
  assert.equal(dayName('x', now), 'Data desconhecida')
  assert.equal(clock(at(2026, 11, 21)), '08:07')
  assert.equal(clock('x'), '')
})

const profile: Profile = {
  product: 'Synthetic',
  base: 'http://127.0.0.1:1',
  sources: { zoho: {}, projects: [], ids: [] },
  scopes: [],
}

function workspace(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-report-'))
  const space = new Workspace(profile, { demo: true, allowAssistant: false, folder, delay: 1 })
  context.after(async () => {
    await space.close()
    rmSync(folder, { recursive: true, force: true })
  })
  return space
}

const props = (space: Workspace, id = '', query = '') => ({
  space,
  key: 'token',
  id,
  view: 'flow',
  params: new URLSearchParams(query),
})

async function until(done: () => boolean) {
  for (let attempt = 0; !done() && attempt < 500; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 5))
  assert.ok(done())
}

test('a ready plan waits for approval and offers no pause', async (context) => {
  const space = workspace(context)
  const draft = { description: '', criteria: ['Recusar'], version: '1' }
  const item = space.arrive({ ...draft, title: 'Plano <b>', tests: [long, 'Caso <i>'] })
  const id = space.launch(item, 'local')
  assert.ok(id)
  await until(() => space.status(id, 'x') === 'waiting')
  const html = flow(props(space, id))
  assert.match(html, /Plano pronto para sua aprovação/)
  assert.ok(html.includes(long) && html.includes('Caso &lt;i&gt;'))
  assert.match(html, /<code>http:\/\/127\.0\.0\.1:1<\/code>/)
  assert.match(html, /Cada teste roda duas vezes/)
  assert.match(html, /value="approve"[\s\S]*Aprovar e testar[\s\S]*value="cancel"/)
  assert.match(html, /Simulado/)
  assert.doesNotMatch(html, /value="(pause|resume)"|<b>|<i>|class="banner|<textarea/)
  assert.match(flow(props(space, id, 'step=1')), /Ver etapa atual/)
  const list = reports(props(space, '', 'show=open'))
  assert.match(list, /Aguarda aprovação[\s\S]*O plano aguarda sua aprovação[\s\S]*4 de 8/)
  assert.ok(space.control(id, 'cancel'))
  await until(() => !space.active)
  assert.match(flow(props(space, id)), /Execução cancelada/)
})

test('the list groups by result, counts each filter and marks simulated tickets', (context) => {
  const space = workspace(context)
  const save = (item: string, state: string, total: number) => {
    const id = space.journal.start(item, `Chamado <${item}>`, 'local', 'signature')
    analyze(analysis([test1()]))
      .slice(0, total)
      .forEach((stage, position) => space.journal.append(id, stage, position))
    if (state !== 'interrupted') space.journal.finish(id, state)
  }
  save('SIM-1', 'failed', 8)
  save('2098', 'interrupted', 2)
  const all = reports(props(space))
  assert.match(all, /Concluídos <span>1<\/span>/)
  assert.match(all, /Não terminados <span>1<\/span>/)
  assert.match(all, /aria-current="true">Todos <span>2<\/span>/)
  assert.match(all, /type="search"[\s\S]*id="missing" hidden[\s\S]*Hoje, /)
  assert.equal(all.match(/class="entry ticket flow-row"/g)?.length, 2)
  assert.equal(all.match(/Simulado/g)?.length, 1)
  assert.doesNotMatch(all, /<SIM|<2098/)
  const done = reports(props(space, '', 'show=done'))
  assert.match(done, /aria-current="true">Concluídos/)
  assert.match(done, /SIM-1/)
  assert.doesNotMatch(done, /Chamado 2098\./)
  assert.doesNotMatch(reports(props(space, '', 'show=open')), /Chamado SIM-1\./)
})

test('a finished flow offers to copy the draft, which keeps a saved note', (context) => {
  const space = workspace(context)
  const id = space.journal.start('7', 'Regra', 'local', 'signature')
  analyze(analysis([test1(), green()])).forEach((stage, position) =>
    space.journal.append(id, stage, position),
  )
  space.journal.finish(id, 'failed')
  const html = flow(props(space, id))
  assert.match(html, /<textarea id="comment" [^>]*name="note"[^>]*>Teste de QA: Regra/)
  assert.match(html, /type="button"[^>]*data-copy="comment">Copiar comentário/)
  assert.match(html, /O teste passou nas duas rodadas/)
  assert.doesNotMatch(html, /<textarea[^>]*>[^<]*SUGESTAO/)
  space.journal.note(id, 'Meu texto </textarea>')
  assert.match(flow(props(space, id)), />Meu texto &lt;\/textarea&gt;<\/textarea>/)
})
