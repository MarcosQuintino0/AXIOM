/** Comparison of short Portuguese texts by their words. It never decides what a rule means. */
import { fold } from './model.js'

const empty = new Set(
  'a o as os um uma de da do das dos em na no nas nos e ou que para por com ao aos se the of to and in for'.split(
    ' ',
  ),
)

/** Words that carry meaning, without accents and with a light singular form. */
export const wordsOf = (text: string) =>
  fold(text)
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !empty.has(word))
    .map((word) => word.replace(/(?:oes|aes)$/, 'ao').replace(/(?<=[a-z]{3})s$/, ''))

/** Shared words over all words, from 0 to 1. */
export function similarity(first: string, second: string) {
  const one = new Set(wordsOf(first))
  const other = new Set(wordsOf(second))
  const shared = [...one].filter((word) => other.has(word)).length
  const all = one.size + other.size - shared
  return all ? shared / all : 0
}

/** Part of the words of a name that a text also has, from 0 to 1. */
export function mentions(text: string, name: string) {
  const wanted = [...new Set(wordsOf(name))]
  if (!wanted.length) return 0
  const found = new Set(wordsOf(text))
  return wanted.filter((word) => found.has(word)).length / wanted.length
}

/** Name for people of one part of an address, such as `ordens-compra`. */
export function nameOf(part: string) {
  const text = part
    .replaceAll(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll(/[-_.]+/g, ' ')
    .trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Text that fits a title, cut between words. */
export function shorten(text: string, max = 110) {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max / 2)).trimEnd() + '…'
}
