const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Escape text for HTML content and attribute values. Every dynamic string goes through here. */
export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char)
}

/** Paragraphs from blank-line separated text. Single line breaks stay as line breaks. */
export function paragraphs(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((block) => '<p>' + esc(block.trim()).replaceAll('\n', '<br>') + '</p>')
    .join('')
}

/** A list of escaped items. */
export function list(items: readonly string[], ordered = false): string {
  if (!items.length) return ''
  const tag = ordered ? 'ol' : 'ul'
  return `<${tag}>${items.map((item) => '<li>' + item + '</li>').join('')}</${tag}>`
}

/** Anchor id derived from a finding id. Restricted to safe characters. */
export function anchor(id: string): string {
  return (
    'f-' +
    id.replace(/[^A-Za-z0-9-]/g, (char) =>
      char === '_' ? '__' : '_' + char.charCodeAt(0).toString(16) + '_',
    )
  )
}
