import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import {
  fictitiousFindings,
  fictitiousMeasured,
  fictitiousMission,
  type Measured,
  recordComparison,
} from '../support/performance-report.js'

const [orders] = fictitiousMeasured as [Measured]
const roundOf = (arm: string) => `rodadas/listar-pedidos-p1-${arm}/rodada.json`

function mission(t: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-kept-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return fictitiousMission(root)
}

/** The mission with one kept API citing one evidence file. */
function keeping(t: TestContext, api: string, evidence: string) {
  const { loaded, findings } = mission(t)
  const file = fictitiousFindings()
  file.sem_recomendacao = [{ api, motivo: 'Fica como está.', evidencias: [evidence] }]
  writeFileSync(findings, JSON.stringify(file))
  return { dir: loaded.dir, model: () => loadModel(loaded, findings) }
}

function edit(dir: string, file: string, change: (text: string) => string): void {
  const target = path.join(dir, file)
  writeFileSync(target, change(readFileSync(target, 'utf8')))
}

test('accepts a checked round or comparison of the same API and says where it came from', async (t) => {
  const round = await keeping(t, 'GET /orders?page= (lista)', roundOf('original')).model()
  assert.equal(round.sem_recomendacao[0]?.p95AtualMs, 300)
  assert.match(renderPanel(round), /tempo da rodada citada na análise/)
  const whole = keeping(t, 'GET /orders (nova)', 'comparacoes/listar-pedidos.json')
  assert.equal((await whole.model()).sem_recomendacao[0]?.p95AtualMs, 300)
})

test('refuses evidence of another API or of a changed version', async (t) => {
  await assert.rejects(
    keeping(t, 'GET /customers', roundOf('original')).model(),
    /mede "GET \/orders", não "GET \/customers"/,
  )
  await assert.rejects(
    keeping(t, 'POST /orders', 'comparacoes/listar-pedidos.json').model(),
    /mede "GET \/orders", não "POST \/orders"/,
  )
  await assert.rejects(
    keeping(t, 'GET /orders', roundOf('alterada')).model(),
    /versão "alterada".*código atual/,
  )
})

test('does not turn the base of a stacked comparison into the current code', async (t) => {
  for (const evidence of ['rodadas/pilha-p1-original/rodada.json', 'comparacoes/pilha.json']) {
    const kept = keeping(t, 'GET /orders', evidence)
    recordComparison(kept.dir, { ...orders, id: 'pilha', base: 'lote' })
    await assert.rejects(kept.model(), /versão "lote".*código atual/)
  }
})

test('checks a kept round like the rounds of a comparison', async (t) => {
  const altered = keeping(t, 'GET /orders', roundOf('original'))
  edit(altered.dir, roundOf('original'), (text) => text.replace('"p95_ms":300', '"p95_ms":1'))
  await assert.rejects(altered.model(), /sem_recomendacao GET \/orders.*"p95_ms"/)
  const failing = keeping(t, 'GET /orders', roundOf('original'))
  for (const file of [
    roundOf('original'),
    roundOf('original').replace('rodada.json', 'resumo.json'),
  ])
    edit(failing.dir, file, (text) => text.replace('"erros_percentual":0', '"erros_percentual":7'))
  await assert.rejects(failing.model(), /7% de erros, acima do limite de 1%/)
})

test('refuses the time of a comparison whose original version failed', async (t) => {
  const kept = keeping(t, 'GET /orders', 'comparacoes/falhas.json')
  recordComparison(kept.dir, { ...orders, id: 'falhas', errors: 50 })
  await assert.rejects(
    kept.model(),
    /"comparacoes\/falhas\.json" teve 50% de erros, acima do limite de 1%/,
  )
})

test('other evidence beside the time of the current code does not stop the report', async (t) => {
  const { loaded, findings } = mission(t)
  const file = fictitiousFindings()
  const evidencias = [roundOf('alterada'), roundOf('original')]
  file.sem_recomendacao = [{ api: 'GET /orders', motivo: 'Fica como está.', evidencias }]
  writeFileSync(findings, JSON.stringify(file))
  assert.equal((await loadModel(loaded, findings)).sem_recomendacao[0]?.p95AtualMs, 300)
})
