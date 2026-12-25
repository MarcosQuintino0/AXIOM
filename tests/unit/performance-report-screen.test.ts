import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { AchadosFile } from '../../src/contracts/performance.js'
import type { ComparacaoDeTela } from '../../src/contracts/screen-compare.js'
import { renderReports, ticketBlocks } from '../../src/modules/performance/report/index.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { buildResult } from '../../src/modules/performance/report/result.js'
import { measureRows, relevantRows } from '../../src/modules/performance/report/screen-words.js'
import { renderSummary } from '../../src/modules/performance/report/summary.js'
import { renderMarkdown } from '../../src/modules/performance/report/ticket-markdown.js'
import {
  fictitiousFindings,
  fictitiousMission,
  recordScreens,
  withScreens,
} from '../support/performance-report.js'
import {
  recordComparison,
  screenFinding,
  screenMission,
  type ScreenSetup,
} from '../support/performance-screen-report.js'

function temporary(t: TestContext): string {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-screen-report-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function fixture(t: TestContext, setup: ScreenSetup = {}, findings = [screenFinding()]) {
  const built = screenMission(temporary(t), findings)
  recordComparison(built.loaded.dir, setup)
  return { ...built, load: () => loadModel(built.loaded, built.findings) }
}

const tickets = async (load: ReturnType<typeof fixture>['load']) =>
  ticketBlocks(await load()).map(([id, blocks]) => [id, renderMarkdown(blocks)] as const)

test('writes one short ticket with every number taken from the evidence', async (t) => {
  const { load } = fixture(t)
  const [[id, markdown] = ['', '']] = await tickets(load)
  assert.equal(id, 'PERF-009')
  assert.match(markdown, /^# \\\[Performance\\\] Abrir o extrato leva 4,6 s$/m)
  assert.match(
    markdown,
    /Na primeira visita, o tempo até os dados aparecerem ficou \*\*47,8% menor\*\*, de 4,6 s para 2,4 s/,
  )
  assert.match(markdown, /\| Dados prontos, ao voltar \| 4,6 s \| 2,4 s \| 47,8% menor \|/)
  assert.match(markdown, /abrir a tela, trocar cliente e extrato com erro/)
  assert.match(markdown, /\(`a\.ts:1`\)[^]*```diff\n[^]*\+fast\(\)/)
  assert.deepEqual(
    [...markdown.matchAll(/^## (.+)$/gm)].map((match) => match[1]),
    ['Resumo', 'Resultado', 'Sugestão de solução', 'Riscos'],
  )
  assert.doesNotMatch(markdown, /LCP|TBT|CLS|p95|Como conferir|Conteúdo principal|Tamanho/)
})

test('writes the ticket, the dashboard and the summary of a screen-only mission', async (t) => {
  const { loaded, findings } = fixture(t)
  const files = await renderReports(loaded, findings)
  assert.equal(files.chamados.length, 1)
  const panel = readFileSync(files.painel, 'utf8')
  assert.match(panel, /href="#vista-tela">Tela</)
  assert.doesNotMatch(panel, /<a href="#vista-geral"|<script/)
  assert.match(panel, /class="vista padrao" id="vista-tela"/)
  assert.match(panel, /Esperando o servidor[^]*Cada repetição[^]*A tela continua funcionando/)
  assert.match(readFileSync(files.resumo, 'utf8'), /## Telas[^]*PERF-009/)
  assert.match(readFileSync(files.resultado, 'utf8'), /"achados_de_tela"/)
})

const tampered: [string, (comparison: ComparacaoDeTela) => void, RegExp][] = [
  ['the summary', (found) => (found.resumo.alterada = 100), /"resumo" não é/],
  ['a measure', (found) => (found.medidas.retorno.tela_travada_ms!.alterada = 1), /"medidas"/],
  ['the verdict', (found) => (found.veredito.motivos = ['ótimo']), /"veredito"/],
  [
    'a round',
    (found) => (found.pares[0]!.alterada.medidas.primeira.dados_prontos_ms = 9),
    /rodada par-1-alterada/,
  ],
  ['a left out pair', (found) => found.pares.pop(), /deixou de fora a rodada gravada par-5/],
  ['the diff hash', (found) => (found.mudanca.sha256 = 'abc'), /"mudanca.sha256" não confere/],
  ['another mission', (found) => (found.alterada = 'outra'), /de outra missão/],
]

for (const [name, change, message] of tampered)
  test(`refuses a comparison with a changed ${name}`, async (t) => {
    const { load } = fixture(t, { change })
    await assert.rejects(load, message)
  })

test('refuses a comparison that did not finish or predates the reading check', async (t) => {
  const { load, loaded } = fixture(t)
  const file = path.join(loaded.dir, 'comparacoes-de-tela/c1/andamento.json')
  const progress = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  writeFileSync(file, JSON.stringify({ ...progress, completo: false }))
  await assert.rejects(load, /não foi até o fim/)
  const outdated = fixture(t, {
    change: (found) =>
      delete (found.comportamento as Partial<ComparacaoDeTela['comportamento'] & object>)
        .leitura_confiavel,
  })
  await assert.rejects(outdated.load, /sem a conferência de leitura/)
})

const withheld: [string, ScreenSetup, RegExp][] = [
  [
    'an unreliable reading',
    { behaviour: { leitura_confiavel: false, problemas: ['a tela muda sozinha'] } },
    /não foi confiável/,
  ],
  ['a gain below ten percent', { after: 4400 }, /ganho foi pequeno/],
]

for (const [name, setup, reason] of withheld)
  test(`gives no ticket for ${name} and lists the attempt with the reason`, async (t) => {
    const { load } = fixture(t, setup)
    const model = await load()
    assert.deepEqual(ticketBlocks(model), [])
    assert.match(renderPanel(model), /Tentativas que não viraram chamado/)
    assert.match(renderSummary(model), reason)
  })

test('lists an untrustworthy comparison nobody cites without any of its numbers', async (t) => {
  const { load, loaded } = fixture(t)
  recordComparison(loaded.dir, { id: 'c2', change: (found) => (found.resumo.alterada = 7) })
  const model = await load()
  assert.deepEqual(
    model.telas?.tentativas.map(({ id, situacao }) => [id, situacao]),
    [['c2', null]],
  )
  assert.match(renderSummary(model), /somar o saldo uma vez \(Extrato\) · Não conferida/)
  assert.ok(JSON.stringify(buildResult(model)).includes('"tentativas_de_tela"'))
})

test('refuses numbers and acronyms written by hand in a screen finding', async (t) => {
  const numbers = fixture(t, {}, [screenFinding({ explicacao: 'Leva 4 s para abrir.' })])
  await assert.rejects(numbers.load, /não escreva tempos/)
  const acronym = fixture(t, {}, [screenFinding({ explicacao: 'O LCP é alto.' })])
  await assert.rejects(acronym.load, /sem siglas/)
})

test('tells a secondary measure as larger or smaller only when the comparison confirmed it', async (t) => {
  const { load } = fixture(t)
  const model = await load()
  const comparison = structuredClone(model.telas!.achados[0]!.evidence.comparison)
  const line = (original: number, alterada: number) => ({
    original,
    alterada,
    ganho_percentual: null,
    oscilacao: 50,
  })
  comparison.medidas.retorno.conteudo_principal_ms = line(400, 100)
  comparison.medidas.primeira.conteudo_principal_ms = {
    ...line(400, 200),
    ...{ confirmada: true },
  }
  comparison.medidas.primeira.tela_travada_ms = { ...line(400, 420), ...{ confirmada: false } }
  const found = () =>
    relevantRows(comparison)
      .filter((row) => row.nome !== 'Dados prontos' && row.visita === 'primeira')
      .map((row) => [row.nome, row.visita, row.difference])
  assert.deepEqual(found(), [['Conteúdo principal apareceu', 'primeira', '50% menor']])
  const unsure = measureRows(comparison).filter((row) => row.tone === 'igual')
  assert.ok(unsure.some((row) => row.difference === 'não confirmado: pode ter sido sorte'))
  assert.ok(unsure.every((row) => !/menor|maior/.test(row.difference)))
})

test('escapes text from the findings in the dashboard and in the ticket', async (t) => {
  const { load } = fixture(t, {}, [screenFinding({ tela: '<img src=x onerror=1>' })])
  const model = await load()
  assert.doesNotMatch(renderPanel(model), /<img src=x/)
  assert.doesNotMatch((await tickets(load))[0]![1], /<img src=x/)
})

function joined(t: TestContext, change: Parameters<typeof screenFinding>[0]) {
  const built = fictitiousMission(temporary(t))
  const api = withScreens(fictitiousFindings()) as AchadosFile
  const source = path.join(built.loaded.sources[0]!, 'a.ts')
  writeFileSync(source, 'slow()\n')
  const file = { ...api, achados_de_tela: [screenFinding(change)] }
  writeFileSync(built.findings, JSON.stringify(file))
  recordScreens(built.loaded.dir)
  recordComparison(built.loaded.dir)
  const mission = { ...built.loaded.mission, frontend: { versoes: { original: {}, linear: {} } } }
  return {
    api: api.achados[0]!.id,
    load: () => loadModel({ ...built.loaded, mission }, built.findings),
  }
}

test('links the two sides with the publication order, seen from each ticket', async (t) => {
  const first = fictitiousFindings().achados[0]!.id
  const { load } = joined(t, { relacionados: [{ achado: first, ordem: 'antes' }] })
  const found = new Map(await tickets(load))
  assert.match(
    found.get('PERF-009')!,
    new RegExp(`\\[${first}\\]\\(${first}\\.md\\)[^\\n]*publique esse antes deste`),
  )
  assert.match(found.get(first)!, /\[PERF-009\]\(PERF-009\.md\)[^\n]*publique esse depois deste/)
  const panel = renderPanel(await load())
  assert.match(panel, />API<\/a>[^]*>Análise da API<\/a>[^]*>Tela<\/a>/)
})

test('refuses a related finding without a ticket', async (t) => {
  const { load } = joined(t, { relacionados: [{ achado: 'PERF-404', ordem: 'antes' }] })
  await assert.rejects(load, /não tem outro chamado/)
})

const one = { total: 1, together: false }

test('keeps the ticket of fewer calls and tells both counts', async (t) => {
  const calls = { original: { total: 2, together: false }, alterada: one }
  const { load } = fixture(t, { calls, behaviour: { chamadas_mudaram: true } })
  const [[, markdown] = ['', '']] = await tickets(load)
  assert.match(markdown, /A tela passou a fazer 1 chamada ao servidor em vez de 2\./)
  assert.match(markdown, /Nenhum ponto em aberto/)
})

test('asks the developer about more calls when there is no load test', async (t) => {
  const calls = { original: one, alterada: { total: 4, together: true } }
  const { load } = fixture(t, { calls, behaviour: { chamadas_mudaram: true } })
  const [[, markdown] = ['', '']] = await tickets(load)
  const asked = markdown.slice(markdown.indexOf('Dev precisa avaliar'))
  assert.match(asked, /não tem teste de carga/)
  assert.match(renderPanel(await load()), /não tem teste de carga/)
  assert.match(asked, /A tela passa a fazer 4 chamadas ao servidor, antes era 1\./)
  assert.match(asked, /A tela passa a fazer 4 chamadas ao mesmo tempo, antes era 1\./)
})

test('the same calls side by side become a ticket that tells how many run together', async (t) => {
  const calls = { original: { total: 4, together: false }, alterada: { total: 4, together: true } }
  const built = fixture(t, { calls, behaviour: { chamadas_mudaram: true } })
  const limites = { erro_maximo_percentual: 1 } as NonNullable<typeof built.loaded.mission.limites>
  const loaded = { ...built.loaded, mission: { ...built.loaded.mission, limites } }
  const text = JSON.stringify(ticketBlocks(await loadModel(loaded, built.findings)))
  assert.match(
    text,
    /Dev precisa avaliar[^]*A tela passa a fazer 4 chamadas ao mesmo tempo, antes era 1\./,
  )
})

test('waits for the joint comparison when the mission has load tests', async (t) => {
  const calls = { original: one, alterada: { total: 2, together: false } }
  const built = fixture(t, { calls, behaviour: { chamadas_mudaram: true } })
  const limites = { erro_maximo_percentual: 1 } as NonNullable<typeof built.loaded.mission.limites>
  const loaded = { ...built.loaded, mission: { ...built.loaded.mission, limites } }
  const model = await loadModel(loaded, built.findings)
  assert.deepEqual(ticketBlocks(model), [])
  assert.match(renderSummary(model), /compare a API \(k6\)/)
})

test('writes the pictures of before and after with the ticket and the dashboard', async (t) => {
  const imagens = { antes: 'prints/antes.png', depois: 'prints/depois.png' }
  const { loaded, findings } = fixture(t, {}, [screenFinding({ imagens })])
  mkdirSync(path.join(loaded.dir, 'prints'))
  writeFileSync(path.join(loaded.dir, imagens.antes), 'before')
  writeFileSync(path.join(loaded.dir, imagens.depois), 'after')
  const files = await renderReports(loaded, findings)
  const folder = path.dirname(files.chamados[0]!)
  const markdown = readFileSync(files.chamados[0]!, 'utf8')
  assert.match(
    markdown,
    /## Resumo[^]*\(imagens\/PERF-009-antes\.png\)[^]*## Resultado[^]*-depois\.png/,
  )
  assert.equal(readFileSync(path.join(folder, 'imagens/PERF-009-antes.png'), 'utf8'), 'before')
  const panel = readFileSync(files.painel, 'utf8')
  assert.match(panel, /href="#vista-prints">Prints<[^]*id="vista-prints"[^]*data:image\/png/)
})

test('refuses a picture that is not in the evidence folder', async (t) => {
  const imagens = { antes: '../fora.png', depois: 'nada.png' }
  const { load } = fixture(t, {}, [screenFinding({ imagens })])
  await assert.rejects(load, /não é uma imagem dentro da pasta/)
})

test('folds an interrupted run that was repeated, and keeps IDs closed', async (t) => {
  const { load, loaded } = fixture(t)
  recordComparison(loaded.dir, { id: 'c0' })
  const progress = path.join(loaded.dir, 'comparacoes-de-tela/c0/andamento.json')
  writeFileSync(progress, JSON.stringify({ completo: false }))
  // The date inside the file decides: a copied folder has new file dates.
  const file = path.join(loaded.dir, 'comparacoes-de-tela/c0.json')
  const older = readFileSync(file, 'utf8').replaceAll('2026-01-01T00', '2020-01-01T00')
  writeFileSync(file, older)
  const model = await load()
  assert.deepEqual(
    model.telas?.tentativas.map(({ id, repetida }) => [id, repetida]),
    [['c0', true]],
  )
  const panel = renderPanel(model)
  assert.match(panel, /Testes interrompidos que foram repetidos depois/)
  assert.doesNotMatch(panel, /<table[^>]*aria-label="Tentativas/)
})

test('a large drop within the noise is told with its size, never as a gain', async (t) => {
  const { load } = fixture(t)
  const model = await load()
  const comparison = structuredClone(model.telas!.achados[0]!.evidence.comparison)
  const line = (alterada: number) => ({
    original: 3700,
    alterada,
    ganho_percentual: null,
    oscilacao: 3000,
  })
  comparison.medidas.primeira.dados_prontos_ms = line(1100)
  comparison.medidas.retorno.dados_prontos_ms = line(3500)
  const rows = measureRows(comparison).filter((row) => row.nome === 'Dados prontos')
  assert.deepEqual(
    rows.map((row) => [row.tone, row.difference]),
    [
      ['igual', '70,3% menor, não confirmado: a medição oscilou muito'],
      ['igual', 'sem mudança relevante'],
    ],
  )
})
