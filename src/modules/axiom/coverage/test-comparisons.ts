/**
 * Which test declarations hold a recognized comparison inside their own body. Nothing runs here.
 * The body is cut out of the file and goes through the same inventory reader as the whole file.
 */
import { discoverInventory } from '../../product-map/inventory/index.js'
import type { SourceFile } from './sources.js'

/** Source text of one possible test and nothing else of its file. */
interface Body {
  line: number
  text: string
}
interface Token {
  value: string
  line: number
}

const comment = String.raw`\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|#![^\r\n]*`
const quoted = String.raw`"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'`
const template = '`(?:\\\\[\\s\\S]|[^`\\\\])*`'
const word = String.raw`[\p{ID_Start}$_][\p{ID_Continue}$]*`
/** The same tokens as the inventory reader, so that both see the same declarations. */
const scriptToken = new RegExp([comment, quoted, template, word, String.raw`\s+|.`].join('|'), 'yu')
const pattern = /\/(?:\\.|\[(?:\\.|[^\]\\\r\n])*\]|[^/\\[\r\n])+\/[a-z]*/y
/** After one of these, a slash starts a regular expression and is not a division. */
const beforePattern =
  /^(?:[(,=:[!&|?{;+*%~^>-]|return|typeof|case|in|of|await|yield|throw|void|delete|else)$/

const newlines = (text: string) => text.match(/\r\n|[\n\r]/g)?.length ?? 0

function matchAt(expression: RegExp, content: string, index: number) {
  expression.lastIndex = index
  return expression.exec(content)?.[0]
}

/** Tokens without comments. A regular expression becomes a number: its brackets close nothing. */
function tokensOf(content: string): Token[] {
  const tokens: Token[] = []
  let line = 1
  for (let index = 0; index < content.length;) {
    const value = matchAt(scriptToken, content, index)
    if (!value) break
    const starts = value === '/' && beforePattern.test(tokens.at(-1)?.value ?? '(')
    const found = starts ? matchAt(pattern, content, index) : undefined
    if (found) tokens.push({ value: '0', line })
    else if (!/^(?:\s|\/[/*]|#!)/.test(value)) tokens.push({ value, line })
    line += newlines(value)
    index += (found ?? value).length
  }
  return tokens
}

function closings(tokens: readonly Token[]) {
  const open: number[] = []
  const closes = new Map<number, number>()
  for (const [index, { value }] of tokens.entries()) {
    if (value === '(') open.push(index)
    const start = value === ')' ? open.pop() : undefined
    if (start !== undefined) closes.set(start, index)
  }
  return closes
}

/** Calls that can declare a test, from the name to the closing bracket. */
function callsOf(tokens: readonly Token[]) {
  const closes = closings(tokens)
  const calls = new Map<number, number>()
  for (const [index, { value }] of tokens.entries()) {
    if (!/^(?:test|it|specify)$/.test(value)) continue
    if (tokens[index - 1]?.value === '.' && tokens[index - 2]?.value !== 'Deno') continue
    const close = closes.get(index + (tokens[index + 1]?.value === '.' ? 3 : 1))
    if (close !== undefined) calls.set(index, close)
  }
  return calls
}

/** A test inside another one keeps its own comparisons. */
function scriptBodies(content: string): Body[] {
  const tokens = tokensOf(content)
  const calls = callsOf(tokens)
  return [...calls].map(([start, end]) => {
    const parts: string[] = []
    for (let index = start; index <= end; index++) {
      const inner = index === start ? undefined : calls.get(index)
      if (inner === undefined) parts.push(tokens[index]?.value ?? '')
      else index = inner
    }
    return { line: tokens[start]?.line ?? 0, text: parts.join(' ') }
  })
}

const pythonText =
  /"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|#[^\r\n]*|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'/g

/** Text and comments without their content, on the same lines and columns. */
const pythonCode = (content: string) =>
  content.replaceAll(pythonText, (text) => {
    const blank = text.replaceAll(/[^\r\n]/g, ' ')
    return text.startsWith('#') ? blank : `_${blank.slice(1)}`
  })

const indentOf = (line: string) => line.length - line.trimStart().length
const depthOf = (line: string) =>
  (line.match(/[([{]/g)?.length ?? 0) - (line.match(/[)\]}]/g)?.length ?? 0)

/** What comes after the colon that ends the signature. */
function afterSignature(text: string) {
  let depth = 0
  for (let index = 0; index < text.length; index++) {
    const character = text.charAt(index)
    depth += depthOf(character)
    if (character === ':' && depth === 0) return text.slice(index + 1)
  }
  return ''
}

/** Lines until the first one that is not indented under the declaration. */
function pythonBody(lines: readonly string[], start: number) {
  const first = lines[start] ?? ''
  let depth = depthOf(first)
  let end = start + 1
  for (; end < lines.length; end++) {
    const line = lines[end] ?? ''
    if (depth <= 0 && line.trim() && indentOf(line) <= indentOf(first)) break
    depth += depthOf(line)
  }
  return afterSignature(lines.slice(start, end).join('\n')).replaceAll(';', '\n')
}

function pythonBodies(content: string): Body[] {
  const lines = pythonCode(content).split(/\r\n|[\n\r]/)
  return lines.flatMap((line, index) => {
    const name = /^\s*(?:async\s+)?def\s+(test_\w+)\(/.exec(line)?.[1]
    // The declaration is written again, so that the reader gives the title back.
    return name ? [{ line: index + 1, text: `def ${name}():\n${pythonBody(lines, index)}` }] : []
  })
}

const placeOf = (file: string, line: number, title: string) => JSON.stringify([file, line, title])

export type Compares = (file: string, line: number, title: string) => boolean

/** Tell whether one declaration compares something. An unclear body never does. */
export function comparisonsIn(files: readonly SourceFile[]): Compares {
  const bodies = files.flatMap(({ key, path, content }) =>
    (/\.py$/i.test(path) ? pythonBodies(content) : scriptBodies(content)).map((body) => ({
      ...body,
      ...{ key, path },
    })),
  )
  const { items } = discoverInventory(
    bodies.map(({ path, text }, id) => ({ id: String(id), kind: 'test', content: text, path })),
  )
  const read = Map.groupBy(items, (item) => item.sourceId)
  const known = new Map<string, boolean>()
  for (const [id, { key, line }] of bodies.entries()) {
    const found = read.get(String(id)) ?? []
    const [declaration] = found
    if (declaration?.kind !== 'test') continue
    const place = placeOf(key, line, declaration.title)
    const compares = found.some(
      (item) => item.kind === 'test-signal' && item.signal === 'assertion',
    )
    // Two equal titles on one line cannot be told apart, so both have to compare.
    known.set(place, compares && known.get(place) !== false)
  }
  return (file, line, title) => known.get(placeOf(file, line, title)) === true
}
