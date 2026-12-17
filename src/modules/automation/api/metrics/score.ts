import { amount, decision } from './read.js'
import type { Method, Row, Scored } from './types.js'
import { checkBudget, checkStability, detectContrast } from './values.js'

function unresolved(row: Row, method: Method, status: Scored['state']): Scored {
  const settledLoss =
    status === 'lost' && (method === 'minimum' || method === 'contrast' || method === 'budget')
  return {
    row,
    numerator: 0,
    denominator: 1,
    state: settledLoss ? 'measured' : status,
    violations: [],
  }
}

function scored(row: Row, numerator: number, violations: string[] = []): Scored {
  return { row, numerator, denominator: 1, state: 'measured', violations }
}

/** Calculate the unit score from signed evaluations rather than a precomputed rate. */
export function score(row: Row, method: Method, path: string): Scored {
  const { opportunity, observation } = row
  if (!observation) return unresolved(row, method, 'missing')
  if (observation.status !== 'evaluated') return unresolved(row, method, observation.status)
  const value = observation.value
  const ref = path + '/' + opportunity.id + '.value'
  switch (method) {
    case 'zero':
      return scored(row, amount(value, ref, true))
    case 'contrast':
      return scored(row, Number(detectContrast(value, ref)))
    case 'stability': {
      const { changed, complete } = checkStability(value, ref)
      return { ...scored(row, Number(changed)), state: complete ? 'measured' : 'inconclusive' }
    }
    case 'budget': {
      const result = checkBudget(value, opportunity, ref)
      return scored(
        row,
        Number(result.compliant),
        result.over ? ['budget-exceeded:' + opportunity.id] : [],
      )
    }
    case 'minimum':
      return scored(row, Number(decision(value, ref)))
    case 'maximum':
      return scored(row, Number(!decision(value, ref)))
    case 'rubric':
    case 'time':
      throw new Error(path + ' requires a specialized scoring procedure')
  }
}
