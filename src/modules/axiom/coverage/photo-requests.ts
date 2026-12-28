/**
 * What the browser may ask for while it takes a picture. Playwright does not show the next address
 * of a redirect to the route, so each answer is read here and no redirect is left to the browser.
 */
import type { APIResponse, BrowserContext, Page, Request, Route } from 'playwright'

const redirects = new Set([301, 302, 303, 307, 308])
const methods = new Set(['GET', 'HEAD'])

/** Longest chain of redirects that is followed inside the product. */
export const maxHops = 5

/** Where the product sent the screen itself, which only the caller can follow. */
export interface Detour {
  /** Next address inside the product. */
  next?: string
  /** The product tried to leave its registered address. */
  outside: boolean
  /** Called when one of the two above is known. */
  turn?: () => void
}

export interface Fence {
  origin: string
  /** How long one answer may take, in milliseconds. */
  timeout: number
}

/** Address of a redirect, undefined for any other answer. An unreadable address is never inside. */
function targetOf(response: APIResponse, from: string) {
  const { location } = response.headers()
  if (!redirects.has(response.status()) || !location) return undefined
  return URL.canParse(location, from) ? new URL(location, from) : new URL('about:blank')
}

function opensScreen(request: Request, page: Page) {
  if (!request.isNavigationRequest()) return false
  try {
    return request.frame() === page.mainFrame()
  } catch {
    // The frame of a new window is not known yet, and a new window is not the screen.
    return false
  }
}

/** Answer of a file of the screen, following only redirects inside the product. */
async function settle(route: Route, { origin, timeout }: Fence) {
  let url = route.request().url()
  for (let hop = 0; hop <= maxHops; hop++) {
    const response = await route.fetch({ url, maxRedirects: 0, timeout })
    const target = targetOf(response, url)
    if (!target) return route.fulfill({ response })
    if (target.origin !== origin) break
    url = target.href
  }
  return route.abort('blockedbyclient')
}

/** Answer of the screen itself. A redirect stops here, so that the address on screen stays true. */
async function visit(route: Route, { origin, timeout }: Fence, detour: Detour) {
  const response = await route.fetch({ maxRedirects: 0, timeout })
  const target = targetOf(response, route.request().url())
  if (!target) return route.fulfill({ response })
  if (target.origin === origin) detour.next = target.href
  else detour.outside = true
  // The navigation can reject and install the next callback before abort resolves.
  const turn = detour.turn
  await route.abort('aborted')
  turn?.()
}

/** Keep every request of the context inside one origin and limited to reading. */
export async function fenceRequests(context: BrowserContext, page: Page, fence: Fence) {
  const detour: Detour = { outside: false }
  await context.route('**/*', async (route) => {
    const request = route.request()
    const own = new URL(request.url()).origin === fence.origin
    try {
      if (!own || !methods.has(request.method())) await route.abort()
      else if (opensScreen(request, page)) await visit(route, fence, detour)
      else await settle(route, fence)
    } catch {
      // The product did not answer, or the picture ended before this answer.
      await route.abort().catch(() => undefined)
    }
  })
  await context.routeWebSocket('**/*', (socket) => socket.close())
  return detour
}
