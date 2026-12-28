/**
 * Names that the sources give to each screen. The order of the files never decides: the strongest
 * kind of source wins, then the name that more files use, then the first file by name.
 */
import { safeLabel } from '../../../context/safety.js'
import { html } from './area-paths.js'
import { fold } from './model.js'
import type { SourceFile } from './sources.js'

/** From the weakest to the strongest source of a name. */
const strength = { brand: 0, pageTitle: 1, routeName: 2, link: 3, menu: 4, declared: 5 }
type Origin = keyof typeof strength

interface Candidate {
  text: string
  origin: Origin
  files: Set<string>
}

/** The quote that opens the address also closes it. Otherwise a script joins the rest of it. */
const linkText =
  /<(a|Link|NavLink|RouterLink|router-link)\b([^>]*?\s)(?:href|to)=(["'])([^"']+)\3([^>]*)>([\s\S]{1,400}?)<\/\1>/g
const menu = /<nav(?=[\s>])[\s\S]*?(?:<\/nav>|$)/g
const brand = /\bclass(?:Name)?=["'][^"']*(?<![a-z])(?:brand|logo)(?![a-z])/i

/** Complete text between quotes. A script that joins or changes it does not give a name. */
const quoted = (name: string) =>
  `(?<${name}Quote>["'\`])(?<${name}>(?:\\\\.|(?!\\k<${name}Quote>)[^\\\\\\r\\n])+)\\k<${name}Quote>(?!\\s*[+.])`
const property = (names: string, value: string) => `\\b(?:${names})\\s*:\\s*${quoted(value)}`
const inOrder = (first: string, second: string) => new RegExp(`${first}[^{}]{0,160}?${second}`, 'g')
const label = property('label|title|titulo|nome', 'text')
const pathThenLabel = inOrder(property('path', 'address'), label)
const labelThenPath = inOrder(label, property('path|to|href', 'address'))
const pathThenName = inOrder(property('path', 'address'), property('name', 'text'))
/** An address such as `/admin/*` does not open a comment. An open one goes to the end. */
const comments =
  /<!--[\s\S]*?(?:-->|$(?![\s\S]))|(?<=^|[\s{;(,])\/\*[\s\S]*?(?:\*\/|$(?![\s\S]))|^[ \t]*\/\/[^\r\n]*/gm

const scripts = /<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$(?![\s\S]))/gi

/** What a link does, not what the screen is called. */
const action =
  /^(?:(?:voltar|volte|ver|veja|abrir|abra|acessar|acesse|ir|clique|saiba|leia|back|go|view|see|open|click|read)(?:\s.*)?|cancelar|fechar|continuar|avancar|proxim[oa]|anterior|editar|detalhes?|mais|aqui|cancel|close|continue|next|previous|edit|details?|more|here)$/

const withoutTags = (text: string) =>
  text
    .replaceAll(/<[^>]*aria-hidden=["']true["'][^>]*>[^<]*<\/[^>]+>/g, ' ')
    .replaceAll(/<[^>]*>/g, ' ')

const clean = (text: string) =>
  safeLabel(
    withoutTags(text)
      .replaceAll('&amp;', '&')
      .replaceAll(/\s+/g, ' ')
      .replace(/^[^\p{L}\p{N}]+/u, '')
      .trim(),
    80,
  )

/** The text leaves the quotes of the script, such as `>' + label + '<`, `>', label, '<` or `>'.concat(`. */
const leavesQuotes = /["'`]\s*(?:[+,](?:[\s\S]*[+,])?\s*["'`]|\.\w+\()/
/** An open expression, or a mark that the build replaces, such as `%TITLE%`. */
const placeholder = /[{}$]|%\w+%/

interface Link {
  origin: Origin
  address: string
  text: string
}
/** Links with their place: the menu says the name of the screen, and the brand says the product. */
function linksOf(content: string): Link[] {
  const inMenu = new Set(
    [...content.matchAll(menu)].flatMap(({ index, 0: text }) =>
      [...text.matchAll(linkText)].map((link) => index + link.index),
    ),
  )
  return [...content.matchAll(linkText)].map((match) => {
    const [, tag, before = '', , address = '', after = '', text = ''] = match
    if (brand.test(before + after)) return { origin: 'brand', address, text }
    if (tag === 'NavLink') return { origin: 'declared', address, text }
    return { origin: inMenu.has(match.index) ? 'menu' : 'link', address, text }
  })
}

/** Gives the comparable address of a link found in a file, or undefined when it is not a screen. */
export type AddressOf = (file: SourceFile, address: string) => string | undefined

export class Labels {
  private readonly byScope = new Map<string, Map<string, Candidate[]>>()

  add(scope: string, address: string, name: { text: string; origin: Origin; file: string }) {
    const text = clean(name.text)
    if (!text || placeholder.test(withoutTags(name.text)) || action.test(fold(text).trim())) return
    const known = this.byScope.get(scope) ?? new Map<string, Candidate[]>()
    this.byScope.set(scope, known)
    const list = known.get(address) ?? []
    known.set(address, list)
    const same = list.find((item) => item.text === text && item.origin === name.origin)
    if (same) same.files.add(name.file)
    else list.push({ text, origin: name.origin, files: new Set([name.file]) })
  }

  /** Read the menus, links and routes of one file. */
  read(scope: string, file: SourceFile, addressOf: AddressOf) {
    const markup = file.content.replaceAll(comments, ' ')
    const page = html.test(file.path)
    // The text of a page has no quotes to leave, but its scripts do.
    const content = page ? markup.replaceAll(scripts, ' ') : markup
    const keep = (origin: Origin, value: string, text: string) => {
      const address = addressOf(file, value.split(/[?#]/)[0] ?? '')
      if (address) this.add(scope, address, { text, origin, file: file.key })
    }
    const pairs = (pattern: RegExp) =>
      [...content.matchAll(pattern)].map(
        ({ groups }) =>
          [groups?.address ?? '', (groups?.text ?? '').replaceAll(/\\(["'`])/g, '$1')] as const,
      )
    for (const link of linksOf(content))
      if (page || !leavesQuotes.test(withoutTags(link.text)))
        keep(link.origin, link.address, link.text)
    for (const [address, text] of pairs(pathThenLabel)) keep('declared', address, text)
    for (const [address, text] of pairs(labelThenPath)) keep('declared', address, text)
    for (const [address, text] of pairs(pathThenName)) keep('routeName', address, text)
  }

  /** Best names of one address. More than one means that the sources do not agree. */
  private best(scope: string, address: string): string[] {
    const list = this.byScope.get(scope)?.get(address) ?? []
    const value = (item: Candidate) => strength[item.origin] * 10_000 + item.files.size
    const top = Math.max(...list.map(value))
    return list.filter((item) => value(item) === top).map(({ text }) => text)
  }
  /** Name of an address in the first scope that has one. */
  of(scopes: readonly string[], address: string) {
    return scopes.flatMap((scope) => this.best(scope, address))[0]
  }
  /** Different names with the same strength. The map uses the first one. */
  ties(scope: string, address: string) {
    const names = this.best(scope, address)
    return new Set(names.map(fold)).size > 1 ? names : []
  }
}
