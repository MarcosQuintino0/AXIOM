/** Real picture of a screen, with the field of the case in evidence when its label is known. */
import type { Area, Case, Photo } from '../coverage/model.js'
import { isOpenPath } from '../coverage/photo.js'
import { mentions } from '../coverage/words.js'
import { esc, href, lucide, v2Link } from '../design/components.js'
import { when } from '../format.js'
import { type CoverageProps, mapForm } from './coverage-parts.js'

/** Highlight at most two distinct controls to keep the picture legible. */
function highlighted(photo: Photo, text: string) {
  return photo.boxes
    .filter((item) => mentions(text, item.label) === 1)
    .toSorted((a, b) => b.label.length - a.label.length)
    .filter((item, index, rows) => rows.findIndex((row) => row.label === item.label) === index)
    .slice(0, 2)
}

const percent = (value: number) => `${(value * 100).toFixed(2)}%`

function picture({ map }: CoverageProps, photo: Photo, area: Area, text: string) {
  const fields = highlighted(photo, text)
  const field = fields.map((item) => item.label).join(' e ')
  const spot = fields
    .map(
      ({ box: [left, top, width, height] }) =>
        `<i class="v2-cov-spot" style="left:${percent(left)};top:${percent(top)};width:${percent(width)};height:${percent(height)}"></i>`,
    )
    .join('')
  const address = href('coverage-photo', { id: photo.id, version: map.version })
  const alt = `Tela ${area.name}${field ? `, com destaque em ${field}` : ''}`
  const html = `<a class="v2-cov-shot" href="${esc(address)}" data-zoom="${esc(area.name)}" aria-label="Ampliar ${esc(alt)}"><span class="v2-cov-frame"><img src="${esc(address)}" width="${photo.width}" height="${photo.height}" alt="${esc(alt)}">${spot}</span><span class="v2-cov-zoom">${lucide('zoom-in', 17)}Ampliar</span></a>`
  return { html, field }
}

/** Where and when the picture was taken, and whether the code changed after it. */
export function photoOrigin({ coverage, map }: CoverageProps, photo: Photo) {
  const old = coverage.photos.outdated(photo)
    ? ' · O código do frontend mudou depois desta foto'
    : ''
  return `Versão ${map.version} · ${photo.path} · ${when(photo.at)}${old}`
}

/** Button that takes the picture. A screen with a code in its address asks for one. */
export function photoForm(props: CoverageProps, area: Area) {
  const { coverage, map } = props
  if (!coverage.base)
    return `<p class="v2-fine">Cadastre o endereço local do produto para fotografar esta tela. ${v2Link({ href: href('products'), label: 'Abrir produtos', kind: 'link' })}</p>`
  if (coverage.photos.running)
    return `<p class="v2-fine" role="status">Fotografando as telas do produto…</p>`
  const open = isOpenPath(area.path)
  const value = map.paths[area.id] ?? ''
  const bodyHtml = open
    ? `<label class="v2-cov-field"><span>Endereço desta tela</span><input class="input" name="path" maxlength="200" required value="${esc(value)}" placeholder="${esc(area.path)}"></label>`
    : ''
  const label = map.photos[area.id] ? 'Fotografar de novo' : 'Fotografar tela'
  const form = { op: 'coverage-photo', id: area.id, label, bodyHtml }
  return mapForm(props, { ...form, icon: 'eye', kind: 'link' })
}

function absence(props: CoverageProps, area: Area) {
  const problem = props.coverage.photos.progress.problems[area.id]
  const reason = problem ?? 'Ainda não há foto desta tela.'
  return `<div class="v2-cov-nophoto">${lucide('monitor', 24)}<div><b>Sem foto da tela</b><p>${esc(reason)}</p>${photoForm(props, area)}</div></div>`
}

/** Small picture of a screen, for the top of its page. */
export function thumbnail(props: CoverageProps, area: Area) {
  const photo = props.map.photos[area.id]
  return photo ? picture(props, photo, area, '').html : absence(props, area)
}

/** Picture beside a case. The caption says what is in evidence. */
export function casePhoto(props: CoverageProps, area: Area, item: Case, ruleText: string) {
  const photo = props.map.photos[area.id]
  if (!photo) return `<div class="v2-cov-preview">${absence(props, area)}</div>`
  const { html, field } = picture(props, photo, area, `${item.title} ${ruleText}`)
  const title = field ? `Em destaque · ${field}` : 'Tela de referência'
  return `<div class="v2-cov-preview">${html}<div class="v2-cov-caption">${lucide('monitor', 17)}<div><b>${esc(title)}</b><small>${esc(photoOrigin(props, photo))}</small></div></div></div>`
}
