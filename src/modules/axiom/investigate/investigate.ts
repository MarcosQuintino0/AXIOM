/*
 * One investigation from the request to the opinion, without anyone in the middle. The original
 * repositories are only read, and everything disposable is removed at the end.
 */
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Launcher } from '../advisor.js'
import { converse } from './agent.js'
import { fingerprint } from './copies.js'
import {
  checkPlaces,
  equip,
  type Equipment,
  type EquipmentSettings,
  type RoomRequest,
} from './equipment.js'
import { firstMessage } from './guide.js'
import { type Report, reportOf } from './report.js'
import { reportText } from './report-text.js'
import type { Room } from './room.js'

export type { OldTicket } from './equipment.js'
export interface InvestigationRequest extends RoomRequest {
  /** Identifier of the registered product. */
  product: string
  /** Ticket or free text, exactly as the person wrote it. */
  request: string
  /** Text of the team. The default comes with AXIOM. */
  instruction?: string | undefined
}
export interface InvestigationSettings extends EquipmentSettings {
  launcher?: Launcher
  model?: string
  effort?: string
  signal?: AbortSignal
}

const following = (pending: readonly string[]) =>
  `A AXIOM conferiu o que você deixou e ainda falta:\n${pending.map((it) => `- ${it}`).join('\n')}\nContinue e rode \`conferir\` até o parecer ser aceito. Se não der para provar, o veredito é inconclusivo.`

/** The same unresolved list twice means that insisting does not help. */
function insist(room: Room) {
  let last = ''
  return () => {
    const now = room.pending.join('\n')
    if (!now || now === last) return undefined
    last = now
    return following(room.pending)
  }
}

/** Hand over the request and wait for an opinion that the record supports. */
async function talk(
  request: InvestigationRequest,
  settings: InvestigationSettings,
  { folder, recipe, room }: Equipment,
) {
  const names = request.sources.map(({ name }) => name)
  const { pictures } = request
  const first = firstMessage({
    request: request.request,
    repositories: names,
    recipe,
    knowledge: request.knowledge !== undefined,
    tickets: request.tickets.length,
    pictures: pictures ? readdirSync(pictures).toSorted() : [],
    instruction: request.instruction,
  })
  writeFileSync(join(request.output, 'pedido.md'), first)
  return converse(
    {
      room: folder,
      log: request.output,
      model: settings.model ?? 'claude-sonnet-5-6',
      effort: settings.effort ?? 'medium',
      first,
      next: insist(room),
      signal: settings.signal ?? new AbortController().signal,
    },
    settings.environment,
    settings.launcher,
  )
}

const stateOf = async ({ sources }: InvestigationRequest) =>
  (await Promise.all(sources.map(({ folder }) => fingerprint(folder)))).join()

/** Films take most of the space, and the opinion only shows the ones of the last run of each test. */
function dropFilms(output: string, { tests }: Report) {
  const shown = new Set(tests.flatMap(({ files }) => files))
  const proofs = join(output, 'provas')
  if (!existsSync(proofs)) return
  for (const name of readdirSync(proofs, { recursive: true, encoding: 'utf8' })) {
    const file = `provas/${name.replaceAll('\\', '/')}`
    if (file.endsWith('.webm') && !shown.has(file)) rmSync(join(output, file), { force: true })
  }
}

/** The opinion is already in the folder, so a file that another program holds must not take it away. */
function tidy(
  room: Room,
  output: string,
  report: Report,
  onProgress: InvestigationSettings['onProgress'],
) {
  const steps = [() => room.pending.length || room.keepTests(), () => dropFilms(output, report)]
  for (const step of steps)
    try {
      step()
    } catch (error) {
      onProgress?.(
        `Não deu para arrumar tudo: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
}

/** Investigate one request. */
export async function investigate(
  request: InvestigationRequest,
  settings: InvestigationSettings = {},
): Promise<Report> {
  checkPlaces(request)
  const before = await stateOf(request)
  const equipment = await equip(request, settings)
  const { room, recipe, egress } = equipment
  try {
    settings.signal?.throwIfAborted()
    await room.open()
    settings.signal?.throwIfAborted()
    settings.onProgress?.('Entendendo o pedido e procurando a entrega')
    const spent = await talk(request, settings, equipment)
    const report = reportOf({
      room,
      product: request.product,
      request: request.request,
      root: request.output,
      spent,
      refused: egress.refused(),
      turnedOff: recipe?.turnedOff ?? [],
      untouched: (await stateOf(request)) === before,
    })
    writeFileSync(join(request.output, 'parecer.json'), JSON.stringify(report, undefined, 2))
    writeFileSync(join(request.output, 'parecer.md'), reportText(report))
    tidy(room, request.output, report, settings.onProgress)
    return report
  } finally {
    // The opinion is already in the folder. What could not be removed must not take it away.
    for (const problem of await equipment.close())
      settings.onProgress?.(`Não deu para limpar tudo: ${problem}`)
  }
}
