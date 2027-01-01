/** Codes that the product draws for each record, such as the reference of a reservation. */

/** A long run of letters and digits. A word has no digit, and a date is shorter. */
const code = /[\da-z][\w-]{14,}/gi

/** The text with each code replaced by its size, so that two records look the same. */
const plain = (text: string) =>
  text.replaceAll(code, (found) => (/\d/.test(found) ? `#${found.length}` : found))

/**
 * Places where a repetition already showed that the code is drawn. Without this, every test would
 * run twice to learn the same thing again. A code that stays the same in a version is never here.
 */
export type Codes = ReadonlySet<string>
export const noCodes: Codes = new Set()

const keyOf = (place: string, value: string) =>
  `${place.replaceAll(/\[\d+\]/g, '[]')} ${plain(value)}`

/** The same text without its codes, when they are known to be drawn in this place. */
export const withoutCodes = (place: string, text: string, codes: Codes) =>
  codes.has(keyOf(place, text)) ? plain(text) : text

/** The key of a field whose code changed between two runs of one version, or nothing. */
export function drawnIn(place: string, one: unknown, two: unknown) {
  if (typeof one !== 'string' || typeof two !== 'string' || one === two) return []
  return plain(one) === plain(two) ? [keyOf(place, one)] : []
}

/** The same for the lines of a screen, which have no name. */
export function drawnAmong(lines: readonly string[], others: readonly string[]) {
  const [own, now] = [new Set(lines), new Set(others)]
  const alike = new Set(others.filter((line) => !own.has(line)).map(plain))
  return lines
    .filter((line) => !now.has(line) && alike.has(plain(line)))
    .map((line) => keyOf('', line))
}
