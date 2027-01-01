import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'

import { dayKey } from './calendar.js'
import { Center } from './center.js'
import { requestFile, screenPicture } from './coverage-files.js'
import { assets } from './design/assets.js'
import { isOpen } from './details.js'
import { automations, branchWindow, recentRuns, runDate } from './health.js'
import { sendInvestigationFile } from './investigate-files.js'
import { report } from './journal.js'
import { operate } from './operations.js'
import { sendDelivery, sendMedia } from './proof-files.js'
import { testsClone } from './samples.js'
import type { Pipeline } from './sources.js'
import { render } from './view.js'
import { isCoverageView } from './views/coverage-screens.js'
import { deliveryPage } from './views/delivery.js'
import { chosenJob } from './views/run-state.js'
import type { Workspace } from './workspace.js'
import { pictureOf } from './zoho/gallery-operations.js'
import { ticketContext } from './zoho/ticket-context.js'

/** Bytes of a form. Only a product with evidence has room for a long text and its attachments. */
const bodyLimit = ({ options }: Workspace) => (options.desk?.proofs ? 192 * 1024 : 32_768)

async function fields(request: IncomingMessage, limit: number) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const piece of request) {
    if (!Buffer.isBuffer(piece) || (size += piece.length) > limit)
      throw new Error('Invalid request')
    chunks.push(piece)
  }
  return new URLSearchParams(Buffer.concat(chunks).toString())
}
function send(response: ServerResponse, status: number, body = '', mime = 'text/plain') {
  response.writeHead(status, { 'content-type': mime + '; charset=utf-8' }).end(body)
}
/** The test names offered to a simulated ticket come from the newest finished run. */
async function prepareTests(space: Workspace, runs: Pipeline[]) {
  const suite = testsClone(space.product?.repositories ?? [])?.name
  const finished = runs.find((run) => run.project === suite && !isOpen(run))
  if (finished) await space.details.read(finished)
}
/** The newest runs and the failure that each automation still has, even when it is older. */
function listed(space: Workspace, chosen: Pipeline[]) {
  const broken = automations(space).flatMap((item) => item.finished.slice(0, item.failures && 1))
  return [...new Set([...recentRuns(chosen), ...broken.filter((run) => chosen.includes(run))])]
}
const ticketPages = new Set(['ticket', 'ticket-context', 'mission-note'])
const ticketPatience = 2500
/** What the page needs from Zoho. A slow ticket goes on being read while its page is open. */
async function prepareQueue({ queue }: Workspace, view: string, id: string) {
  if (!queue) return
  if (view === 'home' || view === 'release-notes') queue.auto()
  if (!ticketPages.has(view)) return
  const reading = queue.open(id)
  // A page can say that the reading goes on. A file cannot, so it waits for the end.
  await (view === 'ticket-context' ? reading : Promise.race([reading, wait(ticketPatience)]))
}
/** The sources are compared again on each visit, without an agent. */
async function prepareCoverage({ space, center }: Place, view: string) {
  const { coverage } = space
  if (!coverage || (view !== 'home' && !isCoverageView(view))) return
  await coverage.visit(center.registry.list())
  const setup = view === 'coverage-setup' || (!coverage.map && view !== 'home')
  if (setup && coverage.readable) await coverage.suggestedVersion()
}
/** What the page needs from GitHub. Only the run on screen makes the person wait. */
async function prepare(space: Workspace, params: URLSearchParams) {
  space.refresh()
  const { pipelines } = space.snapshot
  const view = params.get('view') ?? 'home'
  await prepareQueue(space, view, params.get('id') ?? '')
  const project = params.get('project')
  const readable = pipelines.filter((run) => space.detailed(run))
  const chosen = readable.filter((run) => !project || run.project === project)
  if (['runs', 'suite'].includes(view)) space.details.request(listed(space, chosen))
  if (view === 'history')
    space.details.request(
      recentRuns(chosen.filter((run) => dayKey(runDate(run)) === params.get('day'))),
    )
  if (view === 'simulate') await prepareTests(space, readable)
  if (view !== 'run') return
  const run = chosen.find((item) => String(item.id) === params.get('id'))
  if (!run) return
  await space.details.read(run)
  space.details.request(branchWindow(chosen, run))
  const job = chosenJob({ detail: space.details.get(run), params })
  if (job?.ended && (params.has('job') || job.status === 'failed'))
    await space.details.readLog(run.project, job.id)
}
/** Screenshot recorded by the failure laboratory. It is an image or nothing. */
function evidence(space: Workspace, response: ServerResponse, id: string) {
  const found = space.options.failures?.evidence(id)
  if (!found || !/^image\/(?:png|jpeg|webp)$/.test(found.mime)) return send(response, 404)
  response.writeHead(200, { 'content-type': found.mime }).end(found.body)
}
/** Local file with everything read about one ticket. Nothing is sent to a model. */
async function contextFile(space: Workspace, response: ServerResponse, id: string) {
  await prepareQueue(space, 'ticket-context', id)
  const context = ticketContext(space, id)
  if (!context) return send(response, 404, 'Este chamado não tem uma leitura completa.')
  response.setHeader(
    'content-disposition',
    `attachment; filename="AXIOM-contexto-${context.ticket.number}.json"`,
  )
  return send(response, 200, JSON.stringify(context, undefined, 2), 'application/json')
}
interface Call {
  params: URLSearchParams
  key: string
  range: string | undefined
}
const proofFiles = new Set(['proof-media', 'delivery-file'])
/** Files of the evidence. Only the product that owns the investigation has them. */
async function proofFile(place: Place, response: ServerResponse, { params, range }: Call) {
  const { desk } = place.space.options
  if (!desk) return send(response, 404)
  if (params.get('view') === 'proof-media') return sendMedia(desk, response, { params, range })
  const problem = await sendDelivery(desk, response, params)
  if (problem === undefined) return
  const target = deliveryPage(params.get('id') ?? '', '')
  const notice = place.center.tell('warn', problem)
  response.writeHead(303, { location: `${place.prefix}${target}&notice=${notice}` }).end()
}
function download(space: Workspace, response: ServerResponse, id: string) {
  const record = space.journal.read(id)
  if (!record) return send(response, 404)
  response.setHeader('content-disposition', 'attachment; filename="AXIOM-' + record.item + '.md"')
  return send(response, 200, report(record, space.profile.product), 'text/markdown')
}
function picture(space: Workspace, response: ServerResponse, params: URLSearchParams) {
  const image = pictureOf(space, params)
  if (!image) return send(response, 404)
  response
    .writeHead(200, { 'content-type': image.mime, 'cross-origin-resource-policy': 'same-origin' })
    .end(image.body)
}
type FileView = (
  space: Workspace,
  response: ServerResponse,
  params: URLSearchParams,
) => Promise<void> | void
/** Addresses that answer with one file instead of a page. */
const fileViews: ReadonlyMap<string, FileView> = new Map<string, FileView>([
  ['download', (space, response, params) => download(space, response, params.get('id') ?? '')],
  ['evidence', (space, response, params) => evidence(space, response, params.get('id') ?? '')],
  ['zoho-picture', picture],
  ['coverage-photo', screenPicture],
  ['coverage-request', requestFile],
  [
    'ticket-context',
    (space, response, params) => contextFile(space, response, params.get('id') ?? ''),
  ],
])
async function page(place: Place, response: ServerResponse, call: Call) {
  const { space, center } = place
  const { params, key } = call
  const view = params.get('view') ?? ''
  if (proofFiles.has(view)) return proofFile(place, response, call)
  if (view === 'investigate-file') return sendInvestigationFile(space, response, call)
  const file = fileViews.get(view)
  if (file) return file(space, response, params)
  await prepare(space, params)
  await prepareCoverage(place, view || 'home')
  const guards = view === 'permissions' || view === 'repos'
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
  // A refused form returns to its page, without its last message or download.
  for (const name of ['notice', 'file']) url.searchParams.delete(name)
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

/** Video only plays in the product that has evidence. */
function allowMedia({ options, investigations }: Workspace, response: ServerResponse) {
  const name = 'content-security-policy'
  if (options.desk?.proofs || investigations)
    response.setHeader(name, `${response.getHeader(name)}; media-src 'self'`)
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
    allowMedia(place.space, response)
    if (request.method === 'GET')
      return page(place, response, { params: url.searchParams, key, range: request.headers.range })
    if (request.method !== 'POST' || request.headers.origin !== origin) return send(response, 403)
    const form = await fields(request, bodyLimit(place.space))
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
export async function serve(from: Workspace | Center, port = 0, initial: 'all' | 'root' = 'all') {
  const center = from instanceof Center ? from : new Center(from)
  const route = handler(center, randomUUID())
  const server = createServer((request, response) => {
    void route(request, response).catch(() => send(response, 400, 'Pedido inválido.'))
  })
  await Promise.all(
    center.entries().map(({ space }) => {
      if (initial === 'all' || space === center.root) return space.sync()
      space.zohoPending = Boolean(space.zoho)
      return undefined
    }),
  )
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
