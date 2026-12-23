import { closings, splitTop, type Token, tokenize } from './lexer.js'

export interface Annotation {
  name: string
  line: number
  args: Map<string, Token[]>
}

export interface JavaMember {
  name: string
  line: number
  type: Token[]
  annotations: Annotation[]
  elementAnnotations: Annotation[]
}

export interface JavaClass {
  name: string
  annotations: Annotation[]
  inherits: boolean
  isInterface: boolean
  fields: JavaMember[]
  methods: JavaMethod[]
}

export interface JavaMethod {
  name: string
  annotations: Annotation[]
  params: JavaMember[]
}

export interface JavaSource {
  classes: JavaClass[]
  imports: string[]
}

interface Scan {
  tokens: Token[]
  pairs: Map<number, number>
  classes: JavaClass[]
}

const classWords = new Set(['class', 'interface', 'record', 'enum'])
const modifiers = new Set(['public', 'private', 'protected', 'final', 'static', 'transient'])
const maxNesting = 20

function annotationArguments(tokens: Token[]) {
  const args = new Map<string, Token[]>()
  for (const part of splitTop(tokens, ',')) {
    if (part[1]?.text === '=') args.set(part[0]?.text ?? '', part.slice(2))
    else args.set('value', part)
  }
  return args
}

/** Read the annotation that starts at an "@" token and report where it ends. */
function annotationAt(scan: Pick<Scan, 'tokens' | 'pairs'>, start: number) {
  const { tokens, pairs } = scan
  let index = start + 1
  while (tokens[index + 1]?.text === '.') index += 2
  const name = tokens[index]?.text ?? ''
  const close = tokens[index + 1]?.text === '(' ? pairs.get(index + 1) : undefined
  const args = close === undefined ? [] : tokens.slice(index + 2, close)
  const annotation = { name, line: tokens[start]?.line ?? 1, args: annotationArguments(args) }
  return { annotation, next: (close ?? index) + 1 }
}

/** Separate the annotations of a declaration from the tokens that spell its type and name. */
function separate(part: Token[]) {
  const scan = { tokens: part, pairs: closings(part) }
  const annotations: Annotation[] = []
  const elementAnnotations: Annotation[] = []
  const rest: Token[] = []
  let angle = 0
  let next = 0
  part.forEach((token, index) => {
    if (index < next) return
    if (token.text === '@') {
      const read = annotationAt(scan, index)
      const target = angle > 0 ? elementAnnotations : annotations
      target.push(read.annotation)
      next = read.next
      return
    }
    if (token.text === '<') angle += 1
    if (token.text === '>') angle -= 1
    if (!modifiers.has(token.text)) rest.push(token)
  })
  return { annotations, elementAnnotations, rest }
}

function member(part: Token[]): JavaMember {
  const { annotations, elementAnnotations, rest } = separate(part)
  const name = rest.at(-1)
  return {
    name: name?.text ?? '',
    line: (annotations[0] ?? name)?.line ?? 1,
    type: rest.slice(0, -1),
    annotations,
    elementAnnotations,
  }
}

/** Find the token that ends the head of a declaration, skipping annotations. */
function headEnd(scan: Scan, start: number, end: number) {
  let index = start
  while (index < end) {
    const text = scan.tokens[index]?.text ?? ''
    if (text === '@' && scan.tokens[index + 1]?.text !== 'interface')
      index = annotationAt(scan, index).next
    else if ([';', '=', '{', '('].includes(text)) return index
    else index += 1
  }
  return end
}

function classKeyword(head: Token[]) {
  return head.findIndex(
    (token, index) =>
      classWords.has(token.text) &&
      head[index - 1]?.text !== '.' &&
      head[index + 1]?.type === 'name',
  )
}

function skipTo(scan: Scan, start: number, end: number, stops: string[]) {
  let index = start
  while (index < end) {
    const text = scan.tokens[index]?.text ?? ''
    if (stops.includes(text)) return index
    index = (text === '(' || text === '{' ? (scan.pairs.get(index) ?? end) : index) + 1
  }
  return end
}

function readClass(
  scan: Scan,
  head: Token[],
  keyword: number,
  { from, end }: { from: number; end: number },
) {
  const open = skipTo(scan, from, end, ['{'])
  const close = scan.pairs.get(open) ?? end
  const signature = head.concat(scan.tokens.slice(from, open))
  const { annotations } = member(head.slice(0, keyword))
  const isRecordType = head[keyword]?.text === 'record'
  const components = isRecordType ? scan.tokens.slice(from + 1, scan.pairs.get(from) ?? from) : []
  const declared: JavaClass = {
    name: head[keyword + 1]?.text ?? '',
    annotations,
    inherits: signature.some((token) => ['extends', 'implements', 'abstract'].includes(token.text)),
    isInterface: head[keyword]?.text === 'interface',
    fields: splitTop(components, ',', true).map(member),
    methods: [],
  }
  return { declared, open, close }
}

function readMethod(scan: Scan, head: Token[], open: number, end: number) {
  const close = scan.pairs.get(open) ?? end
  const declared = member(head)
  const method: JavaMethod = {
    name: declared.name,
    annotations: declared.annotations,
    params: splitTop(scan.tokens.slice(open + 1, close), ',', true).map(member),
  }
  const body = skipTo(scan, close + 1, end, ['{', ';'])
  const last = scan.tokens[body]?.text === '{' ? (scan.pairs.get(body) ?? end) : body
  return { method, next: last + 1 }
}

interface Frame {
  end: number
  owner: JavaClass | null
  depth: number
}

function readDeclaration(scan: Scan, start: number, frame: Frame): number {
  const stop = headEnd(scan, start, frame.end)
  const head = scan.tokens.slice(start, stop)
  const terminator = scan.tokens[stop]?.text
  const keyword = classKeyword(head)
  if (keyword >= 0) {
    const read = readClass(scan, head, keyword, { from: stop, end: frame.end })
    scan.classes.push(read.declared)
    if (frame.depth < maxNesting)
      scanBody(scan, read.open + 1, {
        end: read.close,
        owner: read.declared,
        depth: frame.depth + 1,
      })
    return read.close + 1
  }
  if (terminator === '(') {
    const read = readMethod(scan, head, stop, frame.end)
    frame.owner?.methods.push(read.method)
    return read.next
  }
  if (terminator === '{') return (scan.pairs.get(stop) ?? frame.end) + 1
  if (head.length > 1) frame.owner?.fields.push(member(head))
  return (terminator === '=' ? skipTo(scan, stop + 1, frame.end, [';']) : stop) + 1
}

function scanBody(scan: Scan, start: number, frame: Frame) {
  let index = start
  while (index < frame.end) index = readDeclaration(scan, index, frame)
}

function importNames(tokens: Token[]) {
  return tokens.flatMap((token, index) => {
    if (token.text !== 'import') return []
    let end = index + 1
    // Stopping at the next "import" keeps malformed sources linear.
    while (end < tokens.length && !['import', ';'].includes(tokens[end]?.text ?? '')) end += 1
    const words = tokens.slice(index + 1, end).filter((part) => part.text !== 'static')
    return [words.map((part) => part.text).join('')]
  })
}

/** Read the declarations of a Java source without compiling or running it. */
export function parseJava(content: string): JavaSource {
  const tokens = tokenize(content, 'java')
  const scan: Scan = { tokens, pairs: closings(tokens), classes: [] }
  scanBody(scan, 0, { end: tokens.length, owner: null, depth: 0 })
  return { classes: scan.classes, imports: importNames(tokens) }
}
