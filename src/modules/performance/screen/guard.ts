import type { BrowserContext, Request, Route } from 'playwright'

import { isLoopback } from '../shared/mission.js'
import { looksLikeProduction } from './environment.js'
import { isOwnOrigin, mayWrite, type Targets } from './origins.js'

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
/** Requests whose answer can end up on the screen as data. */
const DATA = new Set(['document', 'xhr', 'fetch'])

/**
 * Sent while a page is being left, a beacon or a keepalive request escapes interception, so the
 * page itself refuses them. Plain text: it runs inside the page.
 */
const UNLOAD_GUARD = `(() => {
  const report = (method, url) => window.__qaBlocked(method, new URL(url, location.href).href)
  navigator.sendBeacon = (url) => { report('POST', url); return false }
  const send = window.fetch.bind(window)
  window.fetch = (input, init) => {
    const method = String(init?.method ?? input?.method ?? 'GET').toUpperCase()
    const keepalive = init?.keepalive ?? input?.keepalive
    if (!keepalive || ['GET', 'HEAD', 'OPTIONS'].includes(method)) return send(input, init)
    report(method, input?.url ?? String(input))
    return Promise.reject(new TypeError('Failed to fetch'))
  }
})()`

export interface Guard {
  /** Refused requests, without their query. */
  blocked: Set<string>
  /** Why the screen can no longer become evidence, filled as it happens. */
  problems: Set<string>
}

/** Path alone on the own origins, origin and path elsewhere. */
function label(method: string, url: URL, targets: Targets): string {
  return `${method} ${isOwnOrigin(url, targets) ? '' : url.origin}${url.pathname}`
}

/** The first request of a new window has no frame yet, and Playwright throws when asked for it. */
function isTopLevel(request: Request): boolean {
  try {
    return !request.frame().parentFrame()
  } catch {
    return true
  }
}

function leavesScreen(request: Request, url: URL, origem: string): boolean {
  return (
    request.isNavigationRequest() &&
    isTopLevel(request) &&
    url.origin !== origem &&
    url.protocol !== 'about:'
  )
}

/** Label of the request when it must not be sent. */
function refusal(request: Request, targets: Targets, guard: Guard): string | undefined {
  const url = new URL(request.url())
  const method = request.method()
  const entry = label(method, url, targets)
  if (targets.local && !isLoopback(url.hostname)) return entry
  if (!targets.local && DATA.has(request.resourceType()) && looksLikeProduction(url.hostname)) {
    guard.problems.add(`A tela chama ${url.origin}, que indica produção: a chamada foi abortada`)
    return entry
  }
  if (leavesScreen(request, url, targets.origem)) return entry
  if (!READ_METHODS.has(method) && !mayWrite(method, url, targets)) return entry
  return undefined
}

/**
 * Send a permitted write without following redirects: a redirect is only handed to the browser
 * when it stays on an origin of the screen and cannot send the body again.
 */
async function sendWrite(route: Route, targets: Targets, guard: Guard): Promise<void> {
  const request = route.request()
  const response = await route.fetch({ maxRedirects: 0 }).catch(() => null)
  if (!response) return route.abort()
  const status = response.status()
  const location = response.headers().location
  if (status >= 300 && status < 400 && location) {
    const from = new URL(request.url())
    const to = new URL(location, from)
    const dropsBody = status === 303 || (status <= 302 && request.method() === 'POST')
    if (!dropsBody || (to.origin !== from.origin && !isOwnOrigin(to, targets))) {
      const entry = label(request.method(), from, targets)
      guard.blocked.add(`${entry} (redirecionamento ${status} para ${to.origin})`)
      return route.abort('blockedbyclient')
    }
  }
  return route.fulfill({ response })
}

/** Why a redirect from one address to the other spoils the picture, or undefined when it stays. */
export function redirectProblem(from: string, to: string, targets: Targets): string | undefined {
  const target = new URL(to)
  if (target.origin === new URL(from).origin || isOwnOrigin(target, targets)) return undefined
  return `A tela ou uma chamada foi redirecionada para outra origem (${target.origin})`
}

/** A redirect is followed by the browser without a new interception, so it is checked here. */
function noteRedirect(request: Request, targets: Targets, guard: Guard): void {
  const previous = request.redirectedFrom()
  if (!previous || !DATA.has(request.resourceType())) return
  const problem = redirectProblem(previous.url(), request.url(), targets)
  if (problem) guard.problems.add(problem)
}

/**
 * Let the screen only read, and only where it may. Writes need `permitir`, a local screen stays on
 * this machine, documents stay on the screen origin and WebSockets never reach a server.
 */
export async function readOnly(context: BrowserContext, targets: Targets): Promise<Guard> {
  const guard: Guard = { blocked: new Set(), problems: new Set() }
  await context.route('**/*', async (route) => {
    const request = route.request()
    const refused = refusal(request, targets, guard)
    if (refused) {
      guard.blocked.add(refused)
      return route.abort('blockedbyclient')
    }
    if (!READ_METHODS.has(request.method())) return sendWrite(route, targets, guard)
    return route.continue()
  })
  context.on('request', (request) => noteRedirect(request, targets, guard))
  await context.exposeBinding('__qaBlocked', (_, method: string, address: string) => {
    guard.blocked.add(label(method, new URL(address), targets))
  })
  await context.addInitScript({ content: UNLOAD_GUARD })
  // A routed socket that is never connected looks open to the page and sends nothing.
  await context.routeWebSocket(/.*/, (socket) => {
    guard.blocked.add('WebSocket ' + new URL(socket.url()).pathname)
  })
  return guard
}
