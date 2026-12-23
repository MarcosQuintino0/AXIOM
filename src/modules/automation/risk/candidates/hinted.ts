import { isRecord } from '../../../../core/shared/assertions.js'
import { constraintsOf } from './constraints.js'
import type { Constraints, Scalar } from './types.js'

/** A claim in the input format, still unchecked until the plan parser validates it. */
export interface RawClaim {
  location: string
  name: string
  type: string
  required: boolean | 'unknown'
  nullable: boolean | 'unknown'
  constraints: Constraints
  sources: { origin: 'contract' | 'code'; source: string; line?: number; authority: 'pending' }[]
  pending: string[]
}

/** The object items of an external list; anything else is ignored. */
export const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : []

/** Text safe to place in a plan, or `undefined` when it cannot be represented. */
export function printable(value: unknown, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) return undefined
  return /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(value) ? undefined : value.trim()
}

/** Keep each hinted constraint the plan format accepts; every other one becomes a doubt. */
export function accepted(entries: [string, unknown][]) {
  let constraints: Constraints = {}
  const pending: string[] = []
  for (const [name, value] of entries) {
    try {
      constraints = { ...constraints, ...constraintsOf({ [name]: value }, name) }
    } catch (error) {
      if (!(error instanceof Error)) throw error
      pending.push('A pista de ' + name + ' não pôde ser lida. Qual é a regra?')
    }
  }
  return { constraints, pending }
}

/** Whether a value can be an enumeration member. */
export const isScalar = (value: unknown): value is Scalar =>
  value === null || ['string', 'number', 'boolean'].includes(typeof value)

/** A hinted flag, or `unknown` when the hint does not say. */
export const declared = (value: unknown) => (typeof value === 'boolean' ? value : 'unknown')
