import { esc, href, v2Form } from '../design/components.js'
import type { Thumbnail } from '../zoho/gallery.js'
import { currentGallery } from '../zoho/gallery-operations.js'
import type { Props } from './props.js'

function thumb(id: string, image: Thumbnail) {
  const url = esc(href('zoho-picture', { id, key: image.key }))
  const label = esc(image.label)
  return `<a href="${url}" target="_blank" rel="noopener noreferrer"><img loading="lazy" src="${url}" alt=""><span>${label}</span></a>`
}

/** Gallery controls and local thumbnails of the currently displayed item. */
export function zohoGallery({ space, id, key }: Props) {
  const current = currentGallery(space, id)
  if (!current || !space.product) return ''
  const { source, gallery } = current
  if (!source.pictures.length && !source.checkVersion) return ''
  const images = gallery.rows(source)
  const versions = gallery.versions(source)
  const fields = { ticket: id }
  const action = (op: string, label: string, main = false) =>
    v2Form({
      op: 'zoho-media-' + op,
      csrf: key,
      id: space.product?.id ?? '',
      fields,
      label,
      compact: true,
      kind: main ? 'soft' : 'link',
    })
  const title = source.pictures.length ? 'Imagens do chamado' : 'Liberação no Zoho'
  const version = versions.length
    ? `<p>Liberação na página do Zoho · <strong>${esc(versions.join(', '))}</strong></p>`
    : ''
  const read =
    images.length || versions.length
      ? 'Atualizar leitura'
      : source.pictures.length
        ? 'Carregar imagens'
        : 'Conferir versão'
  const count = images.length ? `<small>${images.length} de ${source.pictures.length}</small>` : ''
  const pictures = images.length
    ? `<div class="v2-zoho-images">${images.map((row) => thumb(id, row)).join('')}</div>`
    : ''
  return `<section class="v2-zoho-gallery stack"><h3>${title} ${count}</h3>${version}${pictures}
  <div class="v2-zoho-tools">${action('load', read, true)}<details><summary class="v2-link">Sessão do Zoho</summary>
  <p>Na primeira vez ou se o acesso expirar, entre na janela separada. Depois a leitura acontece em segundo plano.</p>
  ${action('login', 'Entrar no Zoho e carregar')}${action('forget', 'Esquecer sessão web')}</details></div></section>`
}
