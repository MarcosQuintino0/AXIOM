import type { Choice, Model } from './model.js'

/**
 * Recount coverage and violations straight from the final rows, sharing no state with the generator.
 */
export function verifyCases(model: Model, rows: readonly number[][]) {
  const holds = (row: readonly number[], choices: readonly Choice[]) =>
    choices.every(([index, value]) => row[index] === value)
  const violations = rows.filter((row) => model.forbidden.some((rule) => holds(row, rule)))
  const missing: [Choice, Choice][] = []
  let total = 0
  model.parameters.forEach((first, index) => {
    model.parameters.slice(index + 1).forEach((second, offset) => {
      for (const value of first.values.keys()) {
        for (const other of second.values.keys()) {
          const pair: [Choice, Choice] = [
            [index, value],
            [index + 1 + offset, other],
          ]
          total += 1
          if (!rows.some((row) => holds(row, pair))) missing.push(pair)
        }
      }
    })
  })
  return { total, missing, violations }
}
