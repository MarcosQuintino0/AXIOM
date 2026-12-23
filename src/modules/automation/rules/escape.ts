import { posix } from 'node:path'

// An empty comment splits the text, so the renderer cannot turn it into an automatic link,
// a mention or an issue reference.
const BREAK = '<!-- -->'
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }

/** Render untrusted single-line text as inert Markdown, including inside a table cell. */
export function inert(value: string) {
  return value
    .replace(/[\\`*_[\]{}()#|~$!&<>]/g, (char) => ENTITIES[char] ?? '\\' + char)
    .replace(/\/(?=\/)|\bwww(?=\.)/gi, (match) => match + BREAK)
    .replaceAll('@', BREAK + '@' + BREAK)
    .replace(/\\#(?=\d)/g, '\\#' + BREAK)
    .replace(/\b(mailto|xmpp):/gi, '$1' + BREAK + ':')
}

function encodeSegment(segment: string) {
  return encodeURIComponent(segment).replace(
    /[!'()]/g,
    (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase(),
  )
}

/** Build the encoded link from the generated document to a project file. */
export function relativeLink(document: string, target: string, anchor?: string) {
  const path = posix.relative(posix.dirname(document), target)
  const link = path.split('/').map(encodeSegment).join('/')
  return anchor === undefined ? link : link + '#' + encodeSegment(anchor)
}
