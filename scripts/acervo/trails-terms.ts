import { contentWords, normalize } from '../../src/modules/knowledge/language.js'

export type TermKind = 'identifier' | 'phrase' | 'word'
export type Fold = (text: string) => string

const boundary = /[.,;:!?()[\]–—\n]+/u
const token = /[\p{L}\p{N}]+(?:[_./-][\p{L}\p{N}]+)*/gu
// Dates, timestamps and quantities such as "30min" repeat without naming anything.
const measure = /^(?:\d{4}-\d{2}-\d{2}.*|[\d./-]+\p{L}{0,4})$/u
const minimumCollection = 20
const longestIdentifier = 6

function letters(word: string, minimum: number) {
  return word.length >= minimum && /^\p{L}+$/u.test(word)
}

/** Short pairs are mostly grammar, so one of the two words must be longer. */
function joins(left: string, right: string) {
  if (left === right || !letters(left, 4) || !letters(right, 4)) return false
  return left.length > 4 || right.length > 4
}

function identifies(value: string) {
  if (value.length < 4 || measure.test(value)) return false
  const mixed = /\p{L}/u.test(value) && /\p{N}/u.test(value)
  return mixed || value.includes('_') || /\p{Ll}\p{Lu}/u.test(value)
}

/** Unify `orderStatus` and `order_status`, but keep the separators next to digits. */
function identifierKey(value: string) {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/(?<=\p{L})[_-](?=\p{L})/gu, '')
}

function addWords(terms: Map<string, TermKind>, words: readonly string[]) {
  for (const [index, word] of words.entries()) {
    if (letters(word, 5)) terms.set(word, 'word')
    const next = words[index + 1]
    if (next && joins(word, next)) terms.set(`${word} ${next}`, 'phrase')
  }
}

/** List the terms of a text that could name the same subject in another document. */
export function termsOf(text: string, fold: Fold): Map<string, TermKind> {
  const terms = new Map<string, TermKind>()
  for (const clause of text.split(boundary)) {
    addWords(terms, contentWords(fold(normalize(clause))))
  }
  for (const value of text.match(token) ?? [])
    if (identifies(value)) terms.set(identifierKey(value), 'identifier')
  return terms
}

/** Tell whether a term adds something that the question did not already say. */
export function noveltyOf(question: string, fold: Fold) {
  const plain = normalize(question).split(' ')
  const words = new Set(contentWords(fold(plain.join(' '))))
  const joined = new Set<string>()
  for (const start of plain.keys())
    for (let size = 1; size <= longestIdentifier; size++)
      joined.add(plain.slice(start, start + size).join(''))
  return (key: string, kind: TermKind) => {
    if (kind === 'identifier') return !joined.has(normalize(key).replaceAll(' ', ''))
    return !key.split(' ').every((word) => words.has(word))
  }
}

/**
 * Judge rarity by the collection itself. Single words need enough records for their frequency to
 * mean something. Phrases and identifiers are more specific, so they may appear more often.
 */
export function discriminative(kind: TermKind, count: number, total: number) {
  const rare = Math.min(8, Math.max(2, Math.floor(total / 100)))
  if (kind === 'word') return total >= minimumCollection && count <= rare
  return count <= Math.min(rare * 3, Math.max(2, Math.floor(total / 2)))
}
