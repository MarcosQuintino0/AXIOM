/*
 * Convention for every component: a parameter whose name ends in `Html` is trusted markup built
 * by other components. Every other string is plain text and is escaped inside the component.
 */

/** Escape text for element content and quoted attributes. */
export function esc(text: string | number) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** Concatenate markup, skipping the parts a condition left out. */
export function join(...partsHtml: (string | false | undefined)[]) {
  return partsHtml.filter(Boolean).join('')
}

/** Build a panel address. The result is plain text: components escape it. */
export function href(view: string, query: Record<string, string | number> = {}) {
  const params = new URLSearchParams({ view })
  for (const [name, value] of Object.entries(query)) params.set(name, String(value))
  return '?' + params.toString()
}
