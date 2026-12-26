/** Pieces of the evidence pages. Parameters ending in `Html` are trusted markup. */
import { esc, join } from './html.js'
import { lucide } from './lucide.js'
import { disclosure } from './v2-detail.js'

export interface StageMedia {
  kind: 'video' | 'image'
  /** Address of the bytes. */
  src: string
  label: string
  width: number
  height: number
  /** Image shown before the video plays. */
  poster?: string | undefined
}

const size = ({ width, height }: StageMedia) =>
  width > 0 && height > 0 ? ` width="${Number(width)}" height="${Number(height)}"` : ''

function player(media: StageMedia) {
  if (media.kind === 'image')
    return `<a class="v2-zoom" href="${esc(media.src)}" target="_blank" rel="noopener" aria-label="${esc(`Abrir em tamanho real: ${media.label}`)}"><img src="${esc(media.src)}" alt="${esc(media.label)}"${size(media)}></a>`
  const poster = media.poster ? ` poster="${esc(media.poster)}"` : ''
  return `<video id="player" controls playsinline preload="metadata" aria-label="${esc(media.label)}" src="${esc(media.src)}"${poster}${size(media)}></video>`
}

export interface StageProps {
  media: StageMedia
  /** Neighbours in the order of the steps. */
  previous?: string | undefined
  next?: string | undefined
  download: string
}

/** The recording or one image, as large as the page allows. */
export function stage({ media, previous, next, download }: StageProps) {
  const step = (address: string | undefined, label: string, icon: 'arrow-left' | 'arrow-right') =>
    address
      ? `<a class="v2-btn v2-outline v2-compact" href="${esc(address)}">${lucide(icon, 16)}${label}</a>`
      : ''
  const failed =
    '<p class="v2-media-failed" role="alert" hidden>Não foi possível abrir este arquivo. Recarregue a página. Os dados da execução continuam abaixo.</p>'
  const bar = join(
    step(previous, 'Anterior', 'arrow-left'),
    step(next, 'Próxima', 'arrow-right'),
    `<a class="v2-link" href="${esc(download)}">${lucide('arrow-down-to-line', 16)}Baixar</a>`,
  )
  return `<figure class="v2-stage" id="stage" tabindex="-1">${player(media)}${failed}<figcaption><strong>${esc(media.label)}</strong><span class="v2-stage-bar">${bar}</span></figcaption></figure>`
}

export interface Frame {
  href: string
  label: string
  /** Address of the thumbnail. The recording may not have one. */
  image?: string | undefined
  video?: boolean
  current: boolean
}

/** Everything that was recorded, in order. Each item opens on the stage. */
export function film(frames: Frame[]) {
  const item = ({ href, label, image, video, current }: Frame) => {
    const picture = image ? `<img src="${esc(image)}" alt="" loading="lazy">` : ''
    const sign = video ? `<span class="v2-film-play">${lucide('play', 18)}</span>` : ''
    return `<li><a href="${esc(href)}"${current ? ' aria-current="true"' : ''}><span class="v2-film-image">${picture}${sign}</span><span>${esc(label)}</span></a></li>`
  }
  return `<ol class="v2-film" aria-label="Gravação e imagens das etapas">${frames.map(item).join('')}</ol>`
}

export interface CaseCard {
  href: string
  title: string
  detail: string
  /** Last image of the execution. */
  image?: string | undefined
  video: boolean
  markHtml: string
}

/** One picture for each case. The whole card is the link to its evidence. */
export function gallery(cards: CaseCard[]) {
  const card = ({ href, title, detail, image, video, markHtml }: CaseCard) => {
    const picture = image
      ? `<img src="${esc(image)}" alt="" loading="lazy">`
      : lucide('eye-off', 25)
    const sign = video ? `<span class="v2-film-play">${lucide('play', 18)}</span>` : ''
    return `<li><a href="${esc(href)}"><span class="v2-film-image">${picture}${sign}</span><strong>${esc(title)}</strong><small>${esc(detail)}</small>${markHtml}</a></li>`
  }
  return `<ul class="v2-gallery">${cards.map(card).join('')}</ul>`
}

export interface Moment {
  label: string
  /** What is special about how it was done. */
  notes: string[]
  /** Moment in the video, in milliseconds. */
  at?: number | undefined
}

function videoTime(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Steps of the execution. With a video on the stage, each one leads to its moment. */
export function moments(items: Moment[]) {
  const item = ({ label, notes, at }: Moment) => {
    const small = notes.map((text) => `<small>${esc(text)}</small>`).join('')
    const text = `<span class="v2-moment-text"><span>${esc(label)}</span>${small}</span>`
    if (at === undefined) return `<li><div class="v2-moment">${text}</div></li>`
    return `<li><button type="button" class="v2-moment" data-seek="${Number(at)}">${text}<span class="v2-moment-time"><span class="sr">Ver no vídeo em </span>${videoTime(at)}</span></button></li>`
  }
  return `<ol class="v2-moments">${items.map(item).join('')}</ol>`
}

export interface Change {
  name: string
  before: string
  after: string
}

/** Values that an execution changed in one record. */
export function changes(title: string, items: Change[], same: string) {
  const row = ({ name, before, after }: Change) =>
    `<tr><th scope="row">${esc(name)}</th><td>${esc(before)}</td><td><strong>${esc(after)}</strong></td></tr>`
  const table = items.length
    ? `<table class="v2-changes"><caption class="sr">${esc(title)}</caption><thead><tr><th scope="col">Dado</th><th scope="col">Antes</th><th scope="col">Depois</th></tr></thead><tbody>${items.map(row).join('')}</tbody></table>`
    : '<p>Nada mudou neste registro.</p>'
  const rest = same ? `<p class="v2-quiet">Sem mudança: ${esc(same)}</p>` : ''
  return `<h3>${esc(title)}</h3>${table}${rest}`
}

export interface ExchangeProps {
  id: string
  /** Method and path. */
  title: string
  /** Status and time. */
  detail: string
  request: Record<string, string>
  response: Record<string, string>
}

function fieldsOf(title: string, values: Record<string, string>) {
  const items = Object.entries(values)
    .map(([name, value]) => `<div><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`)
    .join('')
  return `<div><h4>${title}</h4>${items ? `<dl>${items}</dl>` : '<p class="v2-quiet">Sem campos.</p>'}</div>`
}

/** One request of the page of the product, closed until asked. */
export const exchange = ({ id, title, detail, request, response }: ExchangeProps) =>
  disclosure(
    { id, label: `${title} · ${detail}`, kind: 'raw' },
    `<div class="v2-exchange">${fieldsOf('Enviado', request)}${fieldsOf('Recebido', response)}</div>`,
  )

export interface AttachmentProps {
  id: string
  label: string
  detail: string
  selected: boolean
  available: boolean
  image?: string | undefined
}

/** One evidence that may go along. An unavailable one says why and cannot be marked. */
export function attachment({ id, label, detail, selected, available, image }: AttachmentProps) {
  const marked = selected ? ' checked' : ''
  const picture = image
    ? `<img src="${esc(image)}" alt="" loading="lazy">`
    : lucide('paperclip', 18)
  return `<label class="v2-attachment"><input type="checkbox" name="attachments" value="${esc(id)}"${available ? marked : ' disabled'}><span class="v2-attachment-image">${picture}</span><span><strong>${esc(label)}</strong><small>${esc(detail)}</small></span></label>`
}

/** A preference that is on or off, with its consequence. */
export const toggle = (props: { name: string; label: string; text: string; on: boolean }) =>
  `<label class="v2-toggle"><input type="checkbox" name="${esc(props.name)}" value="1"${props.on ? ' checked' : ''}><span><strong>${esc(props.label)}</strong><small>${esc(props.text)}</small></span></label>`
