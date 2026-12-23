/** Milliseconds of a time as DevTools writes it ("822 ms", "1.14 s"), or NaN. */
export function milliseconds(text: string): number {
  const [, amount = '', unit] = /^([\d.,]+)\s*(ms|s)$/.exec(text.trim()) ?? []
  if (!unit) return Number.NaN
  return Number(amount.replace(/,/g, '')) * (unit === 's' ? 1000 : 1)
}

/** True when a text of the Time column says this time, within the rounding of DevTools. */
export function sameTime(text: string, tempo: number): boolean {
  return Math.abs(milliseconds(text) - tempo) <= (text.trim().endsWith('ms') ? 1 : 10)
}
