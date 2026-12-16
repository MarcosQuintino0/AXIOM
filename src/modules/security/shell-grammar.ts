/**
 * A deliberately small shell grammar. A command is accepted only if it parses into this model, and
 * what the report and provas.sh contain is the re-serialization of the parse, never the author's
 * text. So bash runs exactly what the validator understood.
 */

import {
  type Cursor,
  fail,
  FORBIDDEN_CHAR,
  GrammarError,
  NAME,
  peek,
  peekWord,
  readName,
  skipBlanks,
  skipComment,
  skipTrivia,
  startsRedirect,
  STOP,
} from './shell-cursor.js'
import {
  type Assign,
  assignedNames,
  capRedirects,
  type Compound,
  emitLine,
  exportAssigns,
  KEYWORDS,
  type Line,
  type Part,
  type Simple,
  type Word,
} from './shell-model.js'

const REDIRECT_TARGET = /^(?:\/dev\/null|[A-Za-z0-9_][A-Za-z0-9_.-]{0,59})$/
const ARITH_CHARS = /^[A-Za-z0-9_ +\-*/%()<>=!&|^~?:,$]*$/

/** $(( expr )): only names, numbers and operators; no assignment, no substitutions. */
/** Reject anything in an arithmetic expression but names, numbers, operators and comparisons. */
function checkArith(expr: string): void {
  const plain = expr.replace(/@\d+@/g, '0')
  const bad =
    !ARITH_CHARS.test(plain) || /\$[^A-Za-z_{]/.test(plain) || /(?<![=!<>])=(?!=)/.test(plain)
  if (bad || /\+\+|--/.test(plain))
    fail('aritmética aceita só números, $NOME, $(...), operadores e comparações, sem atribuição')
}

/** One step of the arithmetic body: a $( ) substitution becomes a numbered placeholder. */
function arithPiece(cursor: Cursor, subs: Line[]): string {
  if (peek(cursor) === '$' && peek(cursor, 1) === '(' && peek(cursor, 2) !== '(') {
    const sub = parseDollar(cursor)
    if (sub.t !== 'sub') return ''
    subs.push(sub.line)
    return '@' + (subs.length - 1) + '@'
  }
  const ch = peek(cursor)
  cursor.i++
  return ch
}

function parseArith(cursor: Cursor): Part {
  cursor.i += 2
  let expr = ''
  const subs: Line[] = []
  let depth = 0
  while (peek(cursor) && !(depth === 0 && peek(cursor) === ')' && peek(cursor, 1) === ')')) {
    if (peek(cursor) === '(') depth++
    if (peek(cursor) === ')') depth--
    if (depth < 0) fail('$(( sem fechar')
    expr += arithPiece(cursor, subs)
  }
  if (!peek(cursor)) fail('$(( sem fechar')
  cursor.i += 2
  checkArith(expr.trim())
  return { t: 'arith', expr: expr.trim().replace(/\$\{(\w+)\}/g, '$$$1'), subs }
}

const EXPANSION_MOD = /^:(?:-[A-Za-z0-9_./-]*|\d+(?::\d+)?)/

/** ${NAME}, ${#NAME}, ${NAME:N[:M]} and ${NAME:-word}: read-only expansions only. */
function braced(cursor: Cursor): Part {
  const length = peek(cursor) === '#'
  if (length) cursor.i++
  const name = readName(cursor)
  const found = length ? null : EXPANSION_MOD.exec(cursor.text.slice(cursor.i))
  if (found) cursor.i += found[0].length
  if (peek(cursor) !== '}') fail('em ${NOME} só valem ${#NOME}, ${NOME:N:M} e ${NOME:-texto}')
  cursor.i++
  return { t: 'var', name, mod: length ? '#' : found?.[0] }
}

function parseDollar(cursor: Cursor): Part {
  cursor.i++
  const next = peek(cursor)
  if (next === '(') {
    if (peek(cursor, 1) === '(') return parseArith(cursor)
    cursor.i++
    const line = parseLine(cursor, true)
    if (peek(cursor) !== ')') fail('$( sem fechar')
    cursor.i++
    return { t: 'sub', line }
  }
  if (next === '{') {
    cursor.i++
    return braced(cursor)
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
    !'\'"$\\`'.includes(peek(cursor))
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

function isNumber(word: Word): boolean {
  return word.length === 1 && word[0]?.t === 'lit' && /^\d+$/.test(word[0].v)
}

/** Heredoc body text as a double-quoted word: only \\ and \$ escape, a quote is literal. */
function heredocWord(body: string): Word {
  let text = ''
  for (let at = 0; at < body.length; at++) {
    const ch = body[at] ?? ''
    const next = body[at + 1] ?? ''
    if (ch === '\\' && (next === '\\' || next === '$')) {
      text += ch + next
      at++
    } else if (ch === '\\') text += '\\\\'
    else if (ch === '"') text += '\\"'
    else text += ch
  }
  return parseDouble({ text: '"' + text + '"', i: 0 })
}

/** <<< word, or a heredoc whose body is moved out of the text and kept as a quoted string. */
function readHere(cursor: Cursor): Word {
  if (cursor.text.startsWith('<<<', cursor.i)) {
    cursor.i += 3
    skipBlanks(cursor)
    const word = parseWord(cursor)
    return word.length ? word : fail('<<< precisa de um texto')
  }
  cursor.i += 2
  if (peek(cursor) === '-') fail('<<- não é aceito; use <<')
  skipBlanks(cursor)
  const delimiter = parseWord(cursor)
  const name = delimiter.map((part) => (part.t === 'lit' ? part.v : '')).join('')
  if (!name || delimiter.some((part) => part.t !== 'lit')) fail('delimitador de heredoc inválido')
  const quoted = delimiter.some((part) => !(part.t === 'lit' && part.bare))
  const newline = cursor.text.indexOf('\n', cursor.i)
  if (newline < 0) fail('heredoc sem corpo')
  const lines = cursor.text.slice(newline + 1).split('\n')
  const end = lines.indexOf(name)
  if (end < 0) fail('heredoc sem a linha final ' + name)
  const body = lines.slice(0, end).join('\n')
  const used = lines.slice(0, end + 1).join('\n').length + (end + 1 < lines.length ? 1 : 0)
  cursor.text = cursor.text.slice(0, newline + 1) + cursor.text.slice(newline + 1 + used)
  return quoted ? [{ t: 'lit', v: body, bare: false }] : heredocWord(body)
}

interface Words {
  words: Word[]
  redirs: string[]
  here?: Word
}

/** One word, redirect, comment or here-document into `result`; false at the end of the command. */
function readOne(cursor: Cursor, result: Words): boolean {
  const ch = peek(cursor)
  if (!ch || ';|&\n)'.includes(ch)) return false
  if (ch === '#') skipComment(cursor)
  else if (ch === '(') fail('subshell ( ) não é aceito')
  else if (cursor.text.startsWith('<<', cursor.i)) {
    if (result.here) fail('só um heredoc ou <<< por comando')
    result.here = readHere(cursor)
  } else if (startsRedirect(cursor)) result.redirs.push(parseRedirect(cursor))
  else {
    const word = parseWord(cursor)
    if (isNumber(word) && (peek(cursor) === '<' || peek(cursor) === '>'))
      fail('descritor de arquivo não aceito')
    result.words.push(word)
  }
  return true
}

function readWords(cursor: Cursor): Words {
  const result: Words = { words: [], redirs: [] }
  do skipBlanks(cursor)
  while (readOne(cursor, result))
  return result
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

const DONE = new Set(['done'])
const THEN = new Set(['then'])
const ELSE_FI = new Set(['elif', 'else', 'fi'])
const FI = new Set(['fi'])

function takeKeyword(cursor: Cursor, word: string): void {
  skipTrivia(cursor)
  if (peekWord(cursor) !== word) fail('esperava ' + word)
  cursor.i += word.length
}

function parseFor(cursor: Cursor): Compound {
  takeKeyword(cursor, 'for')
  skipBlanks(cursor)
  const name = readName(cursor)
  takeKeyword(cursor, 'in')
  const { words, redirs, here } = readWords(cursor)
  if (redirs.length || here) fail('redirecionamento na lista do for não é aceito')
  if (peek(cursor) === ';' || peek(cursor) === '\n') cursor.i++
  takeKeyword(cursor, 'do')
  const body = parseLine(cursor, true, DONE)
  takeKeyword(cursor, 'done')
  return { kind: 'for', name, items: words, body }
}

function parseIf(cursor: Cursor): Compound {
  takeKeyword(cursor, 'if')
  const branches: { cond: Line; body: Line }[] = []
  let other: Line | undefined
  for (;;) {
    const cond = parseLine(cursor, true, THEN)
    takeKeyword(cursor, 'then')
    branches.push({ cond, body: parseLine(cursor, true, ELSE_FI) })
    skipTrivia(cursor)
    const next = peekWord(cursor)
    if (next === 'elif') {
      cursor.i += 4
      continue
    }
    if (next === 'else') {
      cursor.i += 4
      other = parseLine(cursor, true, FI)
    }
    break
  }
  takeKeyword(cursor, 'fi')
  return { kind: 'if', branches, other }
}

function parseSimple(cursor: Cursor): Simple {
  const keyword = peekWord(cursor)
  if (keyword === 'for' || keyword === 'if')
    return {
      assigns: [],
      argv: [],
      redirs: [],
      compound: keyword === 'for' ? parseFor(cursor) : parseIf(cursor),
    }
  const { words, redirs, here } = readWords(cursor)
  if (!words.length && !redirs.length && !here) fail('comando vazio')
  const { assigns, rest: argv } = leadingAssigns(words)
  const head = headOf(argv[0])
  if (KEYWORDS.has(head))
    fail(`${head} (estrutura de controle) não é aceito; use for, if ou comandos simples`)
  if (head === 'export' && !assigns.length)
    return { assigns: exportWords(argv.slice(1)), argv: [], redirs, here }
  return { assigns, argv, redirs, here }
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

function hasMore(cursor: Cursor, stops?: ReadonlySet<string>): boolean {
  return peek(cursor) !== '' && peek(cursor) !== ')' && !stops?.has(peekWord(cursor))
}

function pushOperator(line: Line, operator: string, next: boolean): void {
  if (next) line.ops.push(operator)
  else if (operator !== ';' && operator !== '\n') fail(`falta um comando depois de ${operator}`)
}

function parseLine(cursor: Cursor, nested: boolean, stops?: ReadonlySet<string>): Line {
  const line: Line = { items: [], ops: [] }
  skipTrivia(cursor)
  while (hasMore(cursor, stops)) {
    line.items.push(parseSimple(cursor))
    skipBlanks(cursor)
    if (peek(cursor) === '#') skipComment(cursor)
    const operator = readOperator(cursor)
    if (!operator) break
    skipTrivia(cursor)
    pushOperator(line, operator, hasMore(cursor, stops))
  }
  if (!nested && peek(cursor) === ')') fail(') solto')
  if (!line.items.length) fail('comando vazio')
  return line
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
export function canonicalCommand(
  command: string,
  exportNames: ReadonlySet<string> = new Set(),
): Canonical {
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
    skipTrivia(cursor)
    if (cursor.i < cursor.text.length) fail('texto inesperado depois do comando')
    capRedirects(line)
    exportAssigns(line, exportNames)
    return { text: emitLine(line), problems: [], assigned: assignedNames(line), line }
  } catch (error) {
    if (!(error instanceof GrammarError)) throw error
    return { text: '', problems: [located(error.message, cursor)], assigned: [] }
  }
}
