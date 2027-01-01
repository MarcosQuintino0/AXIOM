/** Screens, pages and spreadsheets, which are compared by their lines. */
import { type Codes, drawnAmong, withoutCodes } from './codes.js'
import type { Step } from './kit.js'
import { sameButClock, type Sides } from './moments.js'

/** What changes by itself in one step of one version, learned from two runs of it. */
export interface Noise {
  /** Each line or field that varied, without the part that varied. Empty means that it came and went. */
  masks: ReadonlyMap<string, string>
  /** The same lines come in another order at each run. */
  unordered: boolean
}
export const silence: Noise = { masks: new Map(), unordered: false }
/** What is known to change by itself in each version, and the codes that both of them draw. */
export interface Quiet {
  before: Noise
  after: Noise
  codes: Codes
  /** The request or the kind of step where the codes are. */
  place: string
}

const markup = /<\w+[\s/>]/

/** A screen, a page or a spreadsheet, and not an answer with fields. */
export const isText = ({ kind, body }: Step) =>
  kind === 'tela' || (typeof body === 'string' && (body.includes('\n') || markup.test(body)))

function linesOf({ body }: Step) {
  const cut = typeof body === 'string' && markup.test(body) ? /\n|(?=<)/ : '\n'
  const lines: unknown[] =
    typeof body === 'string' ? body.split(cut) : Array.isArray(body) ? body : []
  return lines.map((line) => String(line).trim()).filter(Boolean)
}

/** Items of the first list that the second one does not have, counting the repeated ones. */
function without<Item>(
  items: readonly Item[],
  others: readonly Item[],
  key: (item: Item) => string,
) {
  const left = new Map<string, number>()
  for (const other of others) left.set(key(other), (left.get(key(other)) ?? 0) + 1)
  return items.filter((item) => {
    const count = left.get(key(item)) ?? 0
    left.set(key(item), count - 1)
    return count <= 0
  })
}

/**
 * Pair the items that match and return the ones left alone. What is left of `others` stays in it.
 * It only looks at the nearest ones, because a page may have thousands.
 */
function pairOff<Item>(
  items: readonly Item[],
  others: Item[],
  match: (item: Item, other: Item) => boolean,
) {
  return items.filter((item) => {
    const at = others.slice(0, 50).findIndex((other) => match(item, other))
    if (at >= 0) others.splice(at, 1)
    return at < 0
  })
}

/** The first text with only what is equal in both, and whether most of it is. */
export function blur(one: string, two: string) {
  const [left = [], right = []] = [one, two].map((text) => text.split(/([\s"'<>,;|&?=/()]+)/))
  const most = Math.min(left.length, right.length)
  let start = 0
  while (start < most && left[start] === right[start]) start++
  let end = 0
  while (end < most - start && left.at(-1 - end) === right.at(-1 - end)) end++
  const even = left.length === right.length
  const stays = (token: string, at: number) =>
    even ? token === right[at] : at < start || at >= left.length - end
  const text = left.map((token, at) => (stays(token, at) ? token : '…')).join('')
  return {
    text: text.replaceAll(/…(?:[\s"'<>,;|&?=/()]*…)+/g, '…'),
    near: left.filter(stays).length * 2 >= left.length,
  }
}

/** The lines that varied between two runs of one version, each one beside its other form. */
export function learn(before: Step, after: Step): Noise {
  const [one, two] = [linesOf(before), linesOf(after)]
  const same = (line: string) => line
  const others = without(two, one, same)
  const masks = new Map<string, string>()
  const open = pairOff(without(one, two, same), others, (line, other) => {
    const { text, near } = blur(line, other)
    if (near) masks.set(line, text)
    return near
  })
  for (const line of open) {
    const other = others.shift()
    masks.set(line, other === undefined ? '' : blur(line, other).text)
  }
  return { masks, unordered: !masks.size && !others.length && one.join('\n') !== two.join('\n') }
}

/** Lines that only changed by a code that the product drew. */
export const drawnLines = (place: string, first: Step, second: Step) =>
  drawnAmong(place, linesOf(first), linesOf(second))

const short = (text: string) => (text.length > 90 ? `${text.slice(0, 90)}…` : text)

/** What a person stopped seeing and what appeared, in any position. */
export function textChanges(before: Step, after: Step, quiet: Quiet, sides: Sides) {
  const read = (step: Step, { masks }: Noise) =>
    linesOf(step)
      .map((line) => ({
        line,
        mask: masks.get(line) ?? withoutCodes(quiet.place, line, quiet.codes),
      }))
      .filter(({ mask }) => mask)
  const [old, now] = [read(before, quiet.before), read(after, quiet.after)]
  const key = ({ mask }: { mask: string }) => mask
  const gained = without(now, old, key)
  const gone = without(old, now, key)
  const left = pairOff(gone, gained, (one, other) => sameButClock(one.mask, other.mask, sides))
  const lost = left.map(({ line }) => `mostrava: ${short(line)}`)
  const changed = gained.map(({ line }) => `passou a mostrar: ${short(line)}`)
  // Only the lines that differ by their own time are read without it. In an agenda the time is the order.
  const own = gone.length > 0
  const sorted = (list: typeof old) =>
    list.map((it) => (own ? key(it).replaceAll(/\d+:\d\d\S*/g, '') : key(it))).join('\n')
  const moved = !lost.length && !changed.length && sorted(old) !== sorted(now)
  if (moved && !quiet.before.unordered && !quiet.after.unordered)
    changed.push('as mesmas linhas vieram em outra ordem')
  return { lost, changed }
}
