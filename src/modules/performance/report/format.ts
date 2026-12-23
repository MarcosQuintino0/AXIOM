import { escapeHtml } from '../../dashboard/html.js'

export const notMeasured = 'não medido'

export const esc = escapeHtml

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const precise = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

/** pt-BR number, or "não medido" when absent. */
export function num(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return notMeasured
  return Math.abs(value) < 10 ? precise.format(value) : decimal.format(value)
}

/** Milliseconds, or "não medido". */
export function ms(value: number | null | undefined): string {
  const text = num(value)
  return text === notMeasured ? text : `${text} ms`
}

/** Percentage, or "não medido". */
export function percent(value: number | null | undefined): string {
  const text = num(value)
  return text === notMeasured ? text : `${text}%`
}

/** "3", or "até 3" when the number is the largest of several cases. */
export const upTo = (varies: boolean) => (value: number | null) =>
  varies && value !== null ? `até ${num(value)}` : num(value)

/** "60% menor", "5% maior" or "igual". */
export function change(before: number, after: number): string {
  if (num(before) === num(after)) return 'igual'
  if (before === 0) return `${num(after - before)} a mais`
  const difference = (Math.abs(before - after) / before) * 100
  // Rounding must not claim that everything is gone while something is left.
  const text = after > 0 && num(difference) === '100' ? 'mais de 99,9%' : percent(difference)
  return `${text} ${after < before ? 'menor' : 'maior'}`
}

/** "1 API" or "2 APIs". */
export function count(total: number, one: string, many: string): string {
  return `${total} ${total === 1 ? one : many}`
}
