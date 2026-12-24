const escape = (text: string) => text.replace(/[.*+?^$()|[\]\\/{}]/g, '\\$&')

/**
 * One rule for what the screen measures and what the Network panel lists: the whole path of the
 * API, with no other prefix than the one of the mission address. It applies to the host, path and
 * query without the scheme, which is what DevTools tests a Filter expression against.
 */
export function apiRule(api: string, prefix = ''): { method: string; pattern: RegExp } {
  const [method = '', path = ''] = api.trim().split(/\s+/)
  const route = (path.split('?')[0] ?? '')
    .replace(/\/$/, '')
    .split(/\{[^}]*\}/)
    .map(escape)
    .join('[^\\/?]+')
  const base = prefix.replace(/\/$/, '')
  const optional = base ? `(${escape(base)})?` : ''
  return {
    method: method.toUpperCase(),
    pattern: new RegExp(`^[^\\/]+${optional}${route}\\/?(\\?|$)`),
  }
}

/**
 * Text of the Filter field of DevTools that applies the same rule. DevTools ends the expression at the
 * first slash without a backslash, even inside brackets.
 */
export function networkFilter(api: string, prefix = ''): string {
  const { method, pattern } = apiRule(api, prefix)
  return `method:${method} /${pattern.source}/`
}
