export interface Token {
  text: string
  type: 'name' | 'string' | 'number' | 'punct'
  line: number
  column: number
}

// Every alternative consumes its input without nested repetition, so matching stays linear.
const javaToken =
  /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|"""[\s\S]*?(?:"""|$)|"(?:\\[\s\S]|[^"\\\r\n])*"?|'(?:\\[\s\S]|[^'\\\r\n])*'?|[\p{ID_Start}$_][\p{ID_Continue}$]*|\d[\w.]*|\s+|./gu
const pythonToken =
  /#[^\r\n]*|[rRbBuUfF]{0,2}(?:"""(?:\\[\s\S]|[^\\])*?(?:"""|$)|'''(?:\\[\s\S]|[^\\])*?(?:'''|$)|"(?:\\[\s\S]|[^"\\\r\n])*"?|'(?:\\[\s\S]|[^'\\\r\n])*'?)|[\p{ID_Start}_]\p{ID_Continue}*|\d[\w.]*|\\\r?\n|\s+|./gu

function classify(text: string): Token['type'] {
  if (/["']/u.test(text)) return 'string'
  if (/^\d/u.test(text)) return 'number'
  return /^[\p{ID_Start}$_]/u.test(text) ? 'name' : 'punct'
}

/** Split Java or Python source into tokens without comments, keeping physical positions. */
export function tokenize(content: string, language: 'java' | 'python') {
  const tokens: Token[] = []
  let line = 1
  let lineStart = 0
  for (const match of content.matchAll(language === 'java' ? javaToken : pythonToken)) {
    const text = match[0]
    // Python line continuations stay as tokens so that logical lines can be rebuilt.
    if (!/^(?:\s|\/[/*]|#)/u.test(text))
      tokens.push({ text, type: classify(text), line, column: match.index - lineStart })
    for (let offset = text.indexOf('\n'); offset >= 0; offset = text.indexOf('\n', offset + 1)) {
      line += 1
      lineStart = match.index + offset + 1
    }
  }
  return tokens
}

const openers = new Map([
  [')', '('],
  [']', '['],
  ['}', '{'],
])

/** Map each opening bracket position to its closing position. */
export function closings(tokens: readonly Token[]) {
  const stack: { text: string; index: number }[] = []
  const pairs = new Map<number, number>()
  tokens.forEach((token, index) => {
    if (token.type !== 'punct') return
    if (token.text === '(' || token.text === '[' || token.text === '{')
      stack.push({ text: token.text, index })
    const opener = openers.get(token.text)
    if (!opener || stack.at(-1)?.text !== opener) return
    const open = stack.pop()
    if (open) pairs.set(open.index, index)
  })
  return pairs
}

/** Split tokens at top-level separators. Angle brackets count only for type-bearing Java lists. */
export function splitTop(tokens: readonly Token[], separator: string, angles = false) {
  const parts: Token[][] = [[]]
  let depth = 0
  for (const token of tokens) {
    if (['(', '[', '{'].includes(token.text) || (angles && token.text === '<')) depth += 1
    if ([')', ']', '}'].includes(token.text) || (angles && token.text === '>')) depth -= 1
    if (depth === 0 && token.text === separator) parts.push([])
    else parts.at(-1)?.push(token)
  }
  return parts.filter((part) => part.length > 0)
}

/** Read one plain literal string. Interpolations, text blocks and concatenations are not literal. */
export function literalString(tokens: readonly Token[]) {
  const [token, ...rest] = tokens
  if (!token || rest.length || token.type !== 'string') return undefined
  const match = /^([rRbBuU]?)(["'])([\s\S]*)\2$/u.exec(token.text)
  if (!match || token.text.startsWith('"""') || token.text.startsWith("'''")) return undefined
  const [, prefix, , body = ''] = match
  return prefix?.toLowerCase() === 'r' ? body : body.replace(/\\(["'\\])/gu, '$1')
}

/** Read one literal decimal number, optionally negative. */
export function literalNumber(tokens: readonly Token[]) {
  const negative = tokens[0]?.text === '-'
  const rest = negative ? tokens.slice(1) : tokens
  const [token] = rest
  if (!token || rest.length !== 1 || token.type !== 'number') return undefined
  const digits = token.text.replaceAll('_', '').replace(/[lLfFdD]$/u, '')
  if (!/^\d+(?:\.\d+)?$/u.test(digits)) return undefined
  const value = Number(digits)
  return negative ? -value : value
}

/** Join token texts for diagnostics-free structural comparisons. */
export function joined(tokens: readonly Token[]) {
  return tokens.map((token) => token.text).join('')
}
