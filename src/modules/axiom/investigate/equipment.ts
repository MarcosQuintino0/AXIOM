/*
 * The disposable room of one investigation: copies, versions, browser, closed internet and door.
 * The proof of a recipe uses the same room, so what works there works here.
 */
import { cpSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { type BrowserServer, chromium } from 'playwright'

import { childEnvironment } from '../advisor.js'
import { clean, contains } from './copies.js'
import { openDoor } from './door.js'
import { closeEgress } from './egress.js'
import { copySkills } from './guide.js'
import type { Kind } from './opinion.js'
import { loadRecipe } from './recipe.js'
import { Room, type Source } from './room.js'
import { writeIndex } from './rules.js'
import { SavedTests } from './saved.js'

export interface OldTicket {
  /** Code of the ticket, used as the name of the file. */
  code: string
  text: string
}
/** What the room needs to know. */
export interface RoomRequest {
  sources: readonly Source[]
  /** Known when the request is a ticket of the queue. */
  kind?: Kind | undefined
  /** Folder with the recipe. Without a recipe the investigation only reads. */
  recipe: string
  /** Folder of the approved knowledge, or undefined. */
  knowledge: string | undefined
  tickets: readonly OldTicket[]
  /** Folder with the pictures of the ticket that are already in this computer, or undefined. */
  pictures?: string | undefined
  /** Folder of the saved tests of this product. */
  saved: string
  /** New folder that keeps the opinion and its evidence. */
  output: string
}
export interface EquipmentSettings {
  environment?: NodeJS.ProcessEnv
  onProgress?: (text: string) => void
}

/** The browser opens once, only if a test asks for a screen, and has the same closed internet. */
class Screen {
  private server: Promise<BrowserServer> | undefined
  constructor(private readonly proxy: string) {}
  readonly address = async () => {
    // Playwright also sends this computer to the proxy, unless it is in the list.
    const proxy = { server: this.proxy, bypass: '127.0.0.1,localhost' }
    this.server ??= chromium.launchServer({ host: '127.0.0.1', proxy })
    return (await this.server).wsEndpoint()
  }
  async close() {
    const server = await this.server?.catch(() => undefined)
    await server?.close()
  }
}

/** Variables of the computer that a product needs to run. The session of the agent never goes. */
function productEnvironment(source: NodeJS.ProcessEnv) {
  const all = childEnvironment(source, process.platform)
  return Object.fromEntries(
    Object.entries(all).filter(([name]) => !/^(?:CODEX|CLAUDE)_/i.test(name)),
  )
}

function furnish(folder: string, { knowledge, tickets, pictures }: RoomRequest) {
  for (const name of ['trabalho', 'chamados']) mkdirSync(join(folder, name), { recursive: true })
  copySkills(folder)
  if (knowledge) {
    cpSync(knowledge, join(folder, 'acervo'), { recursive: true })
    writeIndex(join(folder, 'acervo'))
  }
  if (pictures) cpSync(pictures, join(folder, 'imagens'), { recursive: true })
  for (const { code, text } of tickets)
    writeFileSync(join(folder, 'chamados', `${code.replaceAll(/[^\w-]/g, '_')}.md`), text)
}

/** The evidence never goes inside the product nor over another investigation. */
export function checkPlaces({ output, sources }: RoomRequest) {
  for (const { folder } of sources)
    if (contains(folder, output))
      throw new Error('A investigação não pode ficar dentro do produto.')
  mkdirSync(output, { recursive: true })
  if (readdirSync(output).length) throw new Error('A pasta da investigação já tem arquivos.')
}

/** Open what one investigation uses. Closing undoes it in the opposite order. */
export async function equip(request: RoomRequest, settings: EquipmentSettings = {}) {
  const { output, sources } = request
  const folder = join(output, 'sala')
  furnish(folder, request)
  const recipe = loadRecipe(request.recipe)
  const egress = await closeEgress()
  const screen = new Screen(egress.address)
  const room = new Room({
    folder,
    sources,
    recipe,
    kind: request.kind,
    saved: new SavedTests(request.saved),
    knowledge: request.knowledge ? [join(folder, 'acervo')] : [],
    bench: {
      env: productEnvironment(settings.environment ?? process.env),
      offline: egress.env,
      browser: screen.address,
    },
    onProgress: settings.onProgress ?? (() => undefined),
  })
  const door = await openDoor(folder, (name, args) => room.command(name, args))
  /** Each part closes even when another one fails. Returns what went wrong. */
  const close = async () => {
    const problems: string[] = []
    const parts = [door.close, () => room.close(), () => screen.close(), egress.close]
    for (const part of [...parts, () => clean(output)])
      try {
        await part()
      } catch (error) {
        problems.push(error instanceof Error ? error.message : String(error))
      }
    return problems
  }
  return { folder, recipe, room, egress, close }
}
/** Room, recipe and network of one investigation, with the way to close them. */
export type Equipment = Awaited<ReturnType<typeof equip>>
