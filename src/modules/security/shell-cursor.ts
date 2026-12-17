/** The cursor over the command text and its lexical helpers. */

/** A command outside the grammar. */
export class GrammarError extends Error {}

/** The text being parsed and the position in it. */
export interface Cursor {
  text: string
  i: number
}

/** A valid shell variable name. */
export const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

export const STOP = new Set([' ', '\t', '\n', ';', '|', '&', '<', '>', '(', ')'])

/** Stop parsing with a message. */
export function fail(message: string): never {
  throw new GrammarError(message)
}

/** The character at the cursor, or an empty string at the end. */
export function peek(cursor: Cursor, offset = 0): string {
  return cursor.text[cursor.i + offset] ?? ''
}

/** Skip spaces and tabs (and newlines when asked). */
export function skipBlanks(cursor: Cursor, newlines = false): void {
  while (peek(cursor) === ' ' || peek(cursor) === '\t' || (newlines && peek(cursor) === '\n'))
    cursor.i++
}

/** Read a variable name. */
export function readName(cursor: Cursor): string {
  const start = cursor.i
  while (/[A-Za-z0-9_]/.test(peek(cursor))) cursor.i++
  const name = cursor.text.slice(start, cursor.i)
  return NAME.test(name) ? name : fail('use $NOME ou ${NOME} com um nome válido')
}

/** Skip to the end of the line. */
export function skipComment(cursor: Cursor): void {
  while (cursor.i < cursor.text.length && peek(cursor) !== '\n') cursor.i++
}

/** Blanks, newlines and whole comment lines between commands. */
export function skipTrivia(cursor: Cursor): void {
  for (;;) {
    skipBlanks(cursor, true)
    if (peek(cursor) !== '#') return
    skipComment(cursor)
  }
}

/** The next bare word, without consuming it. */
export function peekWord(cursor: Cursor): string {
  let at = cursor.i
  while (at < cursor.text.length && !STOP.has(cursor.text[at] ?? '')) at++
  return cursor.text.slice(cursor.i, at)
}

/** True when the cursor starts a word. */
function atWordBoundary(cursor: Cursor): boolean {
  return (
    cursor.i === 0 || [' ', '\t', '\n', ';', '|', '&'].includes(cursor.text[cursor.i - 1] ?? '')
  )
}

/** Control and invisible characters that can hide text from a reader. */
export const FORBIDDEN_CHAR = new RegExp(
  String.raw`[\u0000-\u0008\u000b-\u001f\u007f\u0085\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]`,
)

/** True when the cursor is at a redirect operator. */
export function startsRedirect(cursor: Cursor): boolean {
  const ch = peek(cursor)
  const fd = ch === '2' && ['>', '&'].includes(peek(cursor, 1)) && atWordBoundary(cursor)
  return ch === '<' || ch === '>' || fd
}
