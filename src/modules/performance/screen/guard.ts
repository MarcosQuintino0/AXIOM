import type { BrowserContext } from 'playwright'

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Let the screen only read. Every other method is aborted unless listed in `permitir`, and
 * WebSockets never reach a server. Returns the refused requests, without their query.
 */
export async function readOnly(
  context: BrowserContext,
  permitir: readonly string[],
): Promise<Set<string>> {
  const blocked = new Set<string>()
  const allowed = new Set(permitir)
  await context.route('**/*', async (route) => {
    const method = route.request().method()
    const entry = `${method} ${new URL(route.request().url()).pathname}`
    if (READ_METHODS.has(method) || allowed.has(entry)) return route.continue()
    blocked.add(entry)
    return route.abort('blockedbyclient')
  })
  // A routed socket that is never connected looks open to the page and sends nothing.
  await context.routeWebSocket(/.*/, (socket) => {
    blocked.add('WebSocket ' + new URL(socket.url()).pathname)
  })
  return blocked
}
