import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { renderReports } from '../../src/modules/performance/report/index.js'
import {
  fictitiousFindings,
  fictitiousMission,
  recordScreens,
  withScreens,
} from '../support/performance-report.js'

test('writes the dashboard and one ticket in PDF, HTML and Markdown for the proven finding', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-tickets-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { loaded, findings } = fictitiousMission(root)
  writeFileSync(findings, JSON.stringify(withScreens(fictitiousFindings())))
  recordScreens(loaded.dir)
  const files = await renderReports(loaded, findings)
  for (const file of [files.resultado, files.resumo, files.painel]) assert.ok(existsSync(file))
  assert.deepEqual(
    files.chamados.map((file) => path.basename(file)),
    ['PERF-001.pdf'],
  )
  const pdf = readFileSync(files.chamados[0] ?? '')
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  const folder = path.join(loaded.dir, 'chamados')
  // The "before" Network print is shown twice and written once.
  assert.equal(readdirSync(path.join(folder, 'imagens')).length, 5)
  const markdown = readFileSync(path.join(folder, 'PERF-001.md'), 'utf8')
  for (const [, image] of markdown.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g))
    assert.ok(existsSync(path.join(folder, image ?? '')), image)
  const html = readFileSync(path.join(folder, 'PERF-001.html'), 'utf8')
  assert.equal(html.match(/src="data:image\/png;base64,/g)?.length, 5)
})
