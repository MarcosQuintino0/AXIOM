/** The report only removes what an earlier run of it wrote: other files stay where they are. */
import { readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { isRecord } from '../../../contracts/record.js'
import { SERVER_FOLDER } from './server-change.js'

const MANIFEST = '.gerados-do-relatorio.json'
const OWN = ['chamados', SERVER_FOLDER]

async function json(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown
  } catch {
    return null
  }
}

/** Only files inside the folders of the report, whatever the manifest says. */
const owned = (file: unknown): file is string =>
  typeof file === 'string' &&
  OWN.includes(file.split('/')[0]!) &&
  !file.split(/[/\\]/).includes('..')

const listed = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** Tickets of a report made before the manifest existed, with the pictures they show. */
async function earlierTickets(evidence: string): Promise<string[]> {
  const result = await json(path.join(evidence, 'resultado.json'))
  if (!isRecord(result)) return []
  const tickets = [...listed(result.achados), ...listed(result.achados_de_tela)]
    .map((item) => (isRecord(item) ? item.chamado : null))
    .filter(owned)
  const pictures: string[] = []
  for (const ticket of tickets) {
    const text = await readFile(path.join(evidence, ticket), 'utf8').catch(() => '')
    for (const [, image] of text.matchAll(/(?:\]\(|está em )(imagens\/[\w.-]+?\.(?:png|jpe?g))/g))
      pictures.push(`chamados/${image!}`)
  }
  return [...tickets, ...pictures]
}

/** Remove the files of the previous report, and the folders that become empty. */
export async function removeGenerated(evidence: string): Promise<void> {
  const manifest = await json(path.join(evidence, MANIFEST))
  const files = manifest === null ? await earlierTickets(evidence) : listed(manifest)
  for (const file of files.filter(owned)) await rm(path.join(evidence, file), { force: true })
  for (const folder of ['chamados/imagens', ...OWN])
    await rmdir(path.join(evidence, folder)).catch(() => {
      // Missing, or holding files that are not from the report.
    })
}

/** Keep the list of what this report wrote, as paths relative to the evidence folder. */
export async function recordGenerated(evidence: string, files: readonly string[]): Promise<void> {
  const relative = files.map((file) => path.relative(evidence, file).replaceAll('\\', '/'))
  const list = [...new Set(relative)].sort()
  await writeFile(path.join(evidence, MANIFEST), `${JSON.stringify(list, null, 2)}\n`)
}
