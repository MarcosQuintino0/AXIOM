/** Local files of the coverage map: the picture of a screen and the text of a request. */
import type { ServerResponse } from 'node:http'

import { briefOf } from './coverage/brief.js'
import type { Workspace } from './workspace.js'

const missing = (response: ServerResponse) => {
  response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end()
}

/** Only a picture that belongs to the current map is sent. The address never carries a path. */
export function screenPicture(
  { coverage }: Workspace,
  response: ServerResponse,
  params: URLSearchParams,
) {
  const body = coverage?.photos.read(params.get('id') ?? '')
  if (!body) return missing(response)
  response
    .writeHead(200, { 'content-type': 'image/png', 'cross-origin-resource-policy': 'same-origin' })
    .end(body)
}

/** Text of one automation request, to take to the session that writes the tests. */
export function requestFile(
  { coverage }: Workspace,
  response: ServerResponse,
  params: URLSearchParams,
) {
  const map = coverage?.map
  const request = map?.requests.find((item) => item.id === params.get('id'))
  if (!coverage || !map || !request) return missing(response)
  response
    .writeHead(200, {
      'content-type': 'text/markdown; charset=utf-8',
      'content-disposition': `attachment; filename="AXIOM-${request.id}.md"`,
    })
    .end(briefOf(coverage.productName, map, request))
}
