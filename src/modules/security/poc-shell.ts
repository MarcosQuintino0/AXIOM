/** Small shell-aware helpers: enough to read proof commands without running them. */

/** Join lines continued with a trailing backslash or backtick. */
export function joinContinuations(text: string): string {
  return text.replace(/\\\r?\n/g, ' ').replace(/`\r?\n/g, ' ')
}

function isSeparator(char: string, before: string, after: string): boolean {
  if (char === '\n' || char === ';' || char === '|') return true
  return char === '&' && before !== '>' && after !== '>'
}

/** Copy a quoted segment starting at the opening quote; returns the text and the next index. */
function quotedSegment(text: string, start: number): [string, number] {
  const quote = text[start] ?? ''
  let end = start + 1
  while (end < text.length && text[end] !== quote)
    end += quote === '"' && text[end] === '\\' ? 2 : 1
  return [text.slice(start, end + 1), end + 1]
}

type Kind = 'quote' | 'open' | 'close' | 'separator' | 'plain'

function splits(depth: number, braces: number, char: string, before: string, next: string) {
  return depth === 0 && braces === 0 && isSeparator(char, before, next)
}

function kindAt(text: string, index: number, depth: number, braces: number): Kind {
  const char = text[index] ?? ''
  const next = text[index + 1] ?? ''
  if (char === "'" || char === '"') return 'quote'
  if (char === '$' && next === '(') return 'open'
  if (char === ')' && depth > 0) return 'close'
  return splits(depth, braces, char, text[index - 1] ?? '', next) ? 'separator' : 'plain'
}

interface Cursor {
  text: string
  index: number
  depth: number
  /** Open PowerShell hash literals (@{ ... }), whose ; separate pairs, not statements. */
  braces: number
  current: string
  out: string[]
}

function takeQuote(cursor: Cursor): void {
  const [segment, after] = quotedSegment(cursor.text, cursor.index)
  cursor.current += segment
  cursor.index = after
}

function takeSeparator(cursor: Cursor): void {
  const char = cursor.text[cursor.index] ?? ''
  const doubled = (char === '|' || char === '&') && cursor.text[cursor.index + 1] === char
  cursor.out.push(cursor.current)
  cursor.current = ''
  cursor.index += doubled ? 2 : 1
}

function takePlain(cursor: Cursor, kind: Kind): void {
  const char = cursor.text[cursor.index] ?? ''
  if (char === '@' && cursor.text[cursor.index + 1] === '{') {
    cursor.braces++
    cursor.current += '@{'
    cursor.index += 2
    return
  }
  if (char === '}' && cursor.braces > 0) cursor.braces--
  const opens = kind === 'open'
  cursor.depth += opens ? 1 : kind === 'close' ? -1 : 0
  cursor.current += opens ? '$(' : (cursor.text[cursor.index] ?? '')
  cursor.index += opens ? 2 : 1
}

function advance(cursor: Cursor, kind: Kind): void {
  if (kind === 'quote') takeQuote(cursor)
  else if (kind === 'separator') takeSeparator(cursor)
  else takePlain(cursor, kind)
}

/** Split a script into statements at newlines, ; | && and ||, outside quotes and $(...). */
export function splitStatements(text: string): string[] {
  const cursor: Cursor = { text, index: 0, depth: 0, braces: 0, current: '', out: [] }
  while (cursor.index < text.length)
    advance(cursor, kindAt(text, cursor.index, cursor.depth, cursor.braces))
  cursor.out.push(cursor.current)
  return cursor.out.map((item) => item.trim()).filter(Boolean)
}

function matching(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')' && --depth === 0) return i
  }
  return text.length
}

/** Inner text of every $(...) and `...` found in a statement. */
export function substitutions(text: string): string[] {
  const found: string[] = []
  for (let i = text.indexOf('$('); i >= 0; i = text.indexOf('$(', i + 2)) {
    const end = matching(text, i + 1)
    found.push(text.slice(i + 2, end))
  }
  for (const match of text.matchAll(/`([^`]+)`/g)) found.push(match[1] ?? '')
  return found
}

/** Index of the end of the quote, backtick or $(...) group that starts at `start`. */
function groupEnd(text: string, start: number): number {
  const char = text[start] ?? ''
  if (char === '$') return matching(text, start + 1)
  const found = text.indexOf(char, start + 1)
  return found < 0 ? text.length : found
}

/** The text one character (or quoted group) adds to a word, and the index of its last character. */
function wordPiece(statement: string, index: number): [string, number] {
  const char = statement[index] ?? ''
  if (char === "'") {
    const end = groupEnd(statement, index)
    return [statement.slice(index + 1, end), end]
  }
  if (char === '"') {
    const end = quotedSegment(statement, index)[1] - 1
    return [statement.slice(index + 1, end).replace(/\\(["\\$`])/g, '$1'), end]
  }
  if ((char === '$' && statement[index + 1] === '(') || char === '`') {
    const end = groupEnd(statement, index)
    return [statement.slice(index, end + 1), end]
  }
  return [char, index]
}

/** Marks a quoted word that looks like a redirection, so it is read as text. */
export const QUOTED = '\u0001'

function finish(word: string, quoted: boolean): string {
  return quoted && /^(?:\d+|&)?[<>]/.test(word) ? QUOTED + word : word
}

/** Words of a statement. Quotes are removed; $(...) and backtick groups stay whole inside a word. */
export function tokenize(statement: string): string[] {
  const words: string[] = []
  let current = ''
  let started = false
  let quoted = false
  for (let index = 0; index < statement.length; index++) {
    const char = statement[index] ?? ''
    if (/\s/.test(char)) {
      if (started) words.push(finish(current, quoted))
      current = ''
      started = false
      quoted = false
      continue
    }
    started = true
    quoted ||= char === "'" || char === '"'
    const [piece, end] = wordPiece(statement, index)
    current += piece
    index = end
  }
  if (started) words.push(finish(current, quoted))
  return words
}

/** Remainder of a value that starts with $(...) or a backtick group, when anything follows it. */
export function afterLeadingSubstitution(value: string): string | undefined {
  const text = value.trim()
  if (!text.startsWith('$(') && !text.startsWith('`')) return undefined
  return text.slice(groupEnd(text, 0) + 1).trim()
}

/** Remove single-quoted segments, which the shell never expands. */
export function withoutSingleQuotes(text: string): string {
  return text.replace(/'[^']*'/g, "''")
}
