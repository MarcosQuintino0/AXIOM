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

/** The request, the field in it and the text around the code. Another request may show another record. */
const keyOf = (place: string, value: string) =>
  `${place.replaceAll(/\[\d+\]/g, '[]')}: ${plain(value)}`

/** The same text without its codes, when they are known to be drawn in this place. */
export const withoutCodes = (place: string, text: string, codes: Codes) =>
  codes.has(keyOf(place, text)) ? plain(text) : text

/** What two runs of one version say about its codes. */
export interface Drawn {
  /** Places where the code changed. */
  changed: string[]
  /** Places where some code stayed, so that another one there is a change. */
  kept: string[]
}
export const noDrawn: Drawn = { changed: [], kept: [] }

const hasCode = (text: string) => plain(text) !== text

/** The fields of one answer in the two runs. */
export function drawnIn(
  place: string,
  one: ReadonlyMap<string, unknown>,
  two: ReadonlyMap<string, unknown>,
): Drawn {
  const pairs = [...one].flatMap(([path, value]) => {
    const other = two.get(path)
    const texts = typeof value === 'string' && typeof other === 'string' && hasCode(value)
    return texts ? [{ key: keyOf(`${place} ${path}`, value), value, other }] : []
  })
  return {
    changed: pairs
      .filter(({ value, other }) => value !== other && plain(value) === plain(other))
      .map(({ key }) => key),
    kept: pairs.filter(({ value, other }) => value === other).map(({ key }) => key),
  }
}

/** The same for the lines of a screen, which have no name. */
export function drawnAmong(
  place: string,
  lines: readonly string[],
  others: readonly string[],
): Drawn {
  const [own, now] = [new Set(lines), new Set(others)]
  const alike = new Set(others.filter((line) => !own.has(line)).map(plain))
  const coded = lines.filter(hasCode)
  return {
    changed: coded
      .filter((line) => !now.has(line) && alike.has(plain(line)))
      .map((line) => keyOf(place, line)),
    kept: coded.filter((line) => now.has(line)).map((line) => keyOf(place, line)),
  }
}
