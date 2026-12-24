import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

import { assets } from './design/assets.js'
import { report } from './journal.js'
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
async function change(form: URLSearchParams, space: Workspace) {
  const id = form.get('id') ?? ''
  const op = form.get('op')
  if (op === 'sync') {
    await space.sync()
    return '/?view=activities'
  }
  if (op === 'start') {
    if (form.get('snapshot') !== space.updated) return
    const run = space.launch(id, form.get('client') ?? '')
    return run ? '/?view=flow&id=' + run : undefined
  }
  return act(space, form, id, op)
}
function act(space: Workspace, form: URLSearchParams, id: string, op: string | null) {
  const record = space.journal.read(id)
  if (!record) return
  if (op === 'note' && record.stages.length === 8) {
    const note = form.get('note')?.trim()
    if (!note || note.length > 4000) return
    space.journal.note(id, note)
  } else if (!['pause', 'resume', 'cancel'].includes(op ?? '') || !space.control(id, String(op)))
    return
  return '/?view=flow&id=' + id
}
function page(space: Workspace, response: ServerResponse, params: URLSearchParams, key: string) {
  if (params.get('view') === 'download') {
    const record = space.journal.read(params.get('id') ?? '')
    if (!record) return send(response, 404)
    response.setHeader('content-disposition', 'attachment; filename="AXIOM-' + record.item + '.md"')
    return send(response, 200, report(record, space.profile.product), 'text/markdown')
  }
  return send(response, 200, render(space, params, key), 'text/html')
}

/** Static files are read-only GETs from a fixed list; every other path is not found. */
function asset(request: IncomingMessage, response: ServerResponse, path: string) {
  const file = request.method === 'GET' ? assets.get(path) : undefined
  if (!file) return send(response, 404)
  // Read first: a failure must still be able to answer with an error status.
  const body = file.read()
  response.writeHead(200, { 'content-type': file.type, 'cache-control': file.cache }).end(body)
}

function handler(space: Workspace, key: string) {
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
    if (url.pathname !== '/') return asset(request, response, url.pathname)
    if (request.method === 'GET') return page(space, response, url.searchParams, key)
    if (request.method !== 'POST' || request.headers.origin !== origin) return send(response, 403)
    const form = await fields(request)
    if (form.get('csrf') !== key) return send(response, 403)
    const target = await change(form, space)
    if (!target)
      return send(response, 409, 'Ação indisponível. Volte ao painel e atualize a página.')
    response.writeHead(303, { location: target }).end()
  }
}

/** Serve this single-user workspace on IPv4 loopback only. */
export async function serve(space: Workspace, port = 0) {
  const route = handler(space, randomUUID())
  const server = createServer((request, response) => {
    void route(request, response).catch(() => send(response, 400, 'Pedido inválido.'))
  })
  await space.sync()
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
      await space.close()
    },
  }
}
