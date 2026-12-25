/** Lines of the two readings between two places where both agree. */
interface Gap {
  /** Position of the first line of the gap in the first reading. */
  at: number
  first: string[]
  second: string[]
}

/** Above this many cells the middle is taken as one gap, so a huge screen does not stall. */
const MAX_CELLS = 9_000_000

/** Size of the longest common sequence from each position to the end of both readings. */
function commonSizes(first: readonly string[], second: readonly string[]): Uint32Array[] {
  const rows = Array.from({ length: first.length + 1 }, () => new Uint32Array(second.length + 1))
  for (let i = first.length - 1; i >= 0; i--)
    for (let j = second.length - 1; j >= 0; j--)
      rows[i]![j] =
        first[i] === second[j]
          ? rows[i + 1]![j + 1]! + 1
          : Math.max(rows[i + 1]![j]!, rows[i]![j + 1]!)
  return rows
}

/** Walk the two readings together and collect what is between the lines they share. */
function walk(first: readonly string[], second: readonly string[]): Gap[] {
  const sizes = commonSizes(first, second)
  const gaps: Gap[] = []
  let gap: Gap = { at: 0, first: [], second: [] }
  let [i, j] = [0, 0]
  while (i < first.length || j < second.length) {
    const inBoth = i < first.length && j < second.length
    if (inBoth && first[i] === second[j]) {
      gaps.push(gap)
      gap = { at: ++i, first: [], second: [] }
      j++
    } else if (j >= second.length || (inBoth && sizes[i + 1]![j]! >= sizes[i]![j + 1]!))
      gap.first.push(first[i++]!)
    else gap.second.push(second[j++]!)
  }
  return [...gaps, gap].filter((item) => item.first.length || item.second.length)
}

/** Where two readings differ, keeping the real position of a line that shows up many times. */
export function gapsBetween(first: readonly string[], second: readonly string[]): Gap[] {
  const shortest = Math.min(first.length, second.length)
  let start = 0
  while (start < shortest && first[start] === second[start]) start++
  let end = 0
  while (end < shortest - start && first.at(-1 - end) === second.at(-1 - end)) end++
  const before = first.slice(start, first.length - end)
  const after = second.slice(start, second.length - end)
  if (!before.length && !after.length) return []
  if (before.length * after.length > MAX_CELLS) return [{ at: start, first: before, second: after }]
  return walk(before, after).map((gap) => ({ ...gap, at: gap.at + start }))
}
