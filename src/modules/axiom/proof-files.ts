/** Files of the evidence over HTTP: media with ranges, and exports of what was reviewed. */
import type { ServerResponse } from 'node:http'

import type { Missions } from './missions/engine.js'
import { Refusal } from './missions/model.js'
import {
  type DeliveryFile,
  exportDelivery,
  exportProposal,
  proposalsOf,
  readFormat,
} from './proofs/delivery.js'
import type { ProofMedia } from './proofs/model.js'

/** Only these types leave the vault, whatever a record says. */
const extensions: Readonly<Record<ProofMedia['mime'], string>> = {
  'image/png': 'png',
  'video/webm': 'webm',
  'application/json': 'json',
}

/** Bytes asked by a player: `undefined` for the whole file and `null` when it cannot be met. */
export function readRange(header: string | undefined, size: number) {
  const found = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  const [, first = '', last = ''] = found ?? []
  // Another unit, several ranges or no number at all: the whole file is a valid answer.
  if (!first && !last) return undefined
  return rangeBounds(first, last, size)
}

function rangeBounds(first: string, last: string, size: number) {
  const start = first ? Number(first) : Math.max(size - Number(last), 0)
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1
  // An inverted range is not valid and is ignored, unlike one that starts after the end.
  if (first && last && Number(last) < Number(first)) return undefined
  return start > end ? null : { start, end }
}

function named(response: ServerResponse, name: string) {
  const plain = name.replaceAll(/[^A-Za-z0-9._-]/g, '-')
  response.setHeader('content-disposition', `attachment; filename="${plain}"`)
}
function refuse(response: ServerResponse, status: number, text: string) {
  response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }).end(text)
}

/** One file of one attempt. The vault checks the owner and the digest before each answer. */
export function sendMedia(
  desk: Missions,
  response: ServerResponse,
  request: { params: URLSearchParams; range: string | undefined },
) {
  const { params, range } = request
  const media = desk.proofs?.open(params.get('id') ?? '', params.get('media') ?? '')
  if (!media) return refuse(response, 404, 'Arquivo não encontrado.')
  if (media.state !== 'available') {
    const known = media.state === 'expired' || media.state === 'removed'
    return refuse(response, known ? 410 : 404, media.reason)
  }
  const { mime, id } = media.media
  if (!Object.hasOwn(extensions, mime)) return refuse(response, 404, 'Arquivo não encontrado.')
  // A record of the capture is data to keep, never a page to open.
  if (params.has('download') || mime === 'application/json')
    named(response, `axiom-prova-${id.slice(0, 12)}.${extensions[mime]}`)
  return sendPart(response, range, media.body, mime)
}

/** The whole file, or the part that a player asked for. */
export function sendPart(
  response: ServerResponse,
  range: string | undefined,
  body: Buffer,
  mime: string,
) {
  response.setHeader('accept-ranges', 'bytes')
  response.setHeader('cross-origin-resource-policy', 'same-origin')
  const part = readRange(range, body.length)
  if (part === null) {
    response.setHeader('content-range', `bytes */${body.length}`)
    return refuse(response, 416, 'Trecho fora do arquivo.')
  }
  response.setHeader('content-type', mime)
  if (!part) {
    response.writeHead(200, { 'content-length': body.length }).end(body)
    return
  }
  const { start, end } = part
  response
    .writeHead(206, {
      'content-length': end - start + 1,
      'content-range': `bytes ${start}-${end}/${body.length}`,
    })
    .end(body.subarray(start, end + 1))
}

function chosenFile(desk: Missions, params: URLSearchParams): Promise<DeliveryFile> | DeliveryFile {
  const id = params.get('id') ?? ''
  const proposal = params.get('proposal')
  if (proposal === null)
    return exportDelivery(
      desk,
      id,
      readFormat(params.get('format') ?? ''),
      params.get('digest') ?? '',
    )
  if (!proposalsOf(desk, id).some((item) => item.id === proposal))
    throw new Refusal('Não encontrei essa proposta nesta investigação.')
  return exportProposal(desk, proposal)
}

const isAttempt = (desk: Missions, id: string) => !!desk.proofs && !!desk.attempt(id)

/** Send an export as a download. A refusal is returned as a sentence for the page. */
export async function sendDelivery(
  desk: Missions,
  response: ServerResponse,
  params: URLSearchParams,
): Promise<string | undefined> {
  if (!isAttempt(desk, params.get('id') ?? '')) {
    refuse(response, 404, 'Arquivo não encontrado.')
    return
  }
  try {
    const file = await chosenFile(desk, params)
    named(response, file.name)
    response
      .writeHead(200, { 'content-type': file.type, 'content-length': file.body.length })
      .end(file.body)
    return
  } catch (error) {
    return error instanceof Refusal
      ? error.message
      : 'Não foi possível gerar o arquivo. O texto e a seleção continuam salvos. Tente de novo.'
  }
}
