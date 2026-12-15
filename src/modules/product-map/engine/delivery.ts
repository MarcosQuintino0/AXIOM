import type { Delivery } from '../../../contracts/product-map.js'

interface IdentifiedDelivery {
  delivery: Delivery
  key: string
}

/** Compare identifiers using a locale-independent order. */
export function compareText(first: string, second: string): number {
  if (first < second) return -1
  return first === second ? 0 : 1
}

function orderedDelivery({
  organization,
  product,
  version,
  environment,
  profile,
  components,
}: Delivery): Delivery {
  return {
    organization,
    product,
    version,
    environment,
    profile,
    components: Object.fromEntries(
      Object.entries(components).toSorted(([first], [second]) => compareText(first, second)),
    ),
  }
}

/** Share complete, canonical delivery identities across runs within one report. */
export function indexDeliveries() {
  const byIdentity = new Map<string, IdentifiedDelivery>()
  const byReference = new WeakMap<Delivery, IdentifiedDelivery>()
  return (input: Delivery): IdentifiedDelivery => {
    const last = byReference.get(input)
    if (last) return last
    const delivery = orderedDelivery(input)
    const key = JSON.stringify(delivery)
    const identified = byIdentity.get(key) ?? { delivery, key }
    byIdentity.set(key, identified)
    byReference.set(input, identified)
    return identified
  }
}

/** Check all deployment fields, regardless of the order of component names. */
export function sameDelivery(first: Delivery, second: Delivery) {
  return JSON.stringify(orderedDelivery(first)) === JSON.stringify(orderedDelivery(second))
}
