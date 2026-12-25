import type { BrowserContext, Request, Route } from 'playwright'

import { isOwnOrigin, type Targets } from '../origins.js'
import type { Estado } from '../script-extras.js'

/** "/orders/{id}" and "/orders/*" match any single segment. */
function samePath(pattern: string, path: string): boolean {
  const wanted = pattern.split('?')[0]!.split('/')
  const got = path.split('/')
  return (
    wanted.length === got.length &&
    wanted.every((part, i) => part === '*' || /^\{.*\}$/.test(part) || part === got[i])
  )
}

/** The simulated state of one situation, as seen by who reads the screen. */
export interface SimulatedState {
  used: () => boolean
  /** Delayed requests whose answer waits for the reading of the loading screen. */
  held: ReadonlySet<Request>
  /** The loading screen showed up: its answers wait for `release`, whatever the clock says. */
  hold: () => void
  release: () => void
}

/**
 * Decides when a delayed answer may go. A clock alone would make the loading screen depend on the
 * speed of the machine: the other parts of the page may or may not be ready by then.
 */
function createGate(limitMs: number) {
  let open = () => {}
  const released = new Promise<void>((resolve) => (open = resolve))
  const held = new Set<Request>()
  let holding = false
  const wait = async (request: Request) => {
    held.add(request)
    // Without a loading screen to read, the answer goes after the delay, as declared.
    const timer = setTimeout(() => !holding && open(), limitMs)
    await released
    clearTimeout(timer)
    held.delete(request)
  }
  return { held, wait, hold: () => void (holding = true), release: () => open() }
}

async function answer(route: Route, estado: Estado, origin: string): Promise<void> {
  if (estado.status === undefined && estado.corpo === undefined) return route.fallback()
  await route.fulfill({
    status: estado.status ?? 200,
    contentType: 'application/json',
    headers: {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
    },
    body: JSON.stringify(estado.corpo ?? {}),
  })
}

/**
 * Answer the declared GET with the declared state. Everything else falls back to the read-only
 * guard, registered before, so no write reaches the server because of a state.
 */
export async function simulateState(
  context: BrowserContext,
  estado: Estado,
  targets: Targets,
  timeoutMs: number,
): Promise<SimulatedState> {
  const [method, path = ''] = estado.api.split(' ')
  if (method !== 'GET') throw new Error(`estados só interceptam GET, não "${estado.api}"`)
  const delay = estado.atraso_ms
  const gate = createGate(Math.max(delay ?? 0, timeoutMs / 2))
  let used = false
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const matches =
      request.method() === 'GET' &&
      ['xhr', 'fetch', 'document'].includes(request.resourceType()) &&
      isOwnOrigin(url, targets) &&
      samePath(path, url.pathname)
    if (!matches) return route.fallback()
    used = true
    // A page made by the server has no loading screen of its own: there the clock decides.
    if (delay && request.resourceType() === 'document')
      await new Promise((resolve) => setTimeout(resolve, delay))
    else if (delay) await gate.wait(request)
    // The page may be gone before a delayed answer: nothing left to answer then.
    await answer(route, estado, targets.origem).catch(() => undefined)
  })
  return { used: () => used, held: gate.held, hold: gate.hold, release: gate.release }
}
