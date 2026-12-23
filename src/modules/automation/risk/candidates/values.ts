/** Decimal places written by a finite number, including exponent notation. */
export function decimals(value: number) {
  const [mantissa = '', exponent = '0'] = String(value).split('e')
  const fraction = mantissa.split('.')[1]?.length ?? 0
  return Math.max(0, fraction - Number(exponent))
}

export interface Positions {
  below: number
  /** Absent when the limit itself is not a value of the step grid. */
  at?: number
  above: number
}

/**
 * Neighbours of a limit on a step grid, rounded to the written precision.
 * `undefined` means the double precision cannot tell the neighbours apart.
 */
export function neighbours(limit: number, step: number): Positions | undefined {
  const places = Math.max(decimals(limit), decimals(step))
  if (places > 15) return undefined
  const ratio = limit / step
  if (!Number.isFinite(ratio) || Math.abs(ratio) > Number.MAX_SAFE_INTEGER) return undefined
  const round = (value: number) => Number(value.toFixed(places))
  const onGrid = Math.abs(ratio - Math.round(ratio)) <= 1e-9 * Math.max(1, Math.abs(ratio))
  const below = round(onGrid ? (Math.round(ratio) - 1) * step : Math.floor(ratio) * step)
  const above = round(onGrid ? (Math.round(ratio) + 1) * step : (Math.floor(ratio) + 1) * step)
  if (below === limit || above === limit || below === above) return undefined
  return { below, ...(onGrid && { at: limit }), above }
}

/**
 * Distance between neighbouring values. An integer field with a fractional `multipleOf`
 * has no safe grid here, so the caller reports a gap.
 */
export function stepFor(limit: number, integer: boolean, multipleOf: number | undefined) {
  if (multipleOf !== undefined)
    return integer && !Number.isInteger(multipleOf) ? undefined : multipleOf
  return integer ? 1 : Number((10 ** -Math.max(decimals(limit), 1)).toFixed(20))
}
