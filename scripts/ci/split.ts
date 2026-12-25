/** Deterministic split of test files into parts with a similar duration. */
export function split(files: string[], times: Record<string, number>, shards: number) {
  const known = Object.values(times).sort((a, b) => a - b)
  const median = known[Math.floor(known.length / 2)] ?? 1
  const weighted = [...files]
    .sort()
    .map((file) => ({ file, weight: times[file] ?? median }))
    .sort((a, b) => b.weight - a.weight)
  // type rationale: gives the empty list its element type.
  const parts = Array.from({ length: shards }, () => ({ total: 0, files: [] as string[] }))
  for (const { file, weight } of weighted) {
    const part = parts.reduce((best, next) => (next.total < best.total ? next : best))
    part.total += weight
    part.files.push(file)
  }
  // Longest first, so that a long file does not start when the others are ending.
  return parts.map((part) => part.files)
}
