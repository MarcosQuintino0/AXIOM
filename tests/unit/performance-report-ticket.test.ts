import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { Browser, LaunchOptions } from 'playwright'

import type { AchadosFile, Comparacao, Tela } from '../../src/contracts/performance.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { launchBrowser } from '../../src/modules/performance/report/pdf.js'
import { buildResult } from '../../src/modules/performance/report/result.js'
import { renderSummary } from '../../src/modules/performance/report/summary.js'
import { buildTicket, ticketPictures } from '../../src/modules/performance/report/ticket.js'
import { slug } from '../../src/modules/performance/report/ticket-blocks.js'
import { renderHtml } from '../../src/modules/performance/report/ticket-html.js'
import { renderMarkdown } from '../../src/modules/performance/report/ticket-markdown.js'
import {
  fictitiousFindings,
  fictitiousMission,
  fictitiousUse,
  recordScreen,
  recordScreens,
  withScreens,
} from '../support/performance-report.js'

function mission(t: TestContext, change: (file: AchadosFile) => void = () => undefined) {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-ticket-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const built = fictitiousMission(root)
  const file = withScreens(fictitiousFindings())
  change(file)
  writeFileSync(built.findings, JSON.stringify(file))
  recordScreens(built.loaded.dir)
  return { ...built, load: () => loadModel(built.loaded, built.findings) }
}

async function ticket(load: ReturnType<typeof mission>['load']) {
  const model = await load()
  const finding = model.achados[0]
  assert.ok(finding?.comparacao)
  const blocks = buildTicket(model, finding, finding.comparacao)
  return {
    model,
    finding,
    blocks,
    html: renderHtml('PERF-001', blocks),
    markdown: renderMarkdown(blocks),
  }
}

function editScreen(folder: string, id: string, change: (screen: Tela) => void): void {
  const file = path.join(folder, `telas/${id}/tela.json`)
  const screen = JSON.parse(readFileSync(file, 'utf8')) as Tela
  change(screen)
  writeFileSync(file, JSON.stringify(screen))
}

test('tells the whole story in the agreed order, without codes or a chart', async (t) => {
  const { load } = mission(t)
  const { html, markdown } = await ticket(load)
  const headings = [...markdown.matchAll(/^## (.+)$/gm)].map((match) => match[1])
  assert.deepEqual(headings, [
    'Resumo',
    'Resultado',
    'Sugestão de solução',
    'Riscos levantados (pendente da avaliação do dev)',
    'Como conferir',
    'Provas',
    'Sobre o teste',
  ])
  for (const text of [html, markdown]) {
    assert.doesNotMatch(text, /\[E\d+\]|<svg|ganho mínimo aceito|Execução registrada/)
    assert.match(
      text,
      /Neste teste, feito em uma cópia do sistema, ela respondeu em até 500 ms em 99 de cada 100 chamadas \(p99\)/,
    )
    assert.match(text, /o navegador esperou 610 ms por esta API \(mediana de 3 visitas\)/)
    assert.match(text, /o tempo desta API foi de 610 ms para 251 ms/)
    assert.match(text, /Falta confirmar no RLS depois que a mudança for publicada lá\./)
    assert.match(text, /60% mais rápida/)
    assert.ok(text.includes(fictitiousUse))
    assert.match(text, /Por que fica mais rápido/)
    assert.match(text, /Procuramos e não encontramos impacto/)
    assert.match(text, /ver Prova 2: respostas iguais/)
  }
})

test('every internal link of both files reaches a heading', async (t) => {
  const { load } = mission(t)
  const { html, markdown } = await ticket(load)
  const anchors = new Set(
    [...markdown.matchAll(/^#{1,3} (.+)$/gm)].map((match) =>
      slug((match[1] ?? '').replaceAll('\\', '')),
    ),
  )
  const links = [...markdown.matchAll(/\]\(#([^)]+)\)/g)].map((match) => match[1] ?? '')
  assert.ok(links.length > 5)
  for (const link of links) {
    assert.ok(anchors.has(link), link)
    assert.ok(html.includes(`id="${link}"`), link)
  }
})

test('confirms in the shared environment when both moments were recorded', async (t) => {
  const { loaded, load } = mission(t, (file) => {
    const screens = file.achados[0]?.telas
    if (screens) screens.ambiente_depois = 'pedidos-rls-depois'
  })
  recordScreen(loaded.dir, {
    id: 'pedidos-rls-depois',
    local: false,
    version: null,
    environment: 'RLS',
    times: [410, 420, 400],
  })
  editScreen(loaded.dir, 'pedidos-rls-depois', (screen) => {
    screen.inicio = '2026-01-20T13:00:00Z'
  })
  const { markdown, model } = await ticket(load)
  assert.match(markdown, /a tela esperava 905 ms antes e 410 ms depois da publicação/)
  assert.doesNotMatch(markdown, /Falta confirmar/)
  assert.match(renderSummary(model), /\[PERF-001\]\(chamados\/PERF-001\.md\)/)
  const entry = buildResult(model).achados[0]
  assert.equal(entry?.chamadoMarkdown, 'chamados/PERF-001.md')
  assert.equal(entry?.telas.length, 4)
  assert.ok(model.achados[0]?.telas.antes?.rede.dados.startsWith('data:image/png;base64,'))
})

test('references each image by a relative path that the pictures provide', async (t) => {
  const { load } = mission(t)
  const { blocks, markdown } = await ticket(load)
  const referenced = [...markdown.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1])
  assert.deepEqual(
    referenced,
    ticketPictures(blocks).map((picture) => picture.arquivo),
  )
  assert.ok(referenced.includes('imagens/PERF-001-ambiente-antes-rede.png'))
  assert.equal(referenced.length, 5)
})

test('keeps external text inert and masks secrets in the Markdown', async (t) => {
  const { load } = mission(t, (file) => {
    const first = file.achados[0]
    const risk = first?.riscos[0]
    if (first) first.titulo = '<img src=x> | [clique](http://x.test) token=supersecreto123'
    if (risk) risk.alvo = 'a | b **c**'
  })
  const { markdown, html } = await ticket(load)
  assert.doesNotMatch(markdown, /supersecreto123|<img|(?<!\\)\[clique/)
  assert.doesNotMatch(html, /<img src=x|supersecreto123/)
  assert.ok(markdown.includes('a \\| b \\*\\*c\\*\\*'))
})

test('a finding without screens says so and keeps working', async (t) => {
  const { load } = mission(t, (file) => {
    const first = file.achados[0]
    if (first) delete first.telas
  })
  const { markdown, blocks } = await ticket(load)
  assert.match(markdown, /Nenhuma tela foi registrada para esta API\./)
  assert.match(markdown, /Tela: não registrada/)
  assert.equal(ticketPictures(blocks).length, 0)
})

test('refuses screens that do not support what they would show', async (t) => {
  const { loaded, load } = mission(t)
  editScreen(loaded.dir, 'pedidos-antes', (screen) => {
    screen.versao = 'alterada'
    screen.mediana_ms = 100
  })
  editScreen(loaded.dir, 'pedidos-depois', (screen) => {
    screen.api = 'GET /products'
    screen.imagens.rede = '../fontes/src/PedidoService.java'
  })
  editScreen(loaded.dir, 'pedidos-rls', (screen) => {
    screen.imagens.tela = 'diagnosticos/plano.txt'
    screen.local = true
  })
  await assert.rejects(load(), (error: Error) => {
    assert.match(error.message, /a tela local precisa da versão "original"/)
    assert.match(error.message, /"mediana_ms" é 100, mas as visitas dão 610/)
    assert.match(error.message, /usa "GET \/products", não "GET \/orders"/)
    assert.match(error.message, /não existe dentro da pasta de evidências/)
    assert.match(error.message, /precisa ser PNG ou JPEG/)
    assert.match(error.message, /a tela precisa ser do ambiente compartilhado/)
    return true
  })
})

test('refuses a missing screen, a wrong format and numbers no screen measured', async (t) => {
  const { loaded, load } = mission(t, (file) => {
    const first = file.achados[0]
    if (first?.telas) first.telas.ambiente_depois = 'nada'
  })
  editScreen(loaded.dir, 'pedidos-antes', (screen) => {
    Object.assign(screen, { formato: 'outro' })
  })
  await assert.rejects(load(), (error: Error) => {
    assert.match(error.message, /a tela "nada" não existe em telas/)
    assert.match(error.message, /telas\/pedidos-antes\/tela\.json: "formato"/)
    return true
  })
  const typed = mission(t, (file) => {
    const first = file.achados[0]
    if (first) first.solucao.motivo = 'A tela cai de 610 ms para 77 ms.'
  })
  await assert.rejects(typed.load(), (error: Error) => {
    assert.match(error.message, /PERF-001\.motivo: medida "77 ms"/)
    assert.doesNotMatch(error.message, /610/)
    return true
  })
})

test('uses an installed browser when the one of Playwright is missing', async () => {
  const tried: (string | undefined)[] = []
  const found = {} as Browser
  const launch = (options: LaunchOptions) => {
    tried.push(options.channel)
    return options.channel === 'msedge'
      ? Promise.resolve(found)
      : Promise.reject(new Error('executable does not exist\nmore'))
  }
  assert.equal(await launchBrowser(launch), found)
  assert.deepEqual(tried, [undefined, 'chrome', 'msedge'])
  await assert.rejects(
    launchBrowser(() => Promise.reject(new Error('not installed'))),
    /Nenhum navegador abriu[^]*Edge: not installed/,
  )
})

test('refuses a before and after that are not the same screen, in order', async (t) => {
  const { loaded, load } = mission(t, (file) => {
    const screens = file.achados[0]?.telas
    if (screens) screens.ambiente_depois = 'pedidos-rls-depois'
  })
  recordScreen(loaded.dir, {
    id: 'pedidos-rls-depois',
    local: false,
    version: null,
    environment: 'RLS',
    times: [410, 420, 400],
  })
  editScreen(loaded.dir, 'pedidos-depois', (screen) => {
    for (const visit of screen.visitas) visit.endereco += '?size=10'
  })
  await assert.rejects(load(), (error: Error) => {
    assert.match(error.message, /"pedidos-antes" e "pedidos-depois" precisam ser a mesma tela/)
    assert.match(error.message, /"pedidos-rls" e "pedidos-rls-depois" estão fora de ordem/)
    return true
  })
})

test('a request repeated in the query totals is told apart by its user, or numbered', async (t) => {
  const { loaded, load } = mission(t)
  const file = path.join(loaded.dir, 'comparacoes/listar-pedidos.json')
  const comparison = JSON.parse(readFileSync(file, 'utf8')) as Comparacao
  Object.assign(comparison.ambiente, {
    consultas_por_requisicao_original: 'GET /orders: 101; GET /orders: 11; GET /orders/1: 3',
    consultas_por_requisicao_alterada: 'GET /orders: 3; GET /orders: 3; GET /orders/1: 3',
  })
  const users = ['GET /orders (ana)', 'GET /orders (bia)', 'GET /orders/1 (ana)']
  comparison.equivalencia = { ...comparison.equivalencia!, requisicoes: users }
  writeFileSync(file, JSON.stringify(comparison))
  const named = (await ticket(load)).markdown
  assert.match(named, /\| `GET \/orders \(ana\)` \| 101 \| 3 \|/)
  assert.match(named, /\| `GET \/orders \(bia\)` \| 11 \| 3 \|/)
  assert.match(named, /\| `GET \/orders\/1` \| 3 \| 3 \|/)
  // Without a user for each of them, no name is guessed.
  comparison.equivalencia.requisicoes = ['GET /orders (ana)']
  writeFileSync(file, JSON.stringify(comparison))
  const numbered = (await ticket(load)).markdown
  assert.match(numbered, /\| `GET \/orders \(chamada 1 de 2\)` \| 101 \| 3 \|/)
  assert.match(numbered, /\| `GET \/orders \(chamada 2 de 2\)` \| 11 \| 3 \|/)
})
