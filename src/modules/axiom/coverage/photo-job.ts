/** Takes and keeps the pictures of the screens, one at a time, in the folder of AXIOM. */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Browser } from 'playwright'

import { openBrowser } from '../failure-lab/runner.js'
import { Refusal } from '../missions/model.js'
import { imageMime } from '../zoho/media/image.js'
import { codeDigest } from './check.js'
import type { Coverage } from './engine.js'
import type { Area, Photo } from './model.js'
import { fitsScreen, isOpenPath, PhotoFailure, photograph } from './photo.js'

const texts = {
  base: 'Cadastre o endereço local do produto para fotografar as telas.',
  running: 'As telas já estão sendo fotografadas.',
  none: 'Nenhuma tela pode ser fotografada sem um código na barra de endereço. Abra a tela e informe o endereço.',
  path: 'Escreva um endereço desta tela, começando com barra e sem parâmetros.',
  unknown: 'Não foi possível fotografar a tela.',
}
const maxScreens = 60

export interface PhotoProgress {
  done: number
  total: number
  /** Why each screen has no picture, by area. */
  problems: Record<string, string>
}

export class PhotoJob {
  private controller: AbortController | undefined
  private task: Promise<void> | undefined
  private readonly folder: string
  progress: PhotoProgress = { done: 0, total: 0, problems: {} }

  constructor(
    private readonly owner: Coverage,
    folder: string,
    product: string,
  ) {
    this.folder = join(folder, 'coverage', product)
  }

  get running() {
    return !!this.controller
  }

  /** Address that opens a screen, or undefined when a part of it is still unknown. */
  addressOf(area: Area) {
    const path = this.owner.map?.paths[area.id] ?? area.path
    return area.layer === 'frontend' && path && !isOpenPath(path) ? path : undefined
  }

  /** Picture of one screen, with an optional address typed by the person. */
  startOne(id: string, typed: string) {
    const map = this.owner.need()
    const area = map.areas.find((item) => item.id === id && item.layer === 'frontend' && item.path)
    if (!area) return false
    const path = typed.trim()
    if (path && !fitsScreen(area.path, path)) throw new Refusal(texts.path)
    if (path) {
      map.paths[id] = path
      this.owner.save()
    }
    if (!this.addressOf(area)) throw new Refusal(texts.path)
    this.start([area])
    return true
  }
  /** Pictures of every screen that has a complete address. */
  startAll() {
    const areas = this.owner.need().areas.filter((area) => this.addressOf(area))
    if (!areas.length) throw new Refusal(texts.none)
    this.start(areas.slice(0, maxScreens))
  }

  private start(areas: Area[]) {
    if (!this.owner.base) throw new Refusal(texts.base)
    if (this.running) throw new Refusal(texts.running)
    const controller = new AbortController()
    this.controller = controller
    this.progress = { done: 0, total: areas.length, problems: {} }
    this.task = this.run(areas, controller.signal)
      .catch((error: unknown) => {
        const text = error instanceof Error && /navegador/.test(error.message) ? error.message : ''
        for (const area of areas) this.progress.problems[area.id] ??= text || texts.unknown
      })
      .finally(() => {
        this.controller = undefined
      })
  }

  private async run(areas: Area[], signal: AbortSignal) {
    const version = this.owner.need().version
    const { files } = this.owner.material ?? (await this.owner.read())
    const browser = await (this.owner.options.browser ?? openBrowser)()
    try {
      for (const area of areas) {
        if (signal.aborted || this.owner.map?.version !== version) return
        await this.shoot(browser, area, codeDigest(files)).catch((error: unknown) => {
          this.progress.problems[area.id] =
            error instanceof PhotoFailure ? error.message : texts.unknown
        })
        this.progress.done++
      }
    } finally {
      await browser.close()
    }
  }

  private async shoot(browser: Browser, area: Area, code: string) {
    const path = this.addressOf(area) ?? area.path
    const { body, width, height, boxes } = await photograph(browser, this.owner.base, path)
    if (imageMime(body) !== 'image/png') throw new PhotoFailure(texts.unknown)
    const id = randomUUID()
    mkdirSync(this.folder, { recursive: true, mode: 0o700 })
    writeFileSync(this.fileOf(id), body, { flag: 'wx', mode: 0o600 })
    const map = this.owner.need()
    const before = map.photos[area.id]
    const at = new Date().toISOString()
    map.photos[area.id] = { id, at, path, width, height, boxes, code }
    this.owner.save()
    if (before) rmSync(this.fileOf(before.id), { force: true })
  }

  private fileOf(id: string) {
    return join(this.folder, `${id}.png`)
  }
  /** The picture of an identifier that is in the map. Any other name is refused. */
  read(id: string): Buffer | undefined {
    const known = Object.values(this.owner.map?.photos ?? {}).some((photo) => photo.id === id)
    if (!known) return undefined
    try {
      const body = readFileSync(this.fileOf(id))
      return imageMime(body) === 'image/png' ? body : undefined
    } catch {
      return undefined
    }
  }
  /** Whether the code of the screens changed after the picture. */
  outdated(photo: Photo) {
    return !!this.owner.material && photo.code !== codeDigest(this.owner.material.files)
  }
  async stop() {
    this.controller?.abort()
    await this.task
  }
}
