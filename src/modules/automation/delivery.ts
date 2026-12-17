import { digest } from '../../core/shared/hash.js'
import { parseDelivery } from '../product-map/validation.js'

/** Fingerprint the product deployment independently of the runner used to exercise it. */
export function deliveryIdentity(value: unknown) {
  const delivery = parseDelivery(value)
  return { delivery, token: 'qa1-' + digest(JSON.stringify(delivery)) }
}
