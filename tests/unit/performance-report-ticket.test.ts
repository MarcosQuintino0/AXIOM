import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { Browser, LaunchOptions } from 'playwright'

import type { AchadosFile, Tela } from '../../src/contracts/performance.js'
import { launchBrowser } from '../../src/modules/performance/report/browser.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { buildResult } from '../../src/modules/performance/report/result.js'
import { renderSummary } from '../../src/modules/performance/report/summary.js'
import { buildTicket, ticketPictures } from '../../src/modules/performance/report/ticket.js'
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
  const blocks = buildTicket(finding, finding.comparacao)
  return {
    model,
    finding,
    blocks,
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
  const { markdown } = await ticket(load)
  const headings = [...markdown.matchAll(/^## (.+)$/gm)].map((match) => match[1])
  assert.deepEqual(headings, ['Resumo', 'Resultado', 'Sugestão de solução', 'Riscos'])
  assert.match(
    markdown,
    /Testamos a API `GET \/orders` em uma cópia do sistema\. Hoje ela responde em até 500 ms em 99 de cada 100 chamadas \(p99\)/,
  )
  assert.match(markdown, /o navegador esperou 610 ms por esta API \(mediana de 3 visitas\)/)
  assert.match(markdown, /o tempo desta API foi de 610 ms para 251 ms/)
  assert.match(markdown, /60% mais rápida/)
  assert.ok(markdown.includes(fictitiousUse))
  assert.match(markdown, /Repetimos o antes e depois 5 vezes, e em todas a versão nova/)
  assert.match(markdown, /\*\*Hoje:\*\* .*\(`src\/PedidoService\.java:6`\)/)
  assert.match(markdown, /```diff\n[^]*@BatchSize[^]*```\n\n\*\*Cuidados ao aplicar:\*\*/)
  assert.match(markdown, /\*\*Para desfazer:\*\* Remover a anotação/)
  assert.match(markdown, /Resposta da API: não mudou\.\*\* 200 de 200 respostas iguais/)
})

test('leaves out of the ticket what only QA or the machine needs', async (t) => {
  const { load } = mission(t)
  const { markdown, model } = await ticket(load)
  // The print of the shared environment is taken by QA after the change is deployed.
  assert.doesNotMatch(markdown, /Falta confirmar/)
  assert.match(renderPanel(model), /Para o QA acompanhar[^]*Falta confirmar no RLS depois/)
  assert.doesNotMatch(
    markdown,
    /\[E\d+\]|<svg|Prova \d|Como conferir|Sobre o teste|Critérios de aceite|Processador|fictícia, 8 núcleos|k6/,
  )
  // The limits of the test are still told, in the dashboard.
  assert.doesNotMatch(markdown, /Volume real de produção/)
  assert.doesNotMatch(markdown, /Uma única consulta com junção/)
  assert.match(renderPanel(model), /Outra opção que avaliamos[^]*Uma única consulta com junção/)
  assert.match(renderPanel(model), /Para o QA acompanhar[^]*Volume real de produção/)
})

test('says when no question is left and quotes the project tests in words', async (t) => {
  const { loaded, load } = mission(t, (file) => {
    const first = file.achados[0]!
    first.riscos = [
      {
        alvo: 'Regras do pedido',
        conclusao: 'não mudaram',
        descricao: 'O mapeamento usado na gravação é o mesmo',
        situacao: 'nenhum-impacto-encontrado',
        evidencias: ['testes', 'n-mais-um'],
      },
    ]
    first.evidencias.push({
      id: 'testes',
      tipo: 'arquivo',
      mostra: 'Testes do projeto',
      arquivo: 'diagnosticos/testes.log',
    })
  })
  const run = '[INFO] Tests run: 32, Failures: 1, Errors: 1, Skipped: 3\n'
  writeFileSync(path.join(loaded.dir, 'diagnosticos/testes.log'), run)
  const { markdown } = await ticket(load)
  assert.match(markdown, /### Dev precisa avaliar\n\nNenhum ponto em aberto nesta análise/)
  assert.match(
    markdown,
    /\*\*Regras do pedido: não mudaram\.\*\* O mapeamento usado na gravação é o mesmo\. \(`src\/PedidoService\.java:6`; 32 testes do projeto, 2 falhas, 3 não executados\)/,
  )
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
  assert.equal(entry?.chamado, 'chamados/PERF-001.md')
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
  const { markdown } = await ticket(load)
  assert.doesNotMatch(markdown, /supersecreto123|<img|(?<!\\)\[clique/)
  assert.ok(markdown.includes('a \\| b \\*\\*c\\*\\*'))
})

test('a finding without screens tells QA, not the developer', async (t) => {
  const { load } = mission(t, (file) => {
    const first = file.achados[0]
    if (first) delete first.telas
  })
  const { markdown, blocks, model } = await ticket(load)
  assert.doesNotMatch(markdown, /registrada|Tela:/)
  assert.match(renderPanel(model), /Para o QA acompanhar[^]*Nenhuma tela foi registrada/)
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
