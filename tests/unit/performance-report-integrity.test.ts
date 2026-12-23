import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { Comparacao } from '../../src/contracts/performance.js'
import { searchSources } from '../../src/modules/performance/report/files.js'
import {
  loadModel,
  type ReportFinding,
  type ReportModel,
} from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { buildResult } from '../../src/modules/performance/report/result.js'
import { renderSummary } from '../../src/modules/performance/report/summary.js'
import { buildTicket } from '../../src/modules/performance/report/ticket.js'
import { renderHtml } from '../../src/modules/performance/report/ticket-html.js'
import { fictitiousFindings, fictitiousMission, recordDiff } from '../support/performance-report.js'

function renderTicket(model: ReportModel, finding: ReportFinding, comparison: Comparacao) {
  return renderHtml(finding.achado.id, buildTicket(model, finding, comparison))
}

function temporary(t: TestContext): string {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-integrity-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function mission(t: TestContext) {
  const built = fictitiousMission(temporary(t))
  const file = path.join(built.loaded.dir, 'comparacoes/listar-pedidos.json')
  const edit = (change: (data: Comparacao) => void) => {
    const data = JSON.parse(readFileSync(file, 'utf8')) as Comparacao
    change(data)
    writeFileSync(file, JSON.stringify(data))
  }
  return { ...built, edit, load: () => loadModel(built.loaded, built.findings) }
}

async function proven(load: ReturnType<typeof mission>['load']) {
  const model = await load()
  const finding = model.achados[0]
  assert.ok(finding?.comparacao)
  return { model, finding, comparison: finding.comparacao }
}

test('refuses the forged comparison with one pair, no checks and an invented summary', async (t) => {
  const { edit, load } = mission(t)
  edit((data) => {
    data.pares = data.pares.slice(0, 1)
    data.estabilidade = null
    data.equivalencia = null
    data.resumo = { ...data.resumo, original_ms: 9000, alterada_ms: 10 }
  })
  await assert.rejects(load(), (error: Error) => {
    assert.match(error.message, /deixou de fora a rodada gravada listar-pedidos-p2-original/)
    assert.match(error.message, /"resumo\.original_ms" é 9000, mas as rodadas dão 500/)
    assert.match(error.message, /"veredito\.situacao" é comprovado, mas os dados gravados dão/)
    return true
  })
})

test('refuses a round number that differs from the round and k6 files', async (t) => {
  const { edit, load } = mission(t)
  edit((data) => {
    const round = data.pares[1]?.alterada
    if (round) round.p99_ms = 10
  })
  await assert.rejects(load(), (error: Error) => {
    assert.match(error.message, /par 2 \(alterada\): "p99_ms" é 10 .*rodada\.json/)
    assert.match(error.message, /"p99_ms" é 10 na comparação e 212 em .*resumo\.json/)
    return true
  })
})

test('refuses an edited noise level and edited verdict reasons', async (t) => {
  const { edit, load } = mission(t)
  edit((data) => {
    if (data.estabilidade) data.estabilidade.diferenca_percentual = 0.1
    data.veredito.motivos = ['ganho de 99%']
  })
  await assert.rejects(load(), (error: Error) => {
    assert.match(error.message, /"diferenca_percentual" é 0\.1 na comparação e 2\.1/)
    assert.match(error.message, /"veredito\.motivos"/)
    return true
  })
})

test('refuses a diff changed after the comparison', async (t) => {
  const { loaded, load } = mission(t)
  writeFileSync(path.join(loaded.dir, 'comparacoes/listar-pedidos.diff'), '+ outra coisa\n')
  await assert.rejects(load(), /"mudanca\.sha256" não confere/)
})

test('searches Java packages named like build output, but not the output itself', async (t) => {
  const root = temporary(t)
  const { mkdirSync } = await import('node:fs')
  for (const folder of ['out', 'build', 'dist', 'target', 'coverage']) {
    for (const base of [`src/main/java/adapter/${folder}`, `modulo/${folder}`]) {
      mkdirSync(path.join(root, base), { recursive: true })
      writeFileSync(path.join(root, base, 'Porta.java'), 'listarPedidos();\n')
    }
  }
  const hits = await searchSources([root], 'listarPedidos')
  assert.equal(hits.length, 5)
  assert.ok(hits.every((hit) => hit.startsWith('src/main/java/adapter/')))
})

test('shows the single gain of the summary everywhere', async (t) => {
  const { load } = mission(t)
  const { model, finding, comparison } = await proven(load)
  comparison.resumo = { ...comparison.resumo, ganho_percentual: 42.4, ganho_ms: 212 }
  const measured = buildResult(model).achados[0]?.comparacao
  assert.deepEqual([measured?.ganhoPercentual, measured?.ganhoMs], [42.4, 212])
  const ticket = renderTicket(model, finding, comparison)
  assert.match(renderSummary(model), /melhorou 42,4%/)
  assert.match(ticket, /<strong>42,4% mais rápida<\/strong>/)
  assert.match(ticket, /<td data-rotulo="Diferença" class="num">42,4% menor/)
  assert.match(renderPanel(model), /<span class="ganho">42,4% mais rápida</)
})

test('explains the noise of the environment and the gain it requires', async (t) => {
  const { load } = mission(t)
  const { model, finding, comparison } = await proven(load)
  assert.match(renderPanel(model), /variou 2,1% contra ela mesma; o medido foi 60%\./)
  comparison.estabilidade = { diferenca_percentual: 18, limite_percentual: 25, estavel: true }
  const ticket = renderTicket(model, finding, comparison)
  assert.match(ticket, /variação normal desta máquina foi de 18%/)
  assert.doesNotMatch(ticket, /mínimo aceito/)
})

test('takes the ticket diff from the generated file and says what was left out', async (t) => {
  const { loaded, edit, load } = mission(t)
  const long = Array.from({ length: 200 }, (_, line) => `+linha ${line + 1}`).join('\n')
  const change = recordDiff(loaded.dir, 'listar-pedidos', `${long}\n`)
  edit((data) => void (data.mudanca = change))
  const { model, finding, comparison } = await proven(load)
  const ticket = renderTicket(model, finding, comparison)
  assert.match(ticket, /\+linha 80</)
  assert.doesNotMatch(ticket, /\+linha 81</)
  assert.match(ticket, /120 linhas ficaram de fora.*comparacoes\/listar-pedidos\.diff/)
})

async function claimProblems(t: TestContext, text: string): Promise<string> {
  const { findings, load } = mission(t)
  const file = fictitiousFindings()
  const first = file.achados[0]
  assert.ok(first)
  first.explicacao = text
  writeFileSync(findings, JSON.stringify(file))
  return load().then(
    () => '',
    (error: Error) => error.message,
  )
}

test('refuses unmeasured gains, seconds and multiples', async (t) => {
  for (const claim of [
    'Ganho de 100%',
    'melhorou 25%',
    'Ficou 2,1% mais rápido',
    'caiu de 9 segundos para 1 s',
    'ficou 30x mais rápido',
    'fez 7 vezes menos consultas',
  ])
    assert.match(await claimProblems(t, `${claim} neste teste.`), /medida "/, claim)
})

test('accepts measured gains and ordinary numbers of the text', async (t) => {
  const text = [
    'Ganho de 60%, ou seja, 2,5 vezes mais rápido: de 0,5 s para 0,2 s.',
    'Com size=100 eram 101 consultas, agora são 2 consultas; o p99 de 1.200 respostas.',
    'Melhorou e manteve 100% das conferências e 0% de erros.',
    'Roda 100 vezes o laço da linha 42, durante 60 segundos, com Java 21 e o teste p99.',
  ].join(' ')
  assert.equal(await claimProblems(t, text), '')
})
