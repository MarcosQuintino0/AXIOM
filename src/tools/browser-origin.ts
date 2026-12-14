import { lookup } from 'node:dns/promises'
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  request as requestHttp,
  type ServerResponse,
} from 'node:http'
import { connect, type LookupFunction } from 'node:net'
import type { Duplex } from 'node:stream'

import type { APIResponse, BrowserContext, Route } from 'playwright'

import type { BrowserLog } from './browser-types.js'

export type { BrowserLog } from './browser-types.js'

const redirectStatuses = new Set([301, 302, 303, 307, 308])
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]'])

interface RouteInterceptor {
  intercept(route: Route): Promise<boolean>
}

/** Resolves an HTTP(S) URL on the initial loopback origin. */
export function localUrl(input: unknown, base?: URL) {
  if (typeof input !== 'string' || input.length === 0) {
    throw new Error('URL must be a non-empty string')
  }

  const url = new URL(input, base)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !loopbackHosts.has(url.hostname) ||
    url.username ||
    url.password ||
    (base && url.origin !== base.origin)
  ) {
    throw new Error('Only HTTP(S) URLs on the initial loopback origin are allowed')
  }
  return url
}

/** Pins localhost resolution to its verified loopback addresses. */
export async function lookupLoopback({ hostname }: URL): Promise<LookupFunction | undefined> {
  if (hostname !== 'localhost') return undefined
  const addresses = await lookup(hostname, { all: true })
  const [first] = addresses
  if (!first || addresses.some(({ address }) => !['127.0.0.1', '::1'].includes(address))) {
    throw new Error('localhost must resolve exclusively to loopback')
  }
  return (_hostname, options, done) => {
    if (options.all) done(null, addresses)
    else done(null, first.address, first.family)
  }
}

function logLocation(url: string | undefined) {
  try {
    const parsed = new URL(url ?? '')
    return `${parsed.origin}${parsed.pathname}`.slice(0, 400)
  } catch {
    return '(invalid URL)'
  }
}

interface ProxyTarget {
  base: URL
  hostname: string
  localLookup: LookupFunction | undefined
  log: BrowserLog
}

function sendProxyResponse(
  response: IncomingMessage,
  outgoing: ServerResponse,
  url: URL,
  log: BrowserLog,
): void {
  const status = response.statusCode
  if (status === undefined) {
    outgoing.destroy()
    response.destroy()
    return
  }
  if (redirectStatuses.has(status) && response.headers.location) {
    try {
      localUrl(response.headers.location, url)
    } catch {
      log('blocked-redirect', logLocation(url.href))
      outgoing.destroy()
      response.destroy()
      return
    }
  }
  outgoing.writeHead(status, response.headers)
  response.on('error', () => outgoing.destroy())
  response.pipe(outgoing)
}

function forwardProxyRequest(
  incoming: IncomingMessage,
  outgoing: ServerResponse,
  { base, hostname, localLookup, log }: ProxyTarget,
): void {
  let url
  try {
    url = localUrl(new URL(incoming.url ?? '').href, base)
    if (url.protocol !== 'http:') throw new Error('Expected HTTP proxy request')
  } catch {
    log('blocked-request', logLocation(incoming.url))
    outgoing.destroy()
    return
  }
  const headers: IncomingHttpHeaders = { ...incoming.headers, host: base.host }
  delete headers['proxy-authorization']
  delete headers['proxy-connection']
  const upstream = requestHttp(
    {
      hostname,
      ...(localLookup ? { lookup: localLookup } : {}),
      port: base.port || 80,
      ...(incoming.method ? { method: incoming.method } : {}),
      agent: false,
      path: `${url.pathname}${url.search}`,
      headers,
    },
    (response) => sendProxyResponse(response, outgoing, url, log),
  )
  upstream.on('error', (error) => {
    log('request-error', `${logLocation(url.href)} ${error.message}`)
    outgoing.destroy()
  })
  outgoing.on('close', () => upstream.destroy())
  incoming.pipe(upstream)
}

function openProxyTunnel(
  request: IncomingMessage,
  downstream: Duplex,
  head: Buffer,
  port: number,
  { base, hostname, localLookup, log }: ProxyTarget,
): void {
  if (request.url !== `${base.hostname}:${port}`) {
    log('blocked-request', request.url)
    downstream.destroy()
    return
  }
  const upstream = connect(
    { host: hostname, port, ...(localLookup ? { lookup: localLookup } : {}) },
    () => {
      downstream.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) upstream.write(head)
      downstream.pipe(upstream).pipe(downstream)
    },
  )
  upstream.on('error', () => downstream.destroy())
  downstream.on('error', () => upstream.destroy())
  downstream.on('close', () => upstream.destroy())
}

/** Starts a proxy that forwards requests to the experiment origin. */
export async function originProxy(
  base: URL,
  localLookup: LookupFunction | undefined,
  log: BrowserLog,
) {
  const target = { base, hostname: base.hostname.replace(/^\[|\]$/g, ''), localLookup, log }
  const server = createServer((incoming, outgoing) =>
    forwardProxyRequest(incoming, outgoing, target),
  )
  // Playwright's separate HTTP client also uses CONNECT for HTTP origins.
  const port = Number(base.port || (base.protocol === 'https:' ? 443 : 80))
  server.on('connect', (request, downstream, head) =>
    openProxyTunnel(request, downstream, head, port, target),
  )
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return server
}

/** Applies origin and network-event controls to a browser context. */
export async function installNetworkPolicy(
  context: BrowserContext,
  base: URL,
  log: BrowserLog,
  network: RouteInterceptor,
) {
  await context.routeWebSocket('**/*', async (socket) => {
    log('blocked-websocket', logLocation(socket.url()))
    await socket.close({ code: 1008 })
  })
  await context.route('**/*', async (route) => {
    const input = route.request().url()
    try {
      localUrl(input, base)
    } catch {
      log('blocked-request', logLocation(input))
      await route.abort('blockedbyclient')
      return
    }
    if (!(await network.intercept(route))) await route.continue()
  })
}

/** Checks a controlled response redirect before returning it to the browser. */
export function allowsResponseRedirect(
  response: APIResponse,
  url: URL,
  base: URL,
  log: BrowserLog,
) {
  const location = response.headers().location
  if (!redirectStatuses.has(response.status()) || !location) return true
  try {
    localUrl(new URL(location, url).href, base)
    return true
  } catch {
    log('blocked-redirect', logLocation(url.href))
    return false
  }
}
