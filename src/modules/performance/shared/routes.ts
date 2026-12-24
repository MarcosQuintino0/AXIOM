/** Routes of the API, with the identifiers of the address replaced, so calls can be grouped. */

const IDENTIFIER =
  /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})$/i

/** "GET /api/v1/orders/{id}" for a method and a path without query. */
export function routeOf(method: string, path: string): string {
  const parts = path.split('/').map((part) => (IDENTIFIER.test(part) ? '{id}' : part))
  return `${method.toUpperCase()} ${parts.join('/')}`
}

const shape = (route: string) => {
  const [method = '', path = ''] = route.split(/\s+/, 2)
  const clean = path
    .split('?')[0]!
    .replace(/\{[^}]*\}/g, '{}')
    .replace(/\/$/, '')
  return {
    method: method.toUpperCase(),
    path: routeOf(method, clean).split(' ')[1]!.replaceAll('{id}', '{}'),
  }
}

/** Same route when the paths match or one of them lacks a prefix such as /api/v1. */
export function sameRoute(left: string, right: string): boolean {
  const [a, b] = [shape(left), shape(right)]
  return (
    a.method === b.method &&
    (a.path === b.path || a.path.endsWith(b.path) || b.path.endsWith(a.path))
  )
}
