import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { LoadedPerformanceMission } from '../shared/mission.js'
import { markScreens } from './annotate.js'
import { loadModel, type ReportModel } from './model.js'
import { renderPanel } from './panel.js'
import { buildResult } from './result.js'
import { renderSummary } from './summary.js'
import { buildTicket, ticketPictures } from './ticket.js'
import type { Block } from './ticket-blocks.js'
import { renderMarkdown } from './ticket-markdown.js'

export interface ReportFiles {
  resultado: string
  resumo: string
  painel: string
  /** Markdown of each ticket; its images sit next to it. */
  chamados: string[]
  /** What could not be done and was replaced by something simpler. */
  avisos: string[]
}

/** Without a short name the dashboard can only show the method and path. */
export function nameWarnings({
  achados,
  sem_recomendacao: kept,
}: Pick<ReportModel, 'achados' | 'sem_recomendacao'>): string[] {
  const unnamed = [
    ...achados.filter(({ achado }) => !achado.nome).map(({ achado }) => achado.id),
    ...kept.filter((item) => !item.nome).map((item) => item.api),
  ]
  if (!unnamed.length) return []
  return [
    `Sem "nome" em ${unnamed.join(', ')}: o painel mostra o caminho da API. Escreva um nome curto em achados.json.`,
  ]
}

/** The images of the Markdown file, written next to it. */
async function writePictures(blocks: readonly Block[], folder: string): Promise<void> {
  const pictures = ticketPictures(blocks)
  if (!pictures.length) return
  await mkdir(path.join(folder, 'imagens'), { recursive: true })
  for (const { original, ...marked } of pictures) {
    for (const { arquivo, dados } of original ? [marked, original] : [marked]) {
      const data = dados.slice(dados.indexOf(',') + 1)
      await writeFile(path.join(folder, arquivo), Buffer.from(data, 'base64'))
    }
  }
}

async function writeTickets(model: ReportModel, folder: string): Promise<string[]> {
  // The folder only holds generated files; tickets of an earlier run must not survive.
  await rm(folder, { recursive: true, force: true })
  const files: string[] = []
  for (const finding of model.achados) {
    const { achado, chamado, comparacao } = finding
    if (!chamado || !comparacao) continue
    const blocks = buildTicket(finding, comparacao)
    const file = path.join(folder, `${achado.id}.md`)
    await mkdir(folder, { recursive: true })
    await writeFile(file, renderMarkdown(blocks))
    await writePictures(blocks, folder)
    files.push(file)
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
  const avisos = [...nameWarnings(model), ...(await markScreens(model))]
  const output = (name: string) => path.join(loaded.dir, name)
  const chamados = await writeTickets(model, output('chamados'))
  const files = {
    resultado: output('resultado.json'),
    resumo: output('resumo.md'),
    painel: output('painel.html'),
    chamados,
    avisos,
  }
  await writeFile(files.resultado, `${JSON.stringify(buildResult(model), null, 2)}\n`)
  await writeFile(files.resumo, renderSummary(model))
  await writeFile(files.painel, renderPanel(model))
  return files
}
