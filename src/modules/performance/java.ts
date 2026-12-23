/** Light Java reading: enough to locate methods, annotations and line numbers. Not a parser. */
export interface JavaMethod {
  name: string
  /** 1-based line of the signature. */
  line: number
  end: number
  annotations: string
}

export interface JavaFile {
  path: string
  lines: string[]
  /** Same lines with comments and string contents blanked, so braces can be matched. */
  code: string[]
  methods: JavaMethod[]
  /** Field name to declared type. */
  fields: Map<string, string>
  className: string
}

const BLANKABLE = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"/g
const HEADER =
  /^[ \t]*(?:(?:public|protected|private|static|final|synchronized|default|abstract)\s+)*(?:<[^>]*>\s+)?[\w.]+(?:<[^()]*>)?(?:\[\])*\s+(\w+)\s*\(/
const NOT_METHOD = /^\s*(?:return|new|else|throw|case)\b/
const FIELD = /^\s*(?:private|protected|public)?\s*(?:final\s+)?([A-Z]\w*)(?:<.*>)?\s+(\w+)\s*[;=]/

function blank(source: string): string {
  return source.replace(BLANKABLE, (match) =>
    match.startsWith('"') ? '""'.padEnd(match.length, ' ') : match.replace(/[^\n]/g, ' '),
  )
}

interface Block {
  depth: number
  opened: boolean
}

/** Follow the braces of one line: true when the block ends in it, false when there is no body. */
function scan(text: string, block: Block): boolean | undefined {
  for (const char of text) {
    if (char === '{') {
      block.depth++
      block.opened = true
    } else if (char === '}') block.depth--
    else if (char === ';' && !block.opened) return false
    if (block.opened && block.depth === 0) return true
  }
  return undefined
}

/** Last line of the block that opens at or after `start`; -1 when the header has no body. */
function blockEnd(code: readonly string[], start: number): number {
  const block: Block = { depth: 0, opened: false }
  for (let index = start; index < code.length; index++) {
    const ended = scan(code[index] ?? '', block)
    if (ended !== undefined) return ended ? index : -1
  }
  return -1
}

/** Annotation lines just above a declaration. */
function annotationsAbove(lines: readonly string[], index: number): string {
  let from = index
  while (from > 0 && /^\s*(@|\)|"|[\w.]+\s*=)/.test(lines[from - 1] ?? '')) from--
  return lines.slice(from, index + 1).join('\n')
}

function findMethods(lines: string[], code: string[]): JavaMethod[] {
  const methods: JavaMethod[] = []
  for (const [index, text] of code.entries()) {
    const name = HEADER.exec(text)?.[1]
    if (!name || NOT_METHOD.test(text)) continue
    const end = blockEnd(code, index)
    if (end >= 0)
      methods.push({
        name,
        line: index + 1,
        end: end + 1,
        annotations: annotationsAbove(lines, index),
      })
  }
  return methods
}

/** Read one Java file into lines, methods and typed fields. */
export function readJava(path: string, source: string): JavaFile {
  const lines = source.split(/\r?\n/)
  const code = blank(lines.join('\n')).split('\n')
  const fields = new Map<string, string>()
  for (const text of code) {
    const match = FIELD.exec(text)
    if (match?.[1] && match[2]) fields.set(match[2], match[1])
  }
  const className = /\b(?:class|interface|record)\s+(\w+)/.exec(code.join('\n'))?.[1] ?? ''
  return { path, lines, code, fields, className, methods: findMethods(lines, code) }
}

/** Method that contains the 1-based line. */
export function methodAt(file: JavaFile, line: number): JavaMethod | undefined {
  return file.methods.findLast((method) => method.line <= line && method.end >= line)
}
