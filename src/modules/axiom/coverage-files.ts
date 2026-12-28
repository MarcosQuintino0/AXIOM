/** Local files of the coverage map: the picture of a screen and the text of a request. */
import type { ServerResponse } from 'node:http'

import { briefOf } from './coverage/brief.js'
import type { Workspace } from './workspace.js'

const missing = (response: ServerResponse) => {
  response
    .writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    .end(
      'Este arquivo não pertence ao mapa aberto agora. Volte, recarregue a página e abra a versão certa em Fontes do mapa.',
    )
}
/** The address says which version it was made for. A page of another one receives nothing. */
const current = ({ coverage }: Workspace, params: URLSearchParams) =>
  coverage?.map && coverage.map.version === params.get('version') ? coverage.map : undefined

/** Only a picture that belongs to the current map is sent. The address never carries a path. */
export function screenPicture(space: Workspace, response: ServerResponse, params: URLSearchParams) {
  const body = current(space, params) && space.coverage?.photos.read(params.get('id') ?? '')
  if (!body) return missing(response)
  response
    .writeHead(200, { 'content-type': 'image/png', 'cross-origin-resource-policy': 'same-origin' })
    .end(body)
}

/** Text of one automation request, to take to the session that writes the tests. */
export function requestFile(space: Workspace, response: ServerResponse, params: URLSearchParams) {
  const { coverage } = space
  const map = current(space, params)
  const request = map?.requests.find((item) => item.id === params.get('id'))
  if (!coverage || !map || !request) return missing(response)
  response
    .writeHead(200, {
      'content-type': 'text/markdown; charset=utf-8',
      'content-disposition': `attachment; filename="AXIOM-${request.id}.md"`,
    })
    .end(briefOf(coverage.productName, map, request))
}
