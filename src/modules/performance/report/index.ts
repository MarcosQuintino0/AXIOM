import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { markScreens } from './annotate.js'
import { recordGenerated, removeGenerated } from './generated.js'
import { jointSentences } from './joint-words.js'
import type { ReportMission } from './mission.js'
import { loadModel, type ReportModel } from './model.js'
import { renderPanel } from './panel.js'
import { buildResult } from './result.js'
import { relatedBlocks, relationsOf } from './screen-related.js'
import { buildScreenTicket } from './screen-ticket.js'
import { renderSummary } from './summary.js'
import { buildTicket, ticketPictures } from './ticket.js'
import { type Block, paragraph } from './ticket-blocks.js'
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
async function writePictures(blocks: readonly Block[], folder: string): Promise<string[]> {
  const pictures = ticketPictures(blocks)
  if (!pictures.length) return []
  await mkdir(path.join(folder, 'imagens'), { recursive: true })
  const written: string[] = []
  for (const { original, ...marked } of pictures) {
    for (const { arquivo, dados } of original ? [marked, original] : [marked]) {
      const data = dados.slice(dados.indexOf(',') + 1)
      written.push(path.join(folder, arquivo))
      await writeFile(path.join(folder, arquivo), Buffer.from(data, 'base64'))
    }
  }
  return written
}

/** What publishing with the other side gives, right after the result of the ticket. */
function withSentences(blocks: Block[], model: ReportModel, id: string): Block[] {
  const sentences = jointSentences(model.conjuntos ?? [], id)
  if (!sentences.length) return blocks
  const at = blocks.findIndex((block) => block.tipo === 'titulo' && block.texto === 'Resultado')
  const added = sentences.map((text) => paragraph(text))
  return at < 0 ? [...blocks, ...added] : blocks.toSpliced(at + 2, 0, ...added)
}

/** Blocks of every ticket, by finding ID: one per proven correction, of the API or the screen. */
export function ticketBlocks(model: ReportModel): [string, Block[]][] {
  const api = model.achados.flatMap((finding): [string, Block[]][] => {
    const { achado, chamado, comparacao } = finding
    if (!chamado || !comparacao) return []
    const links = relatedBlocks(relationsOf(model, achado.id))
    const ticket = withSentences(buildTicket(finding, comparacao), model, achado.id)
    return [[achado.id, [...ticket, ...links]]]
  })
  const screen = (model.telas?.achados ?? [])
    .filter((finding) => finding.chamado)
    .map((finding): [string, Block[]] => {
      const ticket = buildScreenTicket(finding, relationsOf(model, finding.achado.id))
      return [finding.achado.id, withSentences(ticket, model, finding.achado.id)]
    })
  return [...api, ...screen]
}

/** Complete server diffs, which a ticket cites when it cuts them. */
async function writeServerDiffs(model: ReportModel, evidence: string): Promise<string[]> {
  const written: string[] = []
  for (const { chamado, servidor } of model.telas?.achados ?? []) {
    if (!chamado || !servidor) continue
    const file = path.join(evidence, servidor.arquivo)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, servidor.diff)
    written.push(file)
  }
  return written
}

/** Tickets of an earlier run must not survive; files the report did not write stay. */
async function writeTickets(model: ReportModel, evidence: string): Promise<string[]> {
  await removeGenerated(evidence)
  const folder = path.join(evidence, 'chamados')
  const tickets: string[] = []
  const written = await writeServerDiffs(model, evidence)
  for (const [id, blocks] of ticketBlocks(model)) {
    const file = path.join(folder, `${id}.md`)
    await mkdir(folder, { recursive: true })
    await writeFile(file, renderMarkdown(blocks))
    written.push(file, ...(await writePictures(blocks, folder)))
    tickets.push(file)
  }
  await recordGenerated(evidence, written)
  return tickets
}

/**
 * Validate the findings against the sources and the mission evidence, then write the structured
 * result, the summary, the dashboard and one ticket per proven improvement.
 * Throws `ReportError` with every problem, before writing anything.
 */
export async function renderReports(
  loaded: ReportMission,
  achadosPath: string,
): Promise<ReportFiles> {
  const model = await loadModel(loaded, achadosPath)
  const avisos = [...nameWarnings(model), ...(await markScreens(model))]
  const output = (name: string) => path.join(loaded.dir, name)
  const chamados = await writeTickets(model, loaded.dir)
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
