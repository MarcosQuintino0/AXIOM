import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'

import { insideFile, lines, readText } from './files.js'

export type Attachment =
  | { tipo: 'imagem'; dados: string }
  | { tipo: 'texto'; trecho: string; totalDeTestes?: string }
  | { tipo: 'outro' }

const images: Record<string, string> = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg' }
const imageLimit = 3 * 1024 * 1024
const excerptLines = 30
/** Final line of a Maven test run; the lines of each class end with "-- in Class". */
const testTotal = /Tests run: \d+, Failures: \d+, Errors: \d+, Skipped: \d+\s*$/

/** Read an agent evidence file as something that can be shown inside a report. */
export async function loadAttachment(folder: string, relative: string): Promise<Attachment> {
  const file = await insideFile(folder, relative)
  if (file === null) return { tipo: 'outro' }
  const image = images[path.extname(file).toLowerCase()]
  if (image) {
    if ((await stat(file)).size > imageLimit) return { tipo: 'outro' }
    const data = await readFile(file)
    return { tipo: 'imagem', dados: `data:image/${image};base64,${data.toString('base64')}` }
  }
  const text = await readText(file)
  if (text === null) return { tipo: 'outro' }
  const all = lines(text.trimEnd())
  const rest = all.length - excerptLines
  const tail = rest > 0 ? [`(mais ${rest} linhas no arquivo)`] : []
  const total = all.findLast((line) => testTotal.test(line))
  return {
    tipo: 'texto',
    trecho: [...all.slice(0, excerptLines), ...tail].join('\n'),
    ...(total ? { totalDeTestes: total.trim() } : {}),
  }
}

const terminalCodes = new RegExp(String.raw`${String.fromCharCode(27)}\[[0-9;?]*[A-Za-z]`, 'g')
const marker = 'Resumo da medição'
const relevant = /http_req_duration|http_req_failed|http_reqs|checks|dropped_iterations|p\(9\d\)/
const crossed = /level=error.*threshold/

/** The block the k6 project prints at the end, plus any crossed threshold. */
function summaryBlock(all: string[]): string[] {
  const start = all.findLastIndex((line) => line.startsWith(marker))
  if (start < 0) return []
  const rest = all.slice(start)
  const end = rest.findIndex((line) => !line.trim() || line.startsWith('running ('))
  return [
    ...rest.slice(0, end < 0 ? rest.length : end),
    ...all.filter((line) => crossed.test(line)),
  ]
}

/**
 * Measured lines of a k6 log, copied without changes: the project summary when it is there, else
 * the metric lines, else the last lines.
 */
export async function loadLog(folder: string, relative: string): Promise<string | null> {
  const file = await insideFile(folder, relative)
  if (file === null) return null
  const text = await readText(file)
  if (text === null) return null
  const all = lines(text.replace(terminalCodes, '').trimEnd())
  const summary = summaryBlock(all)
  if (summary.length) return summary.join('\n')
  const chosen = all.filter((line) => relevant.test(line))
  return (chosen.length ? chosen : all).slice(-20).join('\n')
}
