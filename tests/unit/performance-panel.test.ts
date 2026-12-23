import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { AchadosFile, Comparacao } from '../../src/contracts/performance.js'
import { loadModel, type ReportModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { buildResult } from '../../src/modules/performance/report/result.js'
import { renderSummary } from '../../src/modules/performance/report/summary.js'
import { speedText } from '../../src/modules/performance/report/words.js'
import {
  fictitiousFindings,
  fictitiousMission,
  recordScreens,
  withScreens,
} from '../support/performance-report.js'

function mission(t: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-panel-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return fictitiousMission(root)
}

async function modelOf(t: TestContext, change: (file: AchadosFile) => void = () => undefined) {
  const { loaded, findings } = mission(t)
  const file = fictitiousFindings()
  change(file)
  writeFileSync(findings, JSON.stringify(file))
  return loadModel(loaded, findings)
}

/** One view of the dashboard, from its opening tag to the next view. */
function view(panel: string, id: string): string {
  const start = panel.indexOf(`id="${id}">`)
  assert.ok(start >= 0, `view ${id} is missing`)
  const next = panel.indexOf('class="vista', start)
  return panel.slice(start, next < 0 ? undefined : next)
}

const headline = (model: ReportModel) => /<h1>([^<]*)<\/h1>/.exec(renderPanel(model))?.[1]

test('switches the views by CSS alone and only offers prints when there are some', async (t) => {
  const plain = renderPanel(await modelOf(t))
  for (const id of ['vista-geral', 'vista-analise', 'PERF-001', 'PERF-002', 'PERF-003'])
    assert.ok(view(plain, id))
  assert.doesNotMatch(plain, /<a href="#vista-prints"|id="vista-prints"/)
  assert.match(
    plain,
    /\.vista:target,\.vista:has\(:target\),main:not\(:has\(:target\)\)>#vista-geral/,
  )
  assert.match(plain, /@media print\{[^]*\.vista\{display:block/)
  assert.match(view(plain, 'PERF-001'), /href="chamados\/PERF-001\.pdf"[^]*PERF-001\.html[^]*\.md"/)
  assert.doesNotMatch(view(plain, 'PERF-002'), /href="chamados/)

  const { loaded, findings } = mission(t)
  writeFileSync(findings, JSON.stringify(withScreens(fictitiousFindings())))
  recordScreens(loaded.dir)
  const panel = renderPanel(await loadModel(loaded, findings))
  assert.match(panel, /<a href="#vista-prints">Prints<\/a>/)
  const prints = view(panel, 'vista-prints')
  assert.equal(prints.match(/<img src="data:image\/png;base64,/g)?.length, 3)
  assert.match(prints, /a espera caiu de 610 ms para 251 ms/)
  assert.match(prints, /A tela Pedidos chama esta API/)
  assert.doesNotMatch(panel, /<script|(?:src|href)="https?:/)
})

test('counts only proven improvements in the headline, in singular and plural', async (t) => {
  const model = await modelOf(t)
  assert.equal(headline(model), 'Uma das quatro APIs ficou mais rápida')
  const [first, second] = model.achados
  assert.ok(first && second)
  second.situacao = 'comprovado'
  assert.equal(headline(model), 'Duas das quatro APIs ficaram mais rápidas')
  const only = { ...model, achados: [first], sem_recomendacao: [] }
  assert.equal(headline(only), 'A API analisada ficou mais rápida')
  assert.equal(headline({ ...only, achados: [first, second] }), 'As duas APIs ficaram mais rápidas')
  first.situacao = 'inconclusivo'
  second.situacao = 'descartado'
  assert.equal(headline(model), 'Nenhuma das quatro APIs teve melhora comprovada')
  assert.equal(headline(only), 'A API analisada não teve melhora comprovada')
  const overview = view(renderPanel(model), 'vista-geral')
  assert.doesNotMatch(overview, /vezes mais|class="tempo ganho"/)
  assert.match(overview, /Inconclusivo, não permite concluir[^]*Mudança descartada/)
  assert.match(overview, /Hipótese, sem medição/)
})

test('says how much faster without overstating small or worse results', () => {
  assert.equal(speedText(162.6, 32.9, 'o'), '4,9 vezes mais rápido')
  assert.equal(speedText(92.3, 30.7, 'a'), '3 vezes mais rápida')
  assert.equal(speedText(120, 100, 'a'), '16,7% mais rápida')
  assert.equal(speedText(101, 100, 'a'), 'Sem diferença')
  assert.equal(speedText(100, 130, 'a'), '30% mais lenta')
  assert.equal(speedText(0, 10, 'a'), 'não medido')
})

test('shows the whole system only as measured, and as a gain only when proven', async (t) => {
  const without = await modelOf(t)
  assert.match(renderPanel(without), /no sistema inteiro, não foram medidas/)
  assert.equal(buildResult(without).conjunto, null)
  assert.doesNotMatch(renderSummary(without), /Sistema inteiro/)

  const proven = await modelOf(t, (file) => void (file.conjunto = 'listar-pedidos'))
  assert.match(
    view(renderPanel(proven), 'vista-geral'),
    /300 ms<[^]*class="ganho">120 ms<[^]*2,5 vezes mais rápido</,
  )
  assert.equal(buildResult(proven).conjunto?.id, 'listar-pedidos')
  assert.match(renderSummary(proven), /Sistema inteiro[^\n]*p95 300 ms para 120 ms/)

  const weak = await modelOf(t, (file) => {
    file.conjunto = 'buscar-produtos'
    file.achados = file.achados.filter((item) => item.id !== 'PERF-002')
  })
  const panel = renderPanel(weak)
  const overview = view(panel, 'vista-geral')
  assert.match(overview, /Sem ganho comprovado \(promissor\)/)
  assert.doesNotMatch(/class="numeros">[^]*?<\/section>/.exec(overview)?.[0] ?? '', /ganho">|vezes/)
  assert.match(view(panel, 'vista-analise'), /As mudanças juntas[^]*buscar-produtos/)
})

test('refuses a whole-system comparison that is missing, unsafe or altered', async (t) => {
  await assert.rejects(
    modelOf(t, (file) => void (file.conjunto = 'nada')),
    /conjunto: a comparação "nada" não existe em comparacoes\//,
  )
  await assert.rejects(
    modelOf(t, (file) => void (file.conjunto = '../achados')),
    /"conjunto" só aceita letras/,
  )
  const { loaded, findings } = mission(t)
  const stored = path.join(loaded.dir, 'comparacoes/buscar-produtos.json')
  const forged = JSON.parse(readFileSync(stored, 'utf8')) as Comparacao
  forged.resumo.alterada_ms = 1
  writeFileSync(stored, JSON.stringify(forged))
  const file = fictitiousFindings()
  file.achados = file.achados.filter((item) => item.id !== 'PERF-002')
  writeFileSync(findings, JSON.stringify({ ...file, conjunto: 'buscar-produtos' }))
  await assert.rejects(loadModel(loaded, findings), /buscar-produtos.*"resumo\.alterada_ms"/)
})

test('reads the current time of a kept API only from a round of the current code', async (t) => {
  const kept = (round: string) => (file: AchadosFile) => {
    const item = file.sem_recomendacao[0]
    if (!item) return
    item.nome = 'Abrir um pedido'
    item.evidencias = [`rodadas/listar-pedidos-p1-${round}/rodada.json`]
  }
  const current = await modelOf(t, kept('original'))
  assert.equal(buildResult(current).sem_recomendacao[0]?.p95AtualMs, 300)
  assert.match(
    view(renderPanel(current), 'vista-geral'),
    /Abrir um pedido<\/span><\/th><td class="num"><span class="tempo suave">300 ms/,
  )
  const changed = await modelOf(t, kept('alterada'))
  assert.equal(changed.sem_recomendacao[0]?.p95AtualMs, null)
  assert.match(view(renderPanel(changed), 'vista-geral'), /Abrir um pedido[^]*?não medido/)
})

test('groups equal points to check and lists what asks for attention first', async (t) => {
  const model = await modelOf(t, (file) => {
    const [first, second] = file.achados
    if (first) first.nome = 'Lista de pedidos'
    if (second) second.nome = 'Busca de produtos'
  })
  const analysis = view(renderPanel(model), 'vista-analise')
  const check = analysis.slice(analysis.indexOf('O que o dev precisa conferir'))
  assert.equal(check.match(/Tela que mostra a lista/g)?.length, 1)
  assert.match(check, /Lista de pedidos, Busca de produtos e POST \/orders\/\{id\}\/submit/)
  assert.doesNotMatch(check, /Outras listagens/)
  assert.match(check, /Nos outros riscos analisados, nada foi encontrado/)
  const detail = view(renderPanel(model), 'PERF-001')
  assert.match(detail, /2 pontos pedem atenção[^]*Pode afetar[^]*Não testado[^]*Nada encontrado/)
  assert.match(detail, /Prova: src\/PedidoService\.java:6/)
  assert.match(detail, /<details><summary>Tempo de cada rodada/)
})

test('escapes the names written by the agent', async (t) => {
  const model = await modelOf(t, (file) => {
    const [first] = file.achados
    if (first) first.nome = '<img src=x onerror=alert(1)>'
    const [kept] = file.sem_recomendacao
    if (kept) kept.nome = '<script>alert(2)</script>'
  })
  const panel = renderPanel(model)
  assert.doesNotMatch(panel, /<img src=x|<script/)
  assert.match(panel, /&lt;img src=x onerror=alert\(1\)&gt;/)
})

test('refuses a number typed into a name', async (t) => {
  await assert.rejects(
    modelOf(t, (file) => {
      const [first] = file.achados
      if (first) first.nome = 'Pedidos em 3 ms'
    }),
    /PERF-001\.nome: medida "3 ms"/,
  )
})
