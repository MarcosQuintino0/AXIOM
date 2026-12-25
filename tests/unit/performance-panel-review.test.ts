import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { AchadosFile, Comparacao } from '../../src/contracts/performance.js'
import { nameWarnings } from '../../src/modules/performance/report/index.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { renderSummary } from '../../src/modules/performance/report/summary.js'
import { buildTicket } from '../../src/modules/performance/report/ticket.js'
import { renderMarkdown } from '../../src/modules/performance/report/ticket-markdown.js'
import { speedText } from '../../src/modules/performance/report/words.js'
import {
  diffOf,
  fictitiousFindings,
  fictitiousMeasured,
  fictitiousMission,
  type Measured,
  recordComparison,
} from '../support/performance-report.js'

function mission(t: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-review-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return fictitiousMission(root)
}

const [orders, products] = fictitiousMeasured as [Measured, Measured]
const ordersFile = 'PurchaseOrder.java'
const productsFile = 'ProductRepository.java'
const quick = [150, 140, 160, 145, 155]

interface Joint {
  products?: Partial<Measured>
  whole?: Partial<Measured>
  orders?: Partial<Measured>
  change?: (file: AchadosFile) => void
}

/** Two proven changes and one comparison with both applied. */
function joint(t: TestContext, options: Joint = {}) {
  const { loaded, findings } = mission(t)
  recordComparison(loaded.dir, {
    ...orders,
    diff: diffOf([ordersFile]),
    ...options.orders,
  })
  recordComparison(loaded.dir, {
    ...products,
    after: quick,
    diff: diffOf([], [productsFile]),
    ...options.products,
  })
  recordComparison(loaded.dir, {
    ...orders,
    id: 'mudancas-juntas',
    diff: diffOf([ordersFile], [productsFile]),
    ...options.whole,
  })
  const file: AchadosFile = { ...fictitiousFindings(), conjunto: 'mudancas-juntas' }
  options.change?.(file)
  writeFileSync(findings, JSON.stringify(file))
  return { loaded, findings, model: () => loadModel(loaded, findings) }
}

function view(panel: string, id: string): string {
  const start = panel.indexOf(`id="${id}">`)
  assert.ok(start >= 0, `view ${id} is missing`)
  const next = panel.indexOf('class="vista', start)
  return panel.slice(start, next < 0 ? undefined : next)
}

const headline = (panel: string) => /<h1>([^<]*)<\/h1>/.exec(panel)?.[1]

test('accepts the whole system of two proven changes and says only what was checked', async (t) => {
  const panel = renderPanel(await joint(t).model())
  const overview = view(panel, 'vista-geral')
  assert.match(
    overview,
    /As mudanças juntas, na mesma comparação\. A chamada típica foi de 150 ms para 60 ms\./,
  )
  assert.match(overview, /2,5 vezes mais rápido/)
  assert.doesNotMatch(panel, /Várias APIs/)
})

test('refuses a whole system that is not the sum of the proven changes', async (t) => {
  await assert.rejects(
    joint(t, { change: (file) => void (file.conjunto = 'listar-pedidos') }).model(),
    /conjunto: "listar-pedidos" já é a comparação do achado PERF-001/,
  )
  await assert.rejects(
    joint(t, { whole: { base: 'outra' } }).model(),
    /conjunto: parte da versão "outra" e os achados partem de "original"/,
  )
  await assert.rejects(
    joint(t, { whole: { diff: diffOf([ordersFile]) } }).model(),
    /conjunto: .*não traz todas as mudanças comprovadas em ProductRepository\.java/,
  )
  await assert.rejects(
    joint(t, { products: { after: [270, 268, 290, 262, 281] } }).model(),
    /conjunto: só há 1 mudança comprovada/,
  )
})

test('two proven changes in one file must both be in the whole system', async (t) => {
  const patch = (...added: string[]) =>
    ['--- a/Service.java', '+++ b/Service.java', '@@ -1 +1 @@', ...added, ''].join('\n')
  const both = {
    orders: { diff: patch('+lote') },
    products: { after: quick, diff: patch('+indice') },
  }
  await assert.rejects(
    joint(t, { ...both, whole: { diff: patch('+lote') } }).model(),
    /conjunto: .*não traz todas as mudanças comprovadas em Service\.java/,
  )
  await joint(t, { ...both, whole: { diff: patch('+lote', '+indice') } }).model()
})

test('a p95 that barely moved is not called faster when p99 decided', async (t) => {
  const barely = { p95: { before: [180, 180, 180, 180, 180], after: [179, 179, 179, 179, 179] } }
  const model = await joint(t, { orders: barely, whole: barely }).model()
  assert.match(headline(renderPanel(model)) ?? '', /têm melhoria comprovada/)
  assert.match(
    renderSummary(model),
    /, ganho comprovado nas chamadas mais lentas[^\n]*No p95 a melhora foi só de 0,56%/,
  )
})

test('the whole system tells which API was measured', async (t) => {
  const model = await joint(t).model()
  const { api } = model.conjunto!
  assert.ok(renderSummary(model).includes(`com as mudanças juntas, no teste de ${api}:**`))
  assert.match(
    view(renderPanel(model), 'vista-geral'),
    /A chamada típica foi de[^<]* Medido no teste de [^<]+\./,
  )
})

test('refuses a whole system without a recorded diff to check', async (t) => {
  const { loaded, model } = joint(t)
  const file = path.join(loaded.dir, 'comparacoes/mudancas-juntas.json')
  const stored = JSON.parse(readFileSync(file, 'utf8')) as Comparacao
  delete stored.mudanca
  writeFileSync(file, JSON.stringify(stored))
  await assert.rejects(model(), /conjunto: .*sem \.diff gravado.*comparar/)
})

test('omits the whole system with one proven change and reports it missing with two', async (t) => {
  const { loaded, findings } = mission(t)
  const alone = renderPanel(await loadModel(loaded, findings))
  assert.doesNotMatch(view(alone, 'vista-geral'), /Sistema inteiro/)
  const two = joint(t, { change: (file) => void delete file.conjunto })
  assert.match(
    view(renderPanel(await two.model()), 'vista-geral'),
    /Sistema inteiro[^]*não foram medidas/,
  )
})

const slowerP95 = { p95: { before: [300, 300, 300, 300, 300], after: [330, 330, 330, 330, 330] } }

test('tells where a p99 gain is without hiding that the p95 got worse', async (t) => {
  const model = await joint(t, { orders: slowerP95, whole: slowerP95 }).model()
  const panel = renderPanel(model)
  assert.equal(headline(panel), 'Duas das quatro APIs têm melhoria comprovada')
  const overview = view(panel, 'vista-geral')
  const told =
    /Ganho comprovado nas chamadas mais lentas \(p99\): de 500 ms para 200 ms\. No p95 piorou/g
  assert.equal(overview.match(told)?.length, 2)
  assert.doesNotMatch(overview, /class="tempo ganho">330 ms|class="ganho">330 ms/)
  assert.match(
    renderSummary(model),
    /Sistema inteiro[^\n]*p99\): de 500 ms para 200 ms\. No p95 piorou/,
  )
  const proven = model.achados.find((finding) => finding.chamado && finding.comparacao)!
  assert.match(
    renderMarkdown(buildTicket(proven, proven.comparacao!)),
    /No p95 piorou: de 300 ms para 330 ms/,
  )
})

test('uses a percentage below one and a half times, also for a worse time', () => {
  assert.equal(speedText(100, 104, 'a'), '4% mais lenta')
  assert.equal(speedText(104, 100, 'a'), '3,85% mais rápida')
  assert.equal(speedText(100, 100.001, 'a'), 'Sem diferença')
})

test('keeps the ids of the views apart from any finding id', async (t) => {
  const { loaded, findings } = mission(t)
  const file = fictitiousFindings()
  const [first, second] = file.achados
  assert.ok(first && second)
  first.id = 'vista-geral'
  second.id = 'vista-analise'
  writeFileSync(findings, JSON.stringify(file))
  const panel = renderPanel(await loadModel(loaded, findings))
  const ids = [...panel.matchAll(/ id="([^"]*)"/g)].map(([, id]) => id)
  assert.equal(new Set(ids).size, ids.length)
  assert.match(panel, /href="#achado-vista-geral"/)
  assert.match(panel, /href="chamados\/vista-geral\.md"/)
})

test('explains the measures first and names each state the same way', async (t) => {
  const { loaded, findings } = mission(t)
  recordComparison(loaded.dir, { ...orders, id: 'indice-cliente' })
  recordComparison(loaded.dir, { ...orders, id: 'quebrada' })
  const broken = path.join(loaded.dir, 'comparacoes/quebrada.json')
  writeFileSync(broken, readFileSync(broken, 'utf8').replace('"respostas":1200', '"respostas":1'))
  const model = await loadModel(loaded, findings)
  const analysis = view(renderPanel(model), 'vista-analise')
  assert.ok(
    analysis.indexOf('p95 e p99') < analysis.indexOf('aria-label="Testes de antes e depois"'),
  )
  assert.match(analysis, /Ganho comprovado/)
  assert.doesNotMatch(analysis, /Aprovado/)
  assert.match(analysis, /Teste indice-cliente/)
  assert.match(analysis, /comparar de novo ou apague comparacoes\/quebrada\.json[^]*Não conferida/)
  assert.match(
    nameWarnings(model).join(' '),
    /Sem "nome" em PERF-001, PERF-002, PERF-003, GET \/orders\/\{id\}/,
  )
})

test('compares the removed lines when two proven changes touch the same file', async (t) => {
  const removing = (...lines: string[]) =>
    ['--- a/Servico.java', '+++ b/Servico.java', '@@ -1 +0,0 @@', ...lines, ''].join('\n')
  const changes = {
    orders: { diff: removing('-primeira linha') },
    products: { diff: removing('-segunda linha') },
  }
  const both = { diff: removing('-primeira linha', '-segunda linha') }
  await joint(t, { ...changes, whole: both }).model()
  await assert.rejects(
    joint(t, { ...changes, whole: { diff: removing('-primeira linha') } }).model(),
    /Servico\.java.*unidas à mão na mesma linha, tire "conjunto"/,
  )
})
