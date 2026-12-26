/** Money of the synthetic product, written as `R$ 150` or `R$ 33,34`. */
export function money(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const value = Math.abs(cents)
  const rest = value % 100
  const decimals = rest === 0 ? '' : `,${String(rest).padStart(2, '0')}`
  return `${sign}R$ ${Math.floor(value / 100)}${decimals}`
}
