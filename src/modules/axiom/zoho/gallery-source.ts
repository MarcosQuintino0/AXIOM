import { createHash } from 'node:crypto'

import type { Attachment, Board, ItemRecord } from './board-model.js'
import type { GallerySource, Picture } from './gallery.js'
import { defaultLimits, mediaId } from './media/model.js'

/** Never put download URLs or raw resource identifiers into the ticket or agent context. */
const embedded = new WeakMap<string[], Picture[]>()
const attached = new WeakMap<Attachment, Picture>()

/** Keep fingerprints of embedded pictures alongside the exact description that supplied them. */
export function rememberDescription(labels: string[], raw: unknown) {
  if (!labels.length || typeof raw !== 'string') return
  const pictures: Picture[] = []
  const tags = raw.slice(0, 200_000).matchAll(/<img\b[^>]*>/gi)
  for (const [tag] of tags) {
    const src = /\ssrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
    const id = src && mediaId(src.replaceAll('&amp;', '&'))
    if (id)
      pictures.push({ kind: 'inline', id, label: `Imagem ${pictures.length + 1} da descrição` })
  }
  embedded.set(labels, pictures)
}

/** Only a supported attachment belonging to this item may become a gallery picture. */
export function rememberAttachment(file: Attachment, raw: Record<string, unknown>, item: string) {
  if (raw.TASK_ID !== item || !/^(?:png|jpe?g)$/.test(file.extension)) return
  const resource = raw.RESOURCE_ID
  if (typeof resource !== 'string' || !/^[\w-]{1,200}$/.test(resource)) return
  const size = Number(raw.SIZE)
  if (!Number.isSafeInteger(size) || size <= 0 || size > defaultLimits.imageBytes) return
  const id = createHash('sha256').update(resource).digest('hex')
  attached.set(file, { kind: 'attachment', label: file.name, size, id })
}

/** Names of the attachments and pictures of one item whose content nobody opened yet. */
export function unopened(
  { attachments, images }: Pick<ItemRecord, 'attachments' | 'images'>,
  opened: ReadonlySet<string>,
) {
  const files = attachments.filter((file) => !opened.has(attached.get(file)?.id ?? ''))
  const known = embedded.get(images) ?? []
  const closed = known.filter(({ id }) => !opened.has(id))
  // A picture that came without an address that AXIOM knows cannot be told apart from the others.
  const inText =
    closed.length === known.length
      ? images
      : [
          ...closed.map(({ label }) => label),
          ...images.slice(known.length).map(() => 'Outra imagem da descrição'),
        ]
  return [...files.map(({ name }) => name), ...inText]
}

/** Resolve the current ticket into browser inputs without retaining a signed link. */
export function gallerySource(
  board: Pick<Board, 'team' | 'project'>,
  item: Pick<ItemRecord, 'id' | 'number' | 'images' | 'attachments'>,
): GallerySource {
  const workspace = board.team.workspace
  const target = {
    workspace,
    projectNo: String(board.project.number),
    itemNo: String(item.number),
    itemId: item.id,
  }
  const pictures = [...(embedded.get(item.images) ?? [])]
  for (const file of item.attachments) {
    const picture = attached.get(file)
    if (picture) pictures.push(picture)
  }
  const unique = new Map(pictures.map((p) => [p.id, p]))
  return { target, pictures: [...unique.values()].slice(0, defaultLimits.images) }
}
