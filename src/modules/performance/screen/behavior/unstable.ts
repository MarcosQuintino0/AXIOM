import { missing, sameLines } from './lines.js'

/** A place whose content changes by itself, located by the line before it. */
interface Slot {
  previous: string
  prefix: string
  suffix: string
}

export interface Volatile {
  slots: Slot[]
  /** Lines that show up in only one of the two readings of the original. */
  optional: Set<string>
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

function slotOf(previous: string, first: string, second: string): Slot {
  const prefix = commonStart(first, second)
  const suffix = commonEnd(first.slice(prefix.length), second.slice(prefix.length))
  return { previous, prefix, suffix }
}

const fits = (slot: Slot, line: string): boolean =>
  line.length >= slot.prefix.length + slot.suffix.length &&
  line.startsWith(slot.prefix) &&
  line.endsWith(slot.suffix)

const masked = (slot: Slot) => `${slot.prefix}…${slot.suffix}`

/** Replace the volatile parts by "…", so three readings can be compared line by line. */
export function stabilize(lines: readonly string[], volatile: Volatile): string[] {
  const after = Map.groupBy(volatile.slots, (slot) => slot.previous)
  const out: string[] = []
  for (const line of lines) {
    if (volatile.optional.has(line)) continue
    const slot = after.get(out.at(-1) ?? '')?.find((item) => fits(item, line))
    out.push(slot ? masked(slot) : line)
  }
  return out
}

/** Pairs of lines that stand for the same place in the two readings. */
function pairs(first: readonly string[], second: readonly string[]) {
  if (first.length === second.length)
    return {
      paired: first.flatMap((line, i) =>
        line === second[i] ? [] : [{ at: i, other: second[i]! }],
      ),
      extra: [] as string[],
    }
  const gone = missing(first, second)
  const appeared = missing(second, first)
  const size = Math.min(gone.length, appeared.length)
  return {
    paired: gone
      .slice(0, size)
      .map((line, i) => ({ at: first.indexOf(line), other: appeared[i]! })),
    extra: [...gone.slice(size), ...appeared.slice(size)],
  }
}

/** Learn what changes by itself from two readings of the very same version. */
export function learnVolatile(first: readonly string[], second: readonly string[]): Volatile {
  const volatile: Volatile = { slots: [], optional: new Set(), count: 0 }
  if (sameLines(first, second)) return volatile
  const { paired, extra } = pairs(first, second)
  volatile.optional = new Set(extra)
  // Positions already masked, so that a chain of changing lines keeps matching.
  const done = new Map<number, string>()
  for (const { at, other } of paired) {
    let before = at - 1
    while (before >= 0 && volatile.optional.has(first[before]!)) before--
    const slot = slotOf(done.get(before) ?? first[before] ?? '', first[at]!, other)
    volatile.slots.push(slot)
    done.set(at, masked(slot))
  }
  volatile.count = paired.length + extra.length
  return volatile
}
