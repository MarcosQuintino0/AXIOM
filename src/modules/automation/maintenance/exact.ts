import { strictJson } from '../json.js'
import { exactNumbers } from '../oracle/values.js'

/** Compare only numeric inputs that survive JSON parsing without a change of value. */
export function exactJson(source: string) {
  return strictJson(source, exactNumbers)
}
