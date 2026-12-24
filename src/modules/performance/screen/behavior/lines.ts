/** Items of `from` that `other` does not have, counting repetitions. */
export function missing(from: readonly string[], other: readonly string[]): string[] {
  const available = new Map<string, number>()
  for (const item of other) available.set(item, (available.get(item) ?? 0) + 1)
  return from.filter((item) => {
    const count = available.get(item) ?? 0
    available.set(item, count - 1)
    return count <= 0
  })
}

/** True when both readings have the same lines in the same order. */
export const sameLines = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((line, i) => line === b[i])

const short = (line: string): string => line.replace(/^\s*- /, '').slice(0, 120)

const list = (lines: string[]): string =>
  [...new Set(lines.map(short))].slice(0, 3).join(' | ') +
  (lines.length > 3 ? ` (e mais ${lines.length - 3})` : '')

/** What a person needs to know about two different readings, or undefined when they are equal. */
export function describeDifference(
  original: readonly string[],
  changed: readonly string[],
): { original: string; alterada: string } | undefined {
  if (sameLines(original, changed)) return undefined
  const gone = missing(original, changed)
  const appeared = missing(changed, original)
  if (!gone.length && !appeared.length) {
    const at = original.findIndex((line, i) => line !== changed[i])
    return {
      original: `ordem original: ${list(original.slice(at, at + 3))}`,
      alterada: `a ordem mudou: ${list(changed.slice(at, at + 3))}`,
    }
  }
  return {
    original: gone.length ? `sumiu: ${list(gone)}` : 'não tinha',
    alterada: appeared.length ? `apareceu: ${list(appeared)}` : 'não aparece mais',
  }
}
