import { randomUUID } from 'node:crypto'

import {
  forgetMedia,
  loginMedia,
  type MediaImage,
  type MediaRef,
  type MediaTarget,
  readMedia,
} from './media/index.js'

export interface Picture extends MediaRef {
  label: string
}

/** Derived only from the selected board and the current API response. */
export interface GallerySource {
  target: MediaTarget
  pictures: Picture[]
  checkVersion?: boolean
  revision?: string
}

export interface Thumbnail {
  key: string
  label: string
  kind: Picture['kind']
}

const driver = { loginMedia, readMedia, forgetMedia }
type Collection = {
  versions: string[]
  scope: string
  rows: Thumbnail[]
  files: Map<string, MediaImage>
}

function scopeOf({ target, pictures, revision }: GallerySource) {
  const { workspace, projectNo, itemNo, itemId } = target
  return JSON.stringify([
    workspace,
    projectNo,
    itemNo,
    itemId,
    revision,
    pictures.map((p) => [p.kind, p.id, p.size]),
  ])
}

/** Keep only one item's bytes per product. A local URL cannot ask Zoho to download anything. */
export class Gallery {
  #active: AbortController | undefined
  #pending: Promise<void> | undefined
  #collection: Collection | undefined
  #clearing = false

  constructor(
    private readonly folder: string,
    private readonly product: string,
    private readonly client = driver,
  ) {}

  rows(source: GallerySource): readonly Thumbnail[] {
    return this.#collection?.scope === scopeOf(source) ? this.#collection.rows : []
  }

  versions(source: GallerySource): readonly string[] {
    return this.#collection?.scope === scopeOf(source) ? this.#collection.versions : []
  }

  get(source: GallerySource, key: string) {
    if (this.#collection?.scope === scopeOf(source)) return this.#collection.files.get(key)
    return undefined
  }

  async load(source: GallerySource, login: boolean) {
    if (this.#active || this.#clearing) throw new Error('busy')
    const controller = new AbortController()
    this.#active = controller
    this.#collection = undefined
    try {
      this.#pending = this.#collect(source, login, controller.signal)
      await this.#pending
    } finally {
      this.#active = undefined
      this.#pending = undefined
    }
  }

  async #collect(source: GallerySource, login: boolean, signal: AbortSignal) {
    const { folder, product, client } = this
    const { target, pictures } = source
    if (login) await client.loginMedia(folder, product, target, signal)
    signal.throwIfAborted()
    const versions: string[] = []
    const images = await client.readMedia(
      folder,
      product,
      { target, refs: pictures, releases: source.checkVersion ? versions : undefined },
      signal,
    )
    signal.throwIfAborted()
    const rows: Thumbnail[] = []
    const files = new Map<string, MediaImage>()
    for (const picture of pictures) {
      const found = images.find((i) => i.id === picture.id)
      if (!found) continue
      const key = randomUUID()
      files.set(key, found)
      rows.push({ key, label: picture.label, kind: picture.kind })
    }
    this.#collection = { scope: scopeOf(source), rows, files, versions }
  }

  async close() {
    this.#active?.abort()
    this.#collection = undefined
    await this.#pending?.catch(() => undefined)
  }

  /** Wait until no login can overwrite the removal. */
  async forget() {
    if (this.#clearing) throw new Error('busy')
    this.#clearing = true
    try {
      await this.close()
      await this.client.forgetMedia(this.folder, this.product)
    } finally {
      this.#clearing = false
    }
  }
}
