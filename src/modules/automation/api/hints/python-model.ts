import { closings, joined, splitTop, type Token, tokenize } from './lexer.js'

export interface LogicalLine {
  indent: number
  tokens: Token[]
}

export interface Call {
  callee: string
  positional: Token[][]
  keywords: Map<string, Token[]>
  spread: boolean
}

export interface PythonClass {
  name: string
  bases: string[]
  body: LogicalLine[]
}

export interface PythonFunction {
  name: string
  decorators: LogicalLine[]
  params: Token[][]
}

export interface PythonSource {
  lines: LogicalLine[]
  classes: PythonClass[]
  functions: PythonFunction[]
}

function depthChange(text: string) {
  if (text === '(' || text === '[' || text === '{') return 1
  return text === ')' || text === ']' || text === '}' ? -1 : 0
}

/** Rebuild logical lines: brackets and backslashes continue the current statement. */
export function logicalLines(content: string) {
  const lines: LogicalLine[] = []
  let depth = 0
  let lastLine = 0
  let continued = false
  for (const token of tokenize(content, 'python')) {
    const starts = token.line > lastLine && depth <= 0 && !continued
    lastLine = token.line + token.text.split('\n').length - 1
    continued = token.text.startsWith('\\')
    if (continued) continue
    if (starts) lines.push({ indent: token.column, tokens: [] })
    lines.at(-1)?.tokens.push(token)
    depth += depthChange(token.text)
  }
  return lines
}

/** Read a call that starts at the first token, such as `name(...)` or `module.name(...)`. */
export function parseCall(tokens: readonly Token[]): Call | undefined {
  const open = tokens.findIndex((token) => token.text === '(')
  if (open < 1) return undefined
  const callee = tokens.slice(0, open)
  const dotted = callee.every((token, index) =>
    index % 2 ? token.text === '.' : token.type === 'name',
  )
  const close = closings(tokens).get(open)
  if (!dotted || close === undefined) return undefined
  const call: Call = { callee: joined(callee), positional: [], keywords: new Map(), spread: false }
  splitTop(tokens.slice(open + 1, close), ',').forEach((part) => addArgument(call, part))
  return call
}

function addArgument(call: Call, part: Token[]) {
  const [first, second] = part
  if (first?.text === '*') call.spread = true
  else if (second?.text === '=' && first?.type === 'name')
    call.keywords.set(first.text, part.slice(2))
  else call.positional.push(part)
}

/** Keep only the direct statements of the block that follows a header. */
function blockBody(lines: LogicalLine[], index: number, indent: number) {
  const inner: LogicalLine[] = []
  for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
    const line = lines[cursor]
    if (!line || line.indent <= indent) break
    inner.push(line)
  }
  const bodyIndent = inner[0]?.indent
  return inner.filter((line) => line.indent === bodyIndent)
}

function classAt(lines: LogicalLine[], index: number): PythonClass | undefined {
  const header = lines[index]
  const [keyword, name] = header?.tokens ?? []
  if (!header || keyword?.text !== 'class' || name?.type !== 'name') return undefined
  const call = parseCall(header.tokens.slice(1))
  const bases = (call?.positional ?? []).map((part) => joined(part).split('.').at(-1) ?? '')
  return { name: name.text, bases, body: blockBody(lines, index, header.indent) }
}

function functionAt(line: LogicalLine, decorators: LogicalLine[]): PythonFunction | undefined {
  const start = line.tokens[0]?.text === 'async' ? 1 : 0
  if (line.tokens[start]?.text !== 'def') return undefined
  const name = line.tokens[start + 1]?.text ?? ''
  const open = start + 2
  const close = closings(line.tokens).get(open) ?? open
  return { name, decorators, params: splitTop(line.tokens.slice(open + 1, close), ',') }
}

/** Index the classes and decorated functions of a Python source without importing it. */
export function parsePython(content: string): PythonSource {
  const lines = logicalLines(content)
  const source: PythonSource = { lines, classes: [], functions: [] }
  let decorators: LogicalLine[] = []
  lines.forEach((line, index) => {
    if (line.tokens[0]?.text === '@') {
      decorators.push(line)
      return
    }
    const declared = classAt(lines, index)
    if (declared) source.classes.push(declared)
    const found = functionAt(line, decorators)
    if (found) source.functions.push(found)
    decorators = []
  })
  return source
}
