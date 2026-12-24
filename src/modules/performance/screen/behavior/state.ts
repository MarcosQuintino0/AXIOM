import type { BrowserContext, Route } from 'playwright'

import { isOwnOrigin, type Targets } from '../origins.js'
import type { Estado } from '../script-extras.js'

/** "/orders/{id}" and "/orders/*" match any single segment. */
export function samePath(pattern: string, path: string): boolean {
  const wanted = pattern.split('?')[0]!.split('/')
  const got = path.split('/')
  return (
    wanted.length === got.length &&
    wanted.every((part, i) => part === '*' || /^\{.*\}$/.test(part) || part === got[i])
  )
}

async function answer(route: Route, estado: Estado, origin: string): Promise<void> {
  if (estado.atraso_ms) await new Promise((resolve) => setTimeout(resolve, estado.atraso_ms))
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
): Promise<{ used: () => boolean }> {
  const [method, path = ''] = estado.api.split(' ')
  if (method !== 'GET') throw new Error(`estados só interceptam GET, não "${estado.api}"`)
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
    // The page may be gone before a delayed answer: nothing left to answer then.
    await answer(route, estado, targets.origem).catch(() => undefined)
  })
  return { used: () => used }
}
