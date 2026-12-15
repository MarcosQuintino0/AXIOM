/**
 * A deliberately small shell grammar. A command is accepted only if it parses into this model, and
 * what the report and provas.sh contain is the re-serialization of the parse, never the author's
 * text. So bash runs exactly what the validator understood.
 */

type Part =
  { t: 'lit'; v: string; bare: boolean } | { t: 'var'; name: string } | { t: 'sub'; line: Line }
export type Word = Part[]

interface Assign {
  name: string
  value?: Word | undefined
  exported: boolean
}

export interface Simple {
  assigns: Assign[]
  argv: Word[]
  redirs: string[]
}

export interface Line {
  items: Simple[]
  /** Operator before each item after the first: `|`, `&&`, `||`, `;` or a newline. */
  ops: string[]
}

class GrammarError extends Error {}

interface Cursor {
  text: string
  i: number
}

const FORBIDDEN_CHAR = new RegExp(
  String.raw`[\u0000-\u0008\u000b-\u001f\u007f\u0085\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]`,
)
const KEYWORDS = new Set(
  'if then else elif fi for while until do done case esac in function select time coproc { } ! [[ ]]'.split(
    ' ',
  ),
)
const SAFE_BARE = /^[A-Za-z0-9_@%+=:,./-]+$/
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const REDIRECT_TARGET = /^(?:\/dev\/null|[A-Za-z0-9_][A-Za-z0-9_.-]{0,59})$/
const STOP = new Set([' ', '\t', '\n', ';', '|', '&', '<', '>', '(', ')'])

function fail(message: string): never {
  throw new GrammarError(message)
}

function peek(cursor: Cursor, offset = 0): string {
  return cursor.text[cursor.i + offset] ?? ''
}

function skipBlanks(cursor: Cursor, newlines = false): void {
  while (peek(cursor) === ' ' || peek(cursor) === '\t' || (newlines && peek(cursor) === '\n'))
    cursor.i++
}

function readName(cursor: Cursor): string {
  const start = cursor.i
  while (/[A-Za-z0-9_]/.test(peek(cursor))) cursor.i++
  const name = cursor.text.slice(start, cursor.i)
  return NAME.test(name) ? name : fail('use $NOME ou ${NOME} com um nome válido')
}

function parseDollar(cursor: Cursor): Part {
  cursor.i++
  const next = peek(cursor)
  if (next === '(') {
    if (peek(cursor, 1) === '(') fail('aritmética $(( )) não é aceita')
    cursor.i++
    const line = parseLine(cursor, true)
    if (peek(cursor) !== ')') fail('$( sem fechar')
    cursor.i++
    return { t: 'sub', line }
  }
  if (next === '{') {
    cursor.i++
    const name = readName(cursor)
    if (peek(cursor) !== '}') fail('só ${NOME} é aceito, sem :- nem outras formas')
    cursor.i++
    return { t: 'var', name }
  }
  if (!/[A-Za-z_]/.test(next)) return { t: 'lit', v: '$', bare: false }
  return { t: 'var', name: readName(cursor) }
}

function parseDouble(cursor: Cursor): Part[] {
  cursor.i++
  const parts: Part[] = []
  let text = ''
  const flush = () => {
    if (text) parts.push({ t: 'lit', v: text, bare: false })
    text = ''
  }
  while (peek(cursor) !== '"') {
    const ch = peek(cursor)
    if (!ch) fail('aspa dupla sem fechar')
    if (ch === '`') fail('crase não é aceita; use $( )')
    if (ch === '$') {
      flush()
      parts.push(parseDollar(cursor))
    } else if (ch === '\\' && '"\\$`'.includes(peek(cursor, 1))) {
      text += peek(cursor, 1)
      cursor.i += 2
    } else {
      text += ch
      cursor.i++
    }
  }
  flush()
  cursor.i++
  return parts
}

function parseSingle(cursor: Cursor): Part {
  const end = cursor.text.indexOf("'", cursor.i + 1)
  if (end < 0) fail('aspa simples sem fechar')
  const value = cursor.text.slice(cursor.i + 1, end)
  cursor.i = end + 1
  return { t: 'lit', v: value, bare: false }
}

function parseBare(cursor: Cursor): Part {
  const start = cursor.i
  while (
    cursor.i < cursor.text.length &&
    !STOP.has(peek(cursor)) &&
    !'\'"$\\`#'.includes(peek(cursor))
  )
    cursor.i++
  return { t: 'lit', v: cursor.text.slice(start, cursor.i), bare: true }
}

function parseWord(cursor: Cursor): Word {
  const parts: Word = []
  while (cursor.i < cursor.text.length && !STOP.has(peek(cursor))) {
    const ch = peek(cursor)
    if (ch === "'") parts.push(parseSingle(cursor))
    else if (ch === '"') parts.push(...parseDouble(cursor))
    else if (ch === '$') parts.push(parseDollar(cursor))
    else if (ch === '\\') fail('\\ fora de aspas não é aceito; use aspas')
    else if (ch === '`') fail('crase não é aceita; use $( )')
    else if (ch === '#') fail('# (comentário) não é aceito')
    else parts.push(parseBare(cursor))
  }
  return parts
}

function redirectTarget(cursor: Cursor): string {
  skipBlanks(cursor)
  const target = parseWord(cursor)
  const name = target.length === 1 && target[0]?.t === 'lit' ? target[0].v : ''
  if (!REDIRECT_TARGET.test(name))
    fail('redirecionamento só para /dev/null ou um nome simples (out.json)')
  return name
}

function parseRedirect(cursor: Cursor): string {
  if (cursor.text.startsWith('2>&1', cursor.i)) {
    cursor.i += 4
    return '2>&1'
  }
  const fd = peek(cursor) === '2'
  if (fd) cursor.i++
  const op = cursor.text.startsWith('>>', cursor.i) ? '>>' : peek(cursor)
  cursor.i += op.length
  if (fd && op !== '>') fail('só 2>/dev/null e 2>&1 são aceitos com descritor')
  const name = redirectTarget(cursor)
  if (fd && name !== '/dev/null') fail('2> só para /dev/null')
  return (fd ? '2' : '') + op + ' ' + name
}

function atWordBoundary(cursor: Cursor): boolean {
  return (
    cursor.i === 0 || [' ', '\t', '\n', ';', '|', '&'].includes(cursor.text[cursor.i - 1] ?? '')
  )
}

function isNumber(word: Word): boolean {
  return word.length === 1 && word[0]?.t === 'lit' && /^\d+$/.test(word[0].v)
}

function startsRedirect(cursor: Cursor): boolean {
  const ch = peek(cursor)
  const fd = ch === '2' && ['>', '&'].includes(peek(cursor, 1)) && atWordBoundary(cursor)
  return ch === '<' || ch === '>' || fd
}

function readWords(cursor: Cursor): { words: Word[]; redirs: string[] } {
  const words: Word[] = []
  const redirs: string[] = []
  for (;;) {
    skipBlanks(cursor)
    const ch = peek(cursor)
    if (!ch || ';|&\n)'.includes(ch)) break
    if (ch === '(') fail('subshell ( ) não é aceito')
    if (startsRedirect(cursor)) {
      redirs.push(parseRedirect(cursor))
      continue
    }
    const word = parseWord(cursor)
    if (isNumber(word) && (peek(cursor) === '<' || peek(cursor) === '>'))
      fail('descritor de arquivo não aceito')
    words.push(word)
  }
  return { words, redirs }
}

function assignment(word: Word): Assign | undefined {
  const head = word[0]
  if (head?.t !== 'lit' || !head.bare) return undefined
  const found = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/.exec(head.v)
  if (!found) return undefined
  const rest: Word = [
    ...(found[2] ? [{ t: 'lit' as const, v: found[2], bare: true }] : []),
    ...word.slice(1),
  ]
  return { name: found[1] ?? '', value: rest, exported: false }
}

function exportWords(words: Word[]): Assign[] {
  return words.map((word) => {
    const named = assignment(word)
    const bare = word.length === 1 && word[0]?.t === 'lit' && NAME.test(word[0].v) ? word[0].v : ''
    if (named) return { ...named, exported: true }
    return bare ? { name: bare, exported: true } : fail('export só aceita NOME ou NOME=valor')
  })
}

function leadingAssigns(words: Word[]): { assigns: Assign[]; rest: Word[] } {
  const assigns: Assign[] = []
  for (const word of words) {
    const found = assignment(word)
    if (!found) break
    assigns.push(found)
  }
  return { assigns, rest: words.slice(assigns.length) }
}

/** The program name when the word is plain literal text, quoted or not; refused otherwise. */
function headOf(word: Word | undefined): string {
  if (!word) return ''
  if (word.some((part) => part.t !== 'lit'))
    fail('o programa deve ser um nome literal, sem $variável nem $( )')
  return word.map((part) => (part.t === 'lit' ? part.v : '')).join('')
}

function parseSimple(cursor: Cursor): Simple {
  const { words, redirs } = readWords(cursor)
  if (!words.length && !redirs.length) fail('comando vazio')
  const { assigns, rest: argv } = leadingAssigns(words)
  const head = headOf(argv[0])
  if (KEYWORDS.has(head))
    fail(`${head} (estrutura de controle) não é aceito; escreva comandos simples`)
  if (head === 'export' && !assigns.length)
    return { assigns: exportWords(argv.slice(1)), argv: [], redirs }
  return { assigns, argv, redirs }
}

function readOperator(cursor: Cursor): string {
  const ch = peek(cursor)
  if (ch === ';') {
    if (peek(cursor, 1) === ';') fail(';; não é aceito')
    cursor.i++
    return ';'
  }
  if (ch === '\n') {
    cursor.i++
    return '\n'
  }
  return ch === '|' || ch === '&' ? joinOperator(cursor) : ''
}

function joinOperator(cursor: Cursor): string {
  const ch = peek(cursor)
  if (ch === '|') {
    const both = peek(cursor, 1) === '|'
    if (peek(cursor, 1) === '&') fail('|& não é aceito')
    cursor.i += both ? 2 : 1
    return both ? '||' : '|'
  }
  if (peek(cursor, 1) !== '&')
    fail('& (segundo plano ou redirecionamento) não é aceito; coloque a URL entre aspas')
  cursor.i += 2
  return '&&'
}

function hasMore(cursor: Cursor): boolean {
  return peek(cursor) !== '' && peek(cursor) !== ')'
}

function pushOperator(line: Line, operator: string, next: boolean): void {
  if (next) line.ops.push(operator)
  else if (operator !== ';' && operator !== '\n') fail(`falta um comando depois de ${operator}`)
}

function parseLine(cursor: Cursor, nested: boolean): Line {
  const line: Line = { items: [], ops: [] }
  skipBlanks(cursor, true)
  while (hasMore(cursor)) {
    line.items.push(parseSimple(cursor))
    skipBlanks(cursor)
    const operator = readOperator(cursor)
    if (!operator) break
    skipBlanks(cursor, true)
    pushOperator(line, operator, hasMore(cursor))
  }
  if (!nested && peek(cursor) === ')') fail(') solto')
  if (!line.items.length) fail('comando vazio')
  return line
}

function escapeDouble(text: string): string {
  return text.replace(/[\\"$`]/g, (found) => '\\' + found)
}

/** Single-quote text; an apostrophe becomes "'" so the output parses back to the same word. */
function single(text: string): string {
  if (text === '') return "''"
  return text
    .split("'")
    .map((piece) => (piece === '' ? '' : "'" + piece + "'"))
    .join('"\'"')
}

function mergeLiterals(word: Word): Word {
  const merged: Word = []
  for (const part of word) {
    const last = merged.at(-1)
    if (part.t === 'lit' && last?.t === 'lit')
      merged[merged.length - 1] = { ...last, v: last.v + part.v }
    else merged.push(part)
  }
  return merged
}

function emitMixed(parts: Word): string {
  const concat = parts.some((part) => part.t === 'lit' && part.v.includes('!'))
  return parts
    .map((part) => {
      if (part.t === 'lit') return concat ? single(part.v) : escapeDouble(part.v)
      const inner = part.t === 'var' ? '${' + part.name + '}' : '$(' + emitLine(part.line) + ')'
      return concat ? '"' + inner + '"' : inner
    })
    .join('')
}

function emitWord(word: Word): string {
  const parts = mergeLiterals(word)
  if (parts.every((part) => part.t === 'lit')) {
    const text = parts.map((part) => (part.t === 'lit' ? part.v : '')).join('')
    return SAFE_BARE.test(text) ? text : single(text)
  }
  const mixed = emitMixed(parts)
  return parts.some((part) => part.t === 'lit' && part.v.includes('!')) ? mixed : '"' + mixed + '"'
}

function emitAssign(item: Assign): string {
  const body = item.value ? item.name + '=' + emitWord(item.value) : item.name
  return item.exported ? 'export ' + body : body
}

const PROGRAM = /^[a-z][a-z0-9_-]*$/

/** Command names are bare only when plain and not a reserved word; everything else is quoted. */
function emitProgram(word: Word): string {
  const name = word.map((part) => (part.t === 'lit' ? part.v : '')).join('')
  return PROGRAM.test(name) && !KEYWORDS.has(name) ? name : single(name)
}

function emitSimple(item: Simple): string {
  const exported =
    item.assigns.length > 0 && item.argv.length === 0 && item.assigns.every((a) => a.exported)
  if (exported && item.assigns.length > 0)
    return 'export ' + item.assigns.map((a) => emitAssign({ ...a, exported: false })).join(' ')
  const [program, ...rest] = item.argv
  const words = program ? [emitProgram(program), ...rest.map(emitWord)] : []
  return [...item.assigns.map(emitAssign), ...words, ...item.redirs].join(' ')
}

function emitLine(line: Line): string {
  let text = ''
  line.items.forEach((item, index) => {
    const op = line.ops[index - 1]
    text +=
      (index === 0 ? '' : op === '\n' ? '\n' : op === ';' ? '; ' : ` ${op} `) + emitSimple(item)
  })
  return text
}

function wordsOf(item: Simple): Word[] {
  return [...item.argv, ...item.assigns.flatMap((a) => (a.value ? [a.value] : []))]
}

/** Every variable name a command assigns or exports, including inside $( ) substitutions. */
function assignedNames(line: Line): string[] {
  return line.items.flatMap((item) => [
    ...item.assigns.map((a) => a.name),
    ...wordsOf(item)
      .flat()
      .flatMap((part) => (part.t === 'sub' ? assignedNames(part.line) : [])),
  ])
}

export interface Canonical {
  /** The re-serialization of the parse; empty when there are problems. */
  text: string
  problems: string[]
  /** Variable names the command assigns or exports. */
  assigned: string[]
  /** The parsed command; every check runs on this tree, never on text. */
  line?: Line
}

/** Name the exact spot of a grammar error: position and the characters around it. */
function located(message: string, cursor: Cursor): string {
  const at = Math.min(cursor.i, cursor.text.length)
  const near = cursor.text.slice(Math.max(0, at - 12), at + 12).replaceAll('\n', '⏎')
  return `${message} (posição ${at}, perto de «${near}»)`
}

/** Parse a command; return its canonical text, or the reasons it is outside the grammar. */
export function canonicalCommand(command: string, allowAssign: boolean): Canonical {
  const clean = command.replace(/\\\r?\n/g, '')
  const bad = FORBIDDEN_CHAR.exec(clean)
  if (bad || clean.includes('\r'))
    return {
      text: '',
      problems: ['o comando tem caractere de controle ou separador invisível'],
      assigned: [],
    }
  const cursor: Cursor = { text: clean, i: 0 }
  try {
    const line = parseLine(cursor, false)
    const assigned = assignedNames(line)
    if (assigned.length && !allowAssign)
      return {
        text: '',
        problems: [`atribuição de ${assigned[0]} só é permitida em preparacao.variaveis`],
        assigned,
      }
    return { text: emitLine(line), problems: [], assigned, line }
  } catch (error) {
    if (!(error instanceof GrammarError)) throw error
    return { text: '', problems: [located(error.message, cursor)], assigned: [] }
  }
}
