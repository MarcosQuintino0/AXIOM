/** Pictures and videos of an investigation over HTTP. Nothing else leaves its folder. */
import type { ServerResponse } from 'node:http'

import { sendPart } from './proof-files.js'
import type { Workspace } from './workspace.js'

/** One file of the evidence, with the parts that a video player asks for. */
export function sendInvestigationFile(
  { investigations }: Workspace,
  response: ServerResponse,
  { params, range }: { params: URLSearchParams; range: string | undefined },
) {
  const media = investigations?.file(params.get('id') ?? '', params.get('file') ?? '')
  if (media) return sendPart(response, range, media.body, media.mime)
  response
    .writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    .end('Arquivo não encontrado.')
}
