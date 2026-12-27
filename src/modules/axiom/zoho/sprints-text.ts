/** Turns the rich text of Zoho into plain text. Nothing here is ever rendered as markup. */
import { redact } from '../../../context/safety.js'

const named: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  bull: '•',
  middot: '·',
  laquo: '«',
  raquo: '»',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  deg: '°',
  ordm: 'º',
  ordf: 'ª',
  sect: '§',
  euro: '€',
  copy: '©',
  reg: '®',
  trade: '™',
  times: '×',
  rarr: '→',
  larr: '←',
  ccedil: 'ç',
  ntilde: 'ñ',
}
const accents: Readonly<Record<string, string>> = {
  acute: '\u0301',
  grave: '\u0300',
  circ: '\u0302',
  tilde: '\u0303',
  uml: '\u0308',
}

function character(code: string) {
  const hex = /^x/i.test(code)
  const point = Number.parseInt(hex ? code.slice(1) : code, hex ? 16 : 10)
  const valid = point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
  return valid ? String.fromCodePoint(point) : ''
}

function entity(whole: string, name: string) {
  if (name.startsWith('#')) return character(name.slice(1))
  const known = Object.hasOwn(named, name.toLowerCase()) ? named[name.toLowerCase()] : undefined
  if (known) return /^[A-Z]/.test(name) && /^\p{L}$/u.test(known) ? known.toUpperCase() : known
  const [, letter = '', accent = ''] = /^([a-z])(acute|grave|circ|tilde|uml)$/i.exec(name) ?? []
  return letter ? (letter + accents[accent.toLowerCase()]).normalize('NFC') : whole
}

const decode = (text: string) =>
  text.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi, (whole, name: string) =>
    entity(whole, name),
  )

const hidden = new Set(['script', 'style', 'template', 'noscript', 'svg', 'iframe', 'object'])
const breaking = new Set(
  'address article blockquote br dd div dl dt h1 h2 h3 h4 h5 h6 hr li ol p pre section table tr ul'.split(
    ' ',
  ),
)
const imageName = (tag: string) =>
  /\s(?:alt|title|data-filename)\s*=\s*(?:"([^"]{1,200})"|'([^']{1,200})')/i
    .exec(tag)
    ?.slice(1)
    .find(Boolean) ?? ''

/** What replaces one tag. Images leave a mark, because the text may depend on them. */
function replacement(tag: string, name: string, images: string[]) {
  if (name === 'img') {
    const label = decode(imageName(tag)).trim() || `Imagem ${images.length + 1}`
    images.push(label)
    return ` [imagem: ${label}] `
  }
  if (name === 'li') return tag.startsWith('</') ? '' : '\n• '
  if (name === 'td' || name === 'th') return tag.startsWith('</') ? ' | ' : ''
  return breaking.has(name) ? '\n' : ''
}

interface Tag {
  text: string
  name: string
  /** First position after the tag. */
  end: number
}
/** The tag that starts here. An unfinished one ends the text. */
function tagAt(html: string, start: number): Tag | undefined {
  const comment = html.startsWith('<!--', start)
  const close = comment ? '-->' : '>'
  const found = html.indexOf(close, start)
  if (found < 0) return undefined
  const end = found + close.length
  const text = html.slice(start, end)
  return { text, name: /^<\/?([a-z0-9]+)/i.exec(text)?.[1]?.toLowerCase() ?? '', end }
}
const hides = ({ text, name }: Tag) =>
  hidden.has(name) && !text.startsWith('</') && !text.endsWith('/>')

/** Reads the text once, from start to end, so that its size is the only cost. */
function withoutTags(html: string, images: string[]) {
  const lower = html.toLowerCase()
  const parts: string[] = []
  let from = 0
  for (let start = html.indexOf('<'); start >= 0; start = html.indexOf('<', from)) {
    parts.push(html.slice(from, start))
    from = start + 1
    if (!/[a-z/!?]/i.test(html[from] ?? '')) {
      parts.push('<')
      continue
    }
    const tag = tagAt(html, start)
    // The rest was cut in the source. It stays as text, except for a hidden comment.
    if (!tag) return parts.join('') + (html.startsWith('<!--', start) ? '' : html.slice(start))
    parts.push(replacement(tag.text, tag.name, images))
    from = hides(tag) ? lower.indexOf(`</${tag.name}`, tag.end) : tag.end
    if (from < 0) return parts.join('')
  }
  return parts.join('') + html.slice(from)
}

/** Addresses of files in Zoho may carry a temporary access in their query. */
const withoutAccess = (text: string) =>
  text.replace(
    /(https?:\/\/[a-z0-9.-]{0,200}zoho[a-z0-9.-]{0,60}(?:\/[^\s?#"'<>]{0,1000})?)\?[^\s"'<>#]*/gi,
    '$1',
  )

export interface PlainText {
  text: string
  /** Names of the images found in the text, in order. Their addresses are thrown away. */
  images: string[]
  /** The text was longer than the limit. */
  cut: boolean
}
const maxText = 200_000

/** Plain text of a rich field, without markup, addresses of images or known credentials. */
export function plainText(value: unknown): PlainText {
  const source = typeof value === 'string' ? value : ''
  const images: string[] = []
  const text = redact(withoutAccess(decode(withoutTags(source.slice(0, maxText), images))))
    .replaceAll('\r', '')
    .replace(/[^\S\n]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { text, images: images.map((name) => plainLabel(name)), cut: source.length > maxText }
}

/** One line of plain text, such as a title or the name of a person. */
export function plainLabel(value: unknown, max = 1000): string {
  if (typeof value === 'number') return String(value)
  if (typeof value !== 'string') return ''
  const source = value.slice(0, max * 4)
  return redact(withoutAccess(decode(withoutTags(source, []))))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}
