/** Middle value, or the mean of the two middle ones. */
export function median(values: readonly number[]): number {
  if (!values.length) throw new Error('Mediana de lista vazia')
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle] ?? Number.NaN
  return sorted.length % 2 ? upper : ((sorted[middle - 1] ?? upper) + upper) / 2
}

/** Positive means the altered version took less time. */
export function gainPercent(before: number, after: number): number {
  if (before <= 0) throw new Error('Tempo original precisa ser maior que zero')
  return ((before - after) / before) * 100
}

/** Two decimal places. */
export const round2 = (value: number): number => Math.round(value * 100) / 100
