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
