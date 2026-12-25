import { gapsBetween } from './align.js'
import { sameLines } from './lines.js'

/** A place whose content changes by itself, located by one occurrence of the line before it. */
interface Slot {
  previous: string
  /** Which time the previous line shows up, counting from 1; 0 at the start of the reading. */
  occurrence: number
  prefix: string
  suffix: string
}

interface Times {
  fewest: number
  most: number
}

export interface Volatile {
  slots: Slot[]
  /** Lines one reading of the original shows more times than the other, with both counts. */
  optional: Map<string, Times>
  /** How many lines of the reading are affected. */
  count: number
}

const BOUNDARY = /[\s"]/

/** Longest common start, cut back to a whole word so that "12:00:01" keeps no digits. */
function commonStart(first: string, second: string): string {
  let size = 0
  while (size < first.length && first[size] === second[size]) size++
  while (size > 0 && !BOUNDARY.test(first[size - 1]!)) size--
  return first.slice(0, size)
}

const reverse = (text: string) => [...text].reverse().join('')

function commonEnd(first: string, second: string): string {
  return reverse(commonStart(reverse(first), reverse(second)))
}

type Anchor = Pick<Slot, 'previous' | 'occurrence'>

function slotOf(anchor: Anchor, first: string, second: string): Slot {
  const prefix = commonStart(first, second)
  const suffix = commonEnd(first.slice(prefix.length), second.slice(prefix.length))
  return { ...anchor, prefix, suffix }
}

/** The last line of a reading and how many times it has shown up. */
function anchorOf(lines: readonly string[]): Anchor {
  const previous = lines.at(-1)
  if (previous === undefined) return { previous: '', occurrence: 0 }
  return { previous, occurrence: lines.filter((line) => line === previous).length }
}

const fits = (slot: Slot, line: string): boolean =>
  line.length >= slot.prefix.length + slot.suffix.length &&
  line.startsWith(slot.prefix) &&
  line.endsWith(slot.suffix)

const masked = (slot: Slot) => `${slot.prefix}…${slot.suffix}`

const timesOf = (lines: readonly string[], line: string) =>
  lines.filter((other) => other === line).length

/**
 * Lines without the surplus ones: a text always shown three times and sometimes four loses only
 * the fourth, so a missing third or a new fifth is still seen.
 */
function withoutSurplus(lines: readonly string[], optional: Volatile['optional']): boolean[] {
  const seen = new Map<string, number>()
  return lines.map((line) => {
    const times = optional.get(line)
    if (!times) return true
    const time = (seen.get(line) ?? 0) + 1
    seen.set(line, time)
    return time <= times.fewest || time > times.most
  })
}

/** Replace the volatile parts by "…", so three readings can be compared line by line. */
export function stabilize(lines: readonly string[], volatile: Volatile): string[] {
  const after = Map.groupBy(volatile.slots, (slot) => slot.previous)
  const seen = new Map<string, number>()
  const out: string[] = []
  const kept = withoutSurplus(lines, volatile.optional)
  for (const line of lines.filter((_, i) => kept[i])) {
    const previous = out.at(-1)
    const occurrence = previous === undefined ? 0 : seen.get(previous)
    const slot = after
      .get(previous ?? '')
      ?.find((item) => item.occurrence === occurrence && fits(item, line))
    const next = slot ? masked(slot) : line
    seen.set(next, (seen.get(next) ?? 0) + 1)
    out.push(next)
  }
  return out
}

interface Pairing {
  paired: { at: number; other: string }[]
  extra: string[]
}

/** Every line against the one at the same position. */
const byPosition = (first: readonly string[], second: readonly string[]): Pairing => ({
  paired: first.flatMap((line, i) => (line === second[i] ? [] : [{ at: i, other: second[i]! }])),
  extra: [],
})

/** Only what is between the lines both readings share, so a moved line displaces no other. */
function byContent(first: readonly string[], second: readonly string[]): Pairing {
  const gaps = gapsBetween(first, second)
  const size = (gap: (typeof gaps)[number]) => Math.min(gap.first.length, gap.second.length)
  return {
    paired: gaps.flatMap((gap) =>
      gap.first.slice(0, size(gap)).map((_, i) => ({ at: gap.at + i, other: gap.second[i]! })),
    ),
    extra: gaps.flatMap((gap) => [...gap.first.slice(size(gap)), ...gap.second.slice(size(gap))]),
  }
}

/** True when words, and not just a number or a time, tell the two lines apart. */
function differentWords(line: string, other: string): boolean {
  const { prefix, suffix } = slotOf({ previous: '', occurrence: 0 }, line, other)
  const changed = (text: string) => text.slice(prefix.length, text.length - suffix.length)
  return /\p{L}/u.test(changed(line) + changed(other))
}

/** True when some text of one reading is at another place of the other one. */
function someTextMoved(first: readonly string[], second: readonly string[]): boolean {
  const [before, after] = [new Set(first), new Set(second)]
  return first.some((line, i) => {
    const other = second[i]!
    return line !== other && (after.has(line) || before.has(other)) && differentWords(line, other)
  })
}

/**
 * Pairs of lines that stand for the same place in the two readings. By position only when no text
 * moved and that touches no more lines: two counters going from 100 and 101 to 101 and 102 changed
 * in place, while a name found at another line moved.
 */
function pairs(first: readonly string[], second: readonly string[]): Pairing {
  const content = byContent(first, second)
  if (first.length !== second.length || someTextMoved(first, second)) return content
  const position = byPosition(first, second)
  return position.paired.length <= content.paired.length + content.extra.length ? position : content
}

/** Learn what changes by itself from two readings of the very same version. */
export function learnVolatile(first: readonly string[], second: readonly string[]): Volatile {
  const volatile: Volatile = { slots: [], optional: new Map(), count: 0 }
  if (sameLines(first, second)) return volatile
  const { paired, extra } = pairs(first, second)
  for (const line of extra) {
    const times = [timesOf(first, line), timesOf(second, line)]
    volatile.optional.set(line, { fewest: Math.min(...times), most: Math.max(...times) })
  }
  const kept = withoutSurplus(first, volatile.optional)
  // Positions already masked, so that a chain of changing lines keeps matching.
  const done = new Map<number, string>()
  for (const { at, other } of [...paired].sort((a, b) => a.at - b.at)) {
    const before = first.slice(0, at).flatMap((line, i) => (kept[i] ? [done.get(i) ?? line] : []))
    const slot = slotOf(anchorOf(before), first[at]!, other)
    volatile.slots.push(slot)
    done.set(at, masked(slot))
  }
  volatile.count = paired.length + extra.length
  return volatile
}
