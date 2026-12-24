import type { Braco } from '../../../contracts/screen-joint.js'

/**
 * Four orders that repeat. Over four blocks every arm runs once in every position, each pair of
 * arms that shares a backend comes first as often as second, and no arm always follows the same one.
 */
const ORDERS: readonly (readonly Braco[])[] = [
  ['A', 'C', 'B', 'D'],
  ['D', 'B', 'C', 'A'],
  ['C', 'A', 'D', 'B'],
  ['B', 'D', 'A', 'C'],
]

export const orderOf = (block: number): Braco[] => [...ORDERS[block % ORDERS.length]!]

export const usesNewApi = (arm: Braco) => arm === 'B' || arm === 'D'
export const usesNewScreen = (arm: Braco) => arm === 'C' || arm === 'D'

/** Consecutive arms that share the backend version, so it is restarted only between groups. */
export function backendGroups(order: readonly Braco[]): Braco[][] {
  const groups: Braco[][] = []
  for (const arm of order) {
    const last = groups.at(-1)
    if (last && usesNewApi(last[0]!) === usesNewApi(arm)) last.push(arm)
    else groups.push([arm])
  }
  return groups
}
