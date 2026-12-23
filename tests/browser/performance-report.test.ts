import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { renderReports } from '../../src/modules/performance/report/index.js'
import { fictitiousMission } from '../support/performance-report.js'

test('writes the dashboard and one A4 ticket with real captures for the proven finding only', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-tickets-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { loaded, findings } = fictitiousMission(root)
  const files = await renderReports(loaded, findings)
  for (const file of [files.resultado, files.resumo, files.painel]) assert.ok(existsSync(file))
  assert.deepEqual(
    files.chamados.map((file) => path.basename(file)),
    ['PERF-001.pdf'],
  )
  const pdf = readFileSync(files.chamados[0] ?? '')
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  const folder = path.join(loaded.dir, 'chamados')
  const images = readdirSync(path.join(folder, 'imagens'))
  assert.equal(images.length, 10)
  const png = readFileSync(path.join(folder, 'imagens', images[0] ?? ''))
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  const html = readFileSync(path.join(folder, 'PERF-001.html'), 'utf8')
  assert.equal(html.match(/src="data:image\/png;base64,/g)?.length, 2)
  assert.match(html, /captura da execução registrada, arquivo chamados\/imagens\//)
})
