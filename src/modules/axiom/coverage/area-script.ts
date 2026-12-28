/**
 * Words and brackets of a script, enough to find the object or the tag around a route. It is not a
 * complete parser: when the brackets do not match, `balanced` says that the nesting is not known.
 */
interface Token {
  value: string
  line: number
}
export interface Script {
  tokens: readonly Token[]
  /** Opening bracket around each token, or -1. */
  around: readonly number[]
  balanced: boolean
  at: (index: number) => string
  /** The token without quotes, for names of properties. */
  nameAt: (index: number) => string
  lineAt: (index: number) => number
  closeOf: (open: number) => number | undefined
  /** Position of the value of each property written directly in one object. */
  propertiesOf: (open: number) => ReadonlyMap<string, number>
}

const token =
  /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|`(?:\\[\s\S]|[^`\\])*`|[\p{ID_Start}$_][\p{ID_Continue}$]*|\s+|./gu
const pairs = new Map([
  [')', '('],
  [']', '['],
  ['}', '{'],
])

/** Fixed text between quotes. A template with an expression has no fixed text. */
export function literal(value: string) {
  if (!/^(["'`])[\s\S]*\1$/.test(value) || value.length < 2) return undefined
  if (value.startsWith('`') && value.includes('$' + '{')) return undefined
  return value.slice(1, -1).replaceAll(/\\(["'`\\])/g, '$1')
}

function tokensOf(content: string) {
  const tokens: Token[] = []
  let line = 1
  for (const [value] of content.matchAll(token)) {
    if (!/^(?:\s|\/[/*])/.test(value)) tokens.push({ value, line })
    line += value.split('\n').length - 1
  }
  return tokens
}

function bracketsOf(tokens: readonly Token[]) {
  const closes = new Map<number, number>()
  const around: number[] = []
  const open: number[] = []
  let balanced = true
  for (const [index, { value }] of tokens.entries()) {
    const start = open.at(-1) ?? -1
    const wanted = pairs.get(value)
    if (wanted && tokens[start]?.value === wanted) {
      closes.set(start, index)
      open.pop()
    } else if (wanted) balanced = false
    around.push(open.at(-1) ?? -1)
    if (/^[([{]$/.test(value)) open.push(index)
  }
  return { closes, around, balanced: balanced && !open.length }
}

/** Split a script and find what is inside what. */
export function readScript(content: string): Script {
  const tokens = tokensOf(content)
  const { closes, around, balanced } = bracketsOf(tokens)
  const at = (index: number) => tokens[index]?.value ?? ''
  const nameAt = (index: number) => literal(at(index)) ?? at(index)
  const known = new Map<number, Map<string, number>>()
  const propertiesOf = (open: number) => {
    const before = known.get(open)
    if (before) return before
    const found = new Map<string, number>()
    const end = closes.get(open) ?? open
    for (let index = open + 1; index < end; index += 1) {
      if (index === open + 1 || at(index - 1) === ',') {
        const next = at(index + 1)
        if (next === ':') found.set(nameAt(index), index + 2)
        else if (/^[,}(]$/.test(next)) found.set(nameAt(index), index)
      }
      index = closes.get(index) ?? index
    }
    known.set(open, found)
    return found
  }
  return {
    ...{ tokens, around, balanced, at, nameAt, propertiesOf },
    lineAt: (index) => tokens[index]?.line ?? 0,
    closeOf: (open) => closes.get(open),
  }
}

export interface Tag {
  /** Position of the value of each attribute. */
  attributes: ReadonlyMap<string, number>
  end: number
  /** The tag closes itself, so nothing is inside it. */
  alone: boolean
}

/** Tag whose name is at this position, or undefined when it does not end. */
export function tagAt({ tokens, at, closeOf }: Script, start: number): Tag | undefined {
  const attributes = new Map<string, number>()
  for (let index = start + 1; index < tokens.length; index += 1) {
    const value = at(index)
    if (value === '<') return undefined
    if (value === '>') return { attributes, end: index, alone: at(index - 1) === '/' }
    if (at(index + 1) === '=') attributes.set(value, index + 2)
    if (value !== '{') continue
    const close = closeOf(index)
    if (close === undefined) return undefined
    index = close
  }
  return undefined
}

/** Fixed text of an attribute, written with or without braces. */
export const attribute = ({ at }: Script, position: number) =>
  literal(at(at(position) === '{' && at(position + 2) === '}' ? position + 1 : position))
