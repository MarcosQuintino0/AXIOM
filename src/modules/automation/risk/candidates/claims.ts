import type { Claim, Draft, Location, Source } from './types.js'

/** Every claim made about one location and name, in the order they were declared. */
export interface Field {
  location: Location
  name: string
  claims: Claim[]
  sources: Source[]
}

export interface Alternative<T> {
  value: T
  sources: Source[]
}

/** Remove repeated sources while keeping their first position. */
export function mergeSources(sources: Source[]) {
  return [...new Map(sources.map((item) => [JSON.stringify(item), item])).values()]
}

/** Group claims by location and name, keeping the order of first appearance. */
export function groupFields(claims: Claim[]): Field[] {
  const groups = Map.groupBy(claims, (item) => item.location + '\n' + item.name)
  return [...groups.values()].flatMap((items) => {
    const first = items[0]
    if (!first) return []
    const sources = mergeSources(items.flatMap((item) => item.sources))
    return [{ location: first.location, name: first.name, claims: items, sources }]
  })
}

/** Distinct declared values of one property. `undefined` and `unknown` are not declarations. */
export function alternatives<T>(
  field: Field,
  read: (claim: Claim) => T | undefined,
): Alternative<T>[] {
  const found = new Map<string, Alternative<T>>()
  for (const claim of field.claims) {
    const value = read(claim)
    if (value === undefined || value === 'unknown') continue
    const key = JSON.stringify(value)
    const previous = found.get(key)
    const sources = mergeSources([...(previous?.sources ?? []), ...claim.sources])
    found.set(key, { value, sources })
  }
  return [...found.values()]
}

/** Declared types of a field, without `unknown`. */
export const declaredTypes = (field: Field) => alternatives(field, (claim) => claim.type)

/** Build a draft, turning it into a conflict when any property it used is disputed. */
export function draft(
  input: Omit<Draft, 'status'> & { gap?: boolean },
  ...used: Alternative<unknown>[][]
): Draft {
  const { gap, ...rest } = input
  const disputed = used.some((item) => item.length > 1)
  if (disputed)
    return {
      ...rest,
      status: 'conflict',
      question: rest.question ?? 'As fontes discordam. Qual declaração vale para este campo?',
    }
  return { ...rest, status: gap ? 'gap' : 'candidate' }
}
