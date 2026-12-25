import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

import { Center } from './center.js'
import { assets } from './design/assets.js'
import { isOpen } from './details.js'
import { report } from './journal.js'
import { operate } from './operations.js'
import { testsClone } from './samples.js'
import type { Pipeline } from './sources.js'
import { render } from './view.js'
import type { Workspace } from './workspace.js'

async function fields(request: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const piece of request) {
    if (!Buffer.isBuffer(piece) || (size += piece.length) > 32768)
      throw new Error('Invalid request')
    chunks.push(piece)
  }
  return new URLSearchParams(Buffer.concat(chunks).toString())
}
function send(response: ServerResponse, status: number, body = '', mime = 'text/plain') {
  response.writeHead(status, { 'content-type': mime + '; charset=utf-8' }).end(body)
}
/** What the page needs from GitHub. Only the run on screen makes the person wait. */
/** The test names offered to a simulated ticket come from the newest finished run. */
async function prepareTests(space: Workspace, runs: Pipeline[]) {
  const suite = testsClone(space.product?.repositories ?? [])?.name
  const finished = runs.find((run) => run.project === suite && !isOpen(run))
  if (finished) await space.details.read(finished)
}
async function prepare(space: Workspace, params: URLSearchParams) {
  space.refresh()
  const { pipelines } = space.snapshot
  const view = params.get('view') ?? 'home'
  const project = params.get('project')
  const readable = pipelines.filter((run) => space.detailed(run))
  const chosen = readable.filter((run) => !project || run.project === project)
  if (['runs', 'suite'].includes(view)) space.details.request(chosen)
  if (view === 'simulate') await prepareTests(space, readable)
  if (view !== 'run') return
  const run = chosen.find((item) => String(item.id) === params.get('id'))
  if (!run) return
  await space.details.read(run)
  space.details.request(chosen.filter((item) => item.ref === run.ref))
  const job = space.details.get(run)?.jobs.find((item) => String(item.id) === params.get('job'))
  if (job?.ended) await space.details.readLog(run.project, job.id)
}
async function page(place: Place, response: ServerResponse, params: URLSearchParams, key: string) {
  const { space, center } = place
  if (params.get('view') === 'download') {
    const record = space.journal.read(params.get('id') ?? '')
    if (!record) return send(response, 404)
    response.setHeader('content-disposition', 'attachment; filename="AXIOM-' + record.item + '.md"')
    return send(response, 200, report(record, space.profile.product), 'text/markdown')
  }
  await prepare(space, params)
  const guards = params.get('view') === 'permissions' || params.get('view') === 'repos'
  if (guards) await space.readGuards(center.gate)
  return send(response, 200, render(space, params, key, center), 'text/html')
}
interface Place {
  center: Center
  space: Workspace
  /** Address of the product, ending in a slash. */
  prefix: string
}
/** The product comes from the address, so two tabs never mix their data. */
function locate(center: Center, path: string): Place | undefined {
  const id = path === '/' ? '' : /^\/p\/([a-z0-9-]{1,40})\/$/.exec(path)?.[1]
  const space = id === undefined ? undefined : center.space(id)
  return space && { center, space, prefix: path }
}
function returning(request: IncomingMessage, origin: string, prefix: string) {
  const referer = request.headers.referer
  if (!referer || !URL.canParse(referer)) return ''
  const url = new URL(referer)
  if (url.origin !== origin || url.pathname !== prefix) return ''
  url.searchParams.delete('notice')
  return url.searchParams.toString()
}

/** Static files are read-only GETs from a fixed list; every other path is not found. */
function asset(request: IncomingMessage, response: ServerResponse, path: string) {
  const file = request.method === 'GET' ? assets.get(path) : undefined
  if (!file) return send(response, 404)
  // Read first: a failure must still be able to answer with an error status.
  const body = file.read()
  response.writeHead(200, { 'content-type': file.type, 'cache-control': file.cache }).end(body)
}

function handler(center: Center, key: string) {
  return async (request: IncomingMessage, response: ServerResponse) => {
    const host = '127.0.0.1:' + request.socket.localPort
    const origin = 'http://' + host
    response.setHeader('cache-control', 'no-store')
    response.setHeader('x-content-type-options', 'nosniff')
    response.setHeader('referrer-policy', 'same-origin')
    response.setHeader(
      'content-security-policy',
      `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${key}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; connect-src 'self'; font-src 'self'; img-src 'self'`,
    )
    if (request.headers.host !== host || !request.url?.startsWith('/')) return send(response, 403)
    const url = new URL(request.url, origin)
    if (url.origin !== origin) return send(response, 404)
    const place = locate(center, url.pathname)
    if (!place) return asset(request, response, url.pathname)
    if (request.method === 'GET') return page(place, response, url.searchParams, key)
    if (request.method !== 'POST' || request.headers.origin !== origin) return send(response, 403)
    const form = await fields(request)
    if (form.get('csrf') !== key) return send(response, 403)
    const back = returning(request, origin, place.prefix)
    const target = await operate({ center, space: place.space, form, back })
    if (!target)
      return send(response, 409, 'Ação indisponível. Volte ao painel e atualize a página.')
    response
      .writeHead(303, { location: target.startsWith('/') ? target : place.prefix + target })
      .end()
  }
}

/** Serve this single-user workspace on IPv4 loopback only. */
export async function serve(from: Workspace | Center, port = 0) {
  const center = from instanceof Center ? from : new Center(from)
  const route = handler(center, randomUUID())
  const server = createServer((request, response) => {
    void route(request, response).catch(() => send(response, 400, 'Pedido inválido.'))
  })
  await Promise.all(center.entries().map((item) => item.space.sync()))
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected TCP address')
  return {
    url: 'http://127.0.0.1:' + address.port + '/',
    async close() {
      server.close()
      await center.close()
    },
  }
}
