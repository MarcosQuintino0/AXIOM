import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { chromium } from 'playwright'

import type { LoadedPerformanceMission } from '../mission.js'
import { captureRounds } from './capture.js'
import { loadModel, type ReportModel } from './model.js'
import { renderPanel } from './panel.js'
import { printPdf } from './pdf.js'
import { buildResult } from './result.js'
import { renderSummary } from './summary.js'
import { renderTicket } from './ticket.js'

export { ReportError } from './shape.js'

export interface ReportFiles {
  resultado: string
  resumo: string
  painel: string
  /** PDF of each ticket; the HTML sits next to it. */
  chamados: string[]
}

async function writeTickets(model: ReportModel, folder: string): Promise<string[]> {
  const tickets = model.achados.filter((finding) => finding.chamado)
  // The folder only holds generated files; tickets of an earlier run must not survive.
  await rm(folder, { recursive: true, force: true })
  if (!tickets.length) return []
  await mkdir(folder, { recursive: true })
  const browser = await chromium.launch()
  const files: string[] = []
  try {
    for (const finding of tickets) {
      const comparison = finding.comparacao
      if (!comparison) continue
      const { id } = finding.achado
      const captures = await captureRounds(browser, model, comparison, folder)
      const html = renderTicket(model, finding, comparison, captures)
      await writeFile(path.join(folder, `${id}.html`), html)
      const pdf = path.join(folder, `${id}.pdf`)
      await printPdf(browser, html, pdf, `${model.produto} · ${id}`)
      files.push(pdf)
    }
  } finally {
    await browser.close()
  }
  return files
}

/**
 * Validate the findings against the sources and the mission evidence, then write the structured
 * result, the summary, the dashboard and one ticket per proven improvement.
 * Throws `ReportError` with every problem, before writing anything.
 */
export async function renderReports(
  loaded: LoadedPerformanceMission,
  achadosPath: string,
): Promise<ReportFiles> {
  const model = await loadModel(loaded, achadosPath)
  const output = (name: string) => path.join(loaded.dir, name)
  const chamados = await writeTickets(model, output('chamados'))
  const files = {
    resultado: output('resultado.json'),
    resumo: output('resumo.md'),
    painel: output('painel.html'),
    chamados,
  }
  await writeFile(files.resultado, `${JSON.stringify(buildResult(model), null, 2)}\n`)
  await writeFile(files.resumo, renderSummary(model))
  await writeFile(files.painel, renderPanel(model))
  return files
}
