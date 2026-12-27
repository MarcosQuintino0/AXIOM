import { href } from '../design/html.js'
import type { Request } from '../operations.js'
import type { Workspace } from '../workspace.js'
import { gallerySource } from './gallery-source.js'

/** A posted form cannot choose the project, address, files, or a ticket outside the queue. */
export function currentGallery({ queue, gallery, zoho }: Workspace, id: string) {
  const board = queue?.board
  const details = queue?.detail(id).details
  if (!board || !gallery || !details || !queue.ticket(id) || !board.team.workspace) return
  if (zoho?.status().state !== 'connected') return
  const source = gallerySource(board, details)
  source.revision = details.readAt
  source.checkVersion = Boolean(details.releases)
  return { gallery, source, details }
}

/** Resolve an opaque local key only within the current ticket and product. */
export function pictureOf(space: Workspace, query: URLSearchParams) {
  const current = currentGallery(space, query.get('id') ?? '')
  return current?.gallery.get(current.source, query.get('key') ?? '')
}

const problem = (error: unknown) => {
  if (error instanceof Error && error.message === 'login')
    return 'Entre no Zoho para ler as imagens e a liberação. O acesso da API continua separado.'
  if (error instanceof Error && error.message === 'busy')
    return 'Já existe uma leitura em andamento.'
  return 'Não foi possível concluir a operação. Confira o acesso ao Zoho e o Chromium do Playwright.'
}

function readingOf(space: Workspace, id: string, op: string) {
  const current = currentGallery(space, id)
  if (!current || !['zoho-media-login', 'zoho-media-load'].includes(op)) return
  const { source } = current
  return source.pictures.length || source.checkVersion ? current : undefined
}

async function loadCurrent(
  current: NonNullable<ReturnType<typeof currentGallery>>,
  login: boolean,
) {
  try {
    await current.gallery.load(current.source, login)
  } catch (error) {
    if (!(error instanceof Error && error.message === 'busy'))
      delete current.details.confirmedReleases
    throw error
  }
}

/** Load the selected ticket or forget the local web session on explicit request. */
export async function operateGallery({ space, form, center }: Request, op: string) {
  const id = form.get('ticket') ?? ''
  const back = (notice: string) => href(id ? 'ticket' : 'connections', { id, notice })
  try {
    if (op === 'zoho-media-forget' && space.gallery) {
      await space.gallery.forget()
      return back(center.tell('pass', 'Sessão web e imagens locais removidas deste produto.'))
    }
    const current = readingOf(space, id, op)
    if (!current) return
    const { gallery, source } = current
    await loadCurrent(current, op === 'zoho-media-login')
    if (current.details !== space.queue?.detail(id).details)
      return back(center.tell('warn', 'O chamado mudou durante a leitura. Atualize o conteúdo.'))
    current.details.confirmedReleases = gallery.versions(source)
    if (gallery.rows(source).length < source.pictures.length)
      return back(
        center.tell('warn', 'Algumas imagens não puderam ser lidas. Confira o chamado no Zoho.'),
      )
    if (source.checkVersion && !gallery.versions(source).length)
      return back(center.tell('warn', 'A página não confirmou a liberação atual.'))
    return back(center.tell('pass', 'Leitura concluída. Confira os dados do Zoho no chamado.'))
  } catch (error) {
    return back(center.tell('warn', problem(error)))
  }
}
