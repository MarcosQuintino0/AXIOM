import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { Achado, AchadosFile, Comparacao } from '../../src/contracts/performance.js'
import { environmentFacts, queryGrowth } from '../../src/modules/performance/report/environment.js'
import { loadModel, type ReportFinding } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { buildResult } from '../../src/modules/performance/report/result.js'
import { ReportError } from '../../src/modules/performance/report/shape.js'
import { renderSummary } from '../../src/modules/performance/report/summary.js'
import { buildTicket } from '../../src/modules/performance/report/ticket.js'
import { renderMarkdown } from '../../src/modules/performance/report/ticket-markdown.js'
import {
  fictitiousFindings,
  fictitiousMission,
  orderQuery,
  stressComparisons,
} from '../support/performance-report.js'

function renderTicket(finding: ReportFinding, comparison: Comparacao) {
  return renderMarkdown(buildTicket(finding, comparison))
}

function mission(t: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-report-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return fictitiousMission(root)
}

/** Rewrite the findings with one change and return the problems that reject them. */
async function refused(
  t: TestContext,
  change: (first: Achado, file: AchadosFile) => void,
): Promise<string> {
  const { loaded, findings } = mission(t)
  const file = fictitiousFindings()
  const first = file.achados[0]
  assert.ok(first)
  change(first, file)
  writeFileSync(findings, JSON.stringify(file))
  const error = await loadModel(loaded, findings).then(
    () => assert.fail('the findings should have been rejected'),
    (reason: unknown) => reason,
  )
  assert.ok(error instanceof ReportError)
  return error.problems.join('\n')
}

test('classifies proven, promising, hypothesis and no recommendation from the same data', async (t) => {
  const { loaded, findings } = mission(t)
  const model = await loadModel(loaded, findings)
  const result = buildResult(model)
  assert.equal(result.formato, 'performance-v1')
  assert.deepEqual(
    result.achados.map((item) => [item.situacao, item.chamado]),
    [
      ['comprovado', 'chamados/PERF-001.md'],
      ['promissor', null],
      ['hipotese', null],
    ],
  )
  assert.equal(result.achados[0]?.comparacao?.p99AntesMs, 500)
  assert.equal(result.achados[0]?.comparacao?.queriesAntes, 101)
  assert.equal(result.achados[2]?.comparacao, null)
  const summary = renderSummary(model)
  assert.match(summary, /1 melhoria comprovada, 1 melhoria promissora, 1 hipótese sem medição/)
  assert.match(summary, /p99 500 ms para 200 ms/)
  const panel = renderPanel(model)
  assert.match(panel, /99 de cada 100 chamadas/)
  assert.match(panel, /não medido/)
  assert.doesNotMatch(panel, /<script|(?:src|href)="https?:/)
})

test('writes the ticket sections in the agreed order with the open questions first', async (t) => {
  const { loaded, findings } = mission(t)
  const model = await loadModel(loaded, findings)
  const finding = model.achados[0]
  assert.ok(finding?.comparacao)
  const markdown = renderTicket(finding, finding.comparacao)
  const headings = [...markdown.matchAll(/^## (.+)$/gm)].map((match) => match[1])
  assert.deepEqual(headings, ['Resumo', 'Resultado', 'Sugestão de solução', 'Riscos'])
  assert.match(markdown, /responde em até 500 ms em 99 de cada 100 chamadas \(p99\)/)
  assert.doesNotMatch(markdown, /tela foi registrada/)
  const [open = '', analysed = ''] = markdown.split('### O que já analisamos')
  assert.equal(open.split('### Dev precisa avaliar')[1]?.match(/^- .*\?\*\*$/gm)?.length, 2)
  assert.match(
    analysed,
    /\*\*Outras listagens: não são afetadas\.\*\*.*\(busca por `pedidos\.findAll`: 1 no código\)/,
  )
})

test('escapes external text and masks secrets in every output', async (t) => {
  const { loaded, findings } = mission(t)
  const file = fictitiousFindings()
  const first = file.achados[0]
  assert.ok(first)
  first.titulo = '<img src=x onerror=alert(1)> token=supersecreto123'
  writeFileSync(findings, JSON.stringify(file))
  const model = await loadModel(loaded, findings)
  const outputs = [
    renderPanel(model),
    renderSummary(model),
    JSON.stringify(buildResult(model)),
    ...model.logs.values(),
  ].join('\n')
  assert.doesNotMatch(outputs, /supersecreto123|abcdefghijklmnop123456/)
  assert.doesNotMatch(renderPanel(model), /<img src=x/)
})

test('rejects code evidence that is not at the stated line', async (t) => {
  const problems = await refused(t, (first) => {
    const code = first.evidencias[0]
    assert.equal(code?.tipo, 'codigo')
    if (code?.tipo === 'codigo') code.linha = 2
  })
  assert.match(problems, /o trecho não está na linha 2/)
})

test('repeats searches and rejects hidden or invented hits', async (t) => {
  const problems = await refused(t, (first) => {
    const search = first.evidencias[1]
    if (search?.tipo === 'busca') search.ocorrencias = ['src/Outro.java:1']
  })
  assert.match(problems, /também encontrou src\/PedidoService\.java:5/)
  assert.match(problems, /não encontrou src\/Outro\.java:1/)
})

test('rejects evidence files that are missing or outside the evidence folder', async (t) => {
  for (const arquivo of ['diagnosticos/nao-existe.txt', '../fontes/src/PedidoService.java']) {
    const problems = await refused(t, (first) => {
      const evidence = first.evidencias[2]
      if (evidence?.tipo === 'arquivo') evidence.arquivo = arquivo
    })
    assert.match(problems, /não existe dentro da pasta de evidências/)
  }
})

test('rejects missing risks, unproven risks and unknown references all at once', async (t) => {
  const problems = await refused(t, (first, file) => {
    first.causa.evidencias = []
    const [risk, , unverified] = first.riscos
    if (risk) risk.evidencias = ['inexistente']
    if (unverified) delete unverified.motivo
    const second = file.achados[1]
    if (second) second.riscos = []
  })
  assert.match(problems, /a causa precisa de evidência/)
  assert.match(problems, /"inexistente" citada não existe/)
  assert.match(problems, /precisa de "motivo"/)
  assert.match(problems, /lista de riscos vazia/)
})

test('an open risk asks the dev and an answered one concludes, both with evidence', async (t) => {
  const problems = await refused(t, (first) => {
    const [open, answered, unverified] = first.riscos
    if (open) open.pergunta = 'Conferir a ordem.'
    if (answered) {
      delete answered.conclusao
      answered.pergunta = 'Está certo?'
    }
    if (unverified) unverified.evidencias = []
  })
  assert.match(problems, /riscos\[0\]: risco em aberto precisa de "pergunta"/)
  assert.match(problems, /riscos\[1\]: risco respondido precisa de "conclusao"/)
  assert.match(problems, /riscos\[1\]: risco respondido não leva "pergunta"/)
  assert.match(problems, /riscos\[2\]: todo risco precisa de evidência; sem resposta, cite/)
})

test('refuses "not measured" and staging follow-up as risks for the developer', async (t) => {
  for (const text of [
    'O pico não foi medido.',
    'Não medimos a memória.',
    'A memória não está medida.',
    'Não foi possível medir a memória.',
    'A memória ainda não foi testada.',
    'Sem medição de memória.',
    'Pico de memória não medido',
  ])
    assert.match(
      await refused(t, (first) => void (first.riscos[0]!.descricao = text)),
      /conclua pelo código ou pergunte ao dev/,
      text,
    )
  for (const text of [
    'Pode acompanhar em homologação?',
    'Validar em staging?',
    'Conferir no ambiente de homologação?',
    'Acompanhar no RLS depois de publicar?',
    'O QA precisa abrir a tela?',
  ])
    assert.match(
      await refused(t, (first) => void (first.riscos[0]!.pergunta = text)),
      /é do QA: leve para "nao_verificado"/,
      text,
    )
  const elsewhere = await refused(t, (first) => {
    first.solucao.passos = ['Acompanhar em homologação']
    const [cited] = first.riscos[0]!.evidencias
    first.evidencias.find((item) => item.id === cited)!.mostra = 'Memória: não medimos'
  })
  assert.match(elsewhere, /é do QA/)
  assert.match(elsewhere, /conclua pelo código/)
  const { loaded, findings } = mission(t)
  const file = fictitiousFindings()
  file.achados[0]!.nao_verificado = ['O pico de memória não foi medido; acompanhar em homologação']
  file.achados[0]!.riscos[0]!.descricao =
    'O relatório de homologação de contratos usa outra consulta, e o peso não medido na balança vem nulo. Contratos sem medição usam outra consulta, e o saldo é gravado sem testar o nulo, como antes.'
  writeFileSync(findings, JSON.stringify(file))
  await loadModel(loaded, findings)
})

test('rejects measurements typed by the agent and keeps the ones that were measured', async (t) => {
  const problems = await refused(t, (first, file) => {
    first.explicacao = 'Caiu de 500 ms para 80 ms, ganho de 84%.'
    first.condicoes = 'O p95 ficou em 77 no teste.'
    const hypothesis = file.achados[2]
    if (hypothesis) hypothesis.titulo = 'Envio leva 900ms'
  })
  assert.match(problems, /medida "80 ms"/)
  assert.match(problems, /medida "84%"/)
  assert.match(problems, /medida "p95 ficou em 77"/)
  assert.match(problems, /PERF-003\.titulo: medida "900ms"/)
  assert.doesNotMatch(problems, /"500 ms"|20%/)
})

test('rejects a comparison of another API, a missing one and a missing log', async (t) => {
  assert.match(
    await refused(t, (first) => void (first.comparacao = 'buscar-produtos')),
    /mede "GET \/products"/,
  )
  assert.match(await refused(t, (first) => void (first.comparacao = 'nada')), /não existe/)
  const { loaded, findings } = mission(t)
  rmSync(path.join(loaded.dir, 'rodadas/listar-pedidos-p1-original/k6.log'))
  await assert.rejects(loadModel(loaded, findings), /log "rodadas\/listar-pedidos-p1-original/)
})

test('rejects invalid JSON and a malformed comparison without crashing', async (t) => {
  const { loaded, findings } = mission(t)
  const comparison = path.join(loaded.dir, 'comparacoes/listar-pedidos.json')
  const broken = JSON.parse(readFileSync(comparison, 'utf8')) as Record<string, unknown>
  writeFileSync(comparison, JSON.stringify({ ...broken, pares: 'cinco', resumo: null }))
  await assert.rejects(loadModel(loaded, findings), /"pares" precisa ser uma lista/)
  writeFileSync(findings, '{')
  await assert.rejects(loadModel(loaded, findings), /não é um JSON válido/)
})

test('the dashboard overview comes from the comparisons', async (t) => {
  const { loaded, findings } = mission(t)
  const panel = renderPanel(await loadModel(loaded, findings))
  assert.match(panel, /1 melhoria comprovada, 1 melhoria promissora/)
  assert.match(panel, />2,5 vezes mais rápida</)
  assert.match(panel, />101<\/span><strong>2<\/strong>/)
  assert.match(panel, /<nav class="abas" aria-label=/)
})

test('abbreviates long statements, keeping the full text one click away on screen only', async (t) => {
  const { loaded, findings } = mission(t)
  stressComparisons(loaded.dir)
  assert.ok(orderQuery.length >= 900)
  const model = await loadModel(loaded, findings)
  const finding = model.achados[0]
  assert.ok(finding?.comparacao)
  assert.equal(finding.comparacao.consultas?.original.length, 12)
  const panel = renderPanel(model)
  assert.match(panel, /\.\.\. \(34 colunas\) \.\.\. from purchase_order/)
  assert.ok(panel.includes(`<summary>SQL completo</summary><code class="sql">${orderQuery}`))
  const ticket = renderTicket(finding, finding.comparacao)
  assert.ok(!ticket.includes(orderQuery))
  assert.match(ticket, /\| Consultas ao banco por chamada \| 111 \| 2 \|/)
})

test('excerpts the k6 summary block and leaves progress lines out', async (t) => {
  const { loaded, findings } = mission(t)
  const model = await loadModel(loaded, findings)
  const excerpt = model.logs.get('rodadas/listar-pedidos-p1-original/k6.log') ?? ''
  assert.equal(excerpt.split('\n').length, 6)
  assert.match(excerpt, /^Resumo da medição[^]*p\(99\)=500ms/)
  assert.doesNotMatch(excerpt, /running|Bearer/)
})

test('the environment is readable and shows the queries of each request', () => {
  const ambiente = {
    memoria_gb: '14',
    consultas_por_requisicao_original: 'GET /a?q=x: y: 13; GET /b: 103',
    consultas_por_requisicao_alterada: 'GET /a?q=x: y: 4; GET /b: 4',
  }
  assert.deepEqual(environmentFacts(ambiente), ['Memória (GB): 14'])
  const growth = queryGrowth(ambiente)
  assert.match(growth, /GET \/a\?q=x: y<\/code>/)
  assert.match(growth, />103</)
  assert.equal(queryGrowth({ memoria_gb: '14' }), '')
})
