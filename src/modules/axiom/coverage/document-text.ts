/** Structure of a Markdown document: paragraphs, items, tables and headings with their lines. */
import { redact } from '../../../context/safety.js'
import type { RuleOrigin } from './model.js'

/** Something that no source confirms, in the words shown to the person. */
export interface Doubt {
  kind: string
  title: string
  missing: string
  next: string
  observed?: string
}

/** One sentence of a document that states what must happen. */
export interface Statement {
  text: string
  file: string
  title: string
  line: number
  section: string
  origin: RuleOrigin
  key?: string
  /** Concrete steps, when the document gives them. */
  steps?: string[]
  /** Final result, when the document separates it from the steps. */
  expected?: string
  /** Headings above the section, the nearest one first. */
  parents?: string[]
  /** Main title of the document. It is a weak hint about a screen. */
  book?: string
  /** Part of the text that says where the rule happens, when it is not the whole text. */
  about?: string
  /** A plain declaration. It is a rule only below the heading of the screen where it happens. */
  declared?: boolean
  /** Why the text cannot be an expected result by itself. */
  doubt?: Doubt
}

/** Code comes first, because a mark inside it is only an example. */
const hidden =
  /^ {0,3}(`{3,}|~{3,})[^\n]*(?:\n(?! {0,3}\1)[^\n]*)*(?:\n[^\n]*)?|`[^`\n]+`|<!--[\s\S]*?(?:-->|$(?![\s\S]))|(?<!~)~~(?=[^\s~])(?:(?!~~|\n[ \t]*\n)[\s\S])+~~(?!~)/gm

/** Text without comments and struck parts. Lines keep their numbers. */
const visible = (text: string) =>
  text.replaceAll(hidden, (part) =>
    /^(?:<!--|~~[^~])/.test(part) ? part.replaceAll(/[^\n]+/g, '') : part,
  )

const strong = /(?!(?<=\d)\*\*\d)(?:\*{2,3}(?=\S)|(?<=\S)\*{2,3})/g
/** A mark opens or closes a word. Inside `10*2` and `qtd_itens` it belongs to the text. */
const opening = /(?<![\p{L}\p{N}\\])(?!\*\d[^*\n]*(?:\n|$))(?:\*|_{1,3})(?=[^\s*_])/gu
const closing = /(?!(?<=\d)\*\s*\d)(?<=[^\s*_\\])(?:\*|_{1,3})(?![\p{L}\p{N}*_])/gu

/** Text without the marks of Markdown and without anything that looks like a credential. */
export const plain = (text: string) =>
  visible(redact(text))
    .replaceAll(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll('`', '')
    .replaceAll(strong, '')
    .replaceAll(opening, '')
    .replaceAll(closing, '')
    .replaceAll(/\\(?=[*_~|#[\]<>])/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim()

export interface Block {
  kind: 'text' | 'item' | 'heading' | 'row' | 'break'
  /** Source text without the marker of the block. A paragraph keeps its line breaks. */
  text: string
  line: number
  /** Level of a heading, or the indentation of an item. */
  depth: number
  /** This row names the columns of a table. */
  header?: boolean
}
export interface Outline {
  /** Metadata between `---` at the top of the file. */
  front: string
  blocks: Block[]
  /** Scenarios written inside a fence of Markdown. */
  scenarios: { lines: string[]; line: number }[]
  /** A comment without its end hides everything after it. */
  open: boolean
}

const heading = /^\s{0,3}(#{1,6})[ \t]+(.+?)[ \t#]*$/
const fence = /^\s*(`{3,}|~{3,})\s*(\w*)/
const quoted = /^\s{0,3}(?:>\s?)+/
const listItem = /^(\s*)(?:[-*+]|(\d+)[.)])\s+(?:\[[xX ]\]\s+)?(.+)$/
const ruler = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/
const underline = /^\s{0,3}(?:(=+)|-{2,})\s*$/
const columns = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/
const inner = (row: string) => row.trim().replaceAll(/^\||\|$/g, '')

class OutlineReader {
  readonly blocks: Block[] = []
  readonly scenarios: Outline['scenarios'] = []
  /** Paragraph or item that the next line can continue. */
  private current: Block | undefined
  /** Mark that closes the code being skipped. */
  private mark = ''
  private fenced: Outline['scenarios'][number] | undefined
  private table = false

  private add(kind: Block['kind'], text: string, line: number, depth = 0) {
    const block: Block = { kind, text, line, depth }
    this.blocks.push(block)
    this.current = kind === 'text' || kind === 'item' ? block : undefined
    this.table = kind === 'row'
  }

  /** Lines of code are not rules. A fence of scenarios is kept apart. */
  private inFence(line: string, number: number) {
    const [, mark = '', language = ''] = fence.exec(line) ?? []
    if (this.mark) {
      if (mark.startsWith(this.mark) && !language) this.mark = ''
      else this.fenced?.lines.push(line)
      return true
    }
    if (!mark) return false
    this.mark = mark
    this.add('break', '', number)
    this.fenced = undefined
    if (/^(?:gherkin|feature|cucumber)$/i.test(language)) {
      this.fenced = { lines: [], line: number + 1 }
      this.scenarios.push(this.fenced)
    }
    return true
  }

  /** The line of dashes says that the line above it names the columns. */
  private nameColumns() {
    const { current } = this
    if (current?.kind === 'text') {
      const lines = current.text.split('\n')
      const last = lines.pop() ?? ''
      if (lines.length) current.text = lines.join('\n')
      else this.blocks.pop()
      this.add('row', inner(last), current.line + lines.length)
    }
    const row = this.blocks.at(-1)
    if (row?.kind === 'row') row.header = true
    this.table = true
  }

  private inTable(line: string, number: number) {
    if (!line.includes('|')) return false
    if (columns.test(line)) {
      this.nameColumns()
      return true
    }
    if (!this.table && !/^\s*\|.*\|\s*$/.test(line)) return false
    this.add('row', inner(line), number)
    return true
  }

  private inHeading(line: string, number: number) {
    const [, level, title] = heading.exec(line) ?? []
    if (level && title) {
      this.add('heading', title, number, level.length)
      return true
    }
    const under = underline.exec(line)
    const { current } = this
    if (under && current?.kind === 'text' && !current.text.includes('\n')) {
      current.kind = 'heading'
      current.depth = under[1] ? 1 : 2
      this.current = undefined
      return true
    }
    if (!ruler.test(line)) return false
    this.add('break', '', number)
    return true
  }

  read(source: string, number: number) {
    if (this.inFence(source, number)) return
    const line = source.replace(quoted, '')
    if (!line.trim()) {
      this.current = undefined
      this.table = false
      return
    }
    if (!this.inTable(line, number) && !this.inHeading(line, number)) this.inText(line, number)
  }

  private inText(line: string, number: number) {
    const [, space = '', order = '1', text] = listItem.exec(line) ?? []
    // "não pode passar de" and then "10. ..." is one paragraph, not a list that starts at ten.
    const wrapped = this.current?.kind === 'text' && order !== '1'
    if (text && !wrapped) this.add('item', text, number, space.replaceAll('\t', '    ').length)
    else if (this.current) this.current.text += `\n${line}`
    else this.add('text', line, number)
  }
}

/** Read the structure once. Comments, struck text and code are left out. */
export function outlineOf(content: string): Outline {
  const source = content.replace(/^\uFEFF/u, '').replaceAll('\r\n', '\n')
  const front = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(source)
  const top = front?.[0] ?? ''
  const body = source.slice(top.length)
  const reader = new OutlineReader()
  const first = top.split('\n').length
  for (const [index, line] of visible(body).split('\n').entries()) reader.read(line, first + index)
  const open = [...body.matchAll(hidden)].some(
    ([part]) => part.startsWith('<!--') && !part.endsWith('-->'),
  )
  return { front: front?.[1] ?? '', blocks: reader.blocks, scenarios: reader.scenarios, open }
}
