import type { Vault } from './link.js'
import { dpapi } from './vault-dpapi.js'
import { protectedVault } from './vault-store.js'

/**
 * Keep the Zoho connection of one product encrypted for the current Windows user.
 *
 * Invalid folders or product identifiers throw immediately. Every other failure rejects with a
 * fixed message that never carries secrets, paths or operating system details. Outside Windows
 * nothing is written, and reading a product without a saved connection yields `undefined`.
 */
export function zohoVault(folder: string, productId: string): Vault {
  return protectedVault(folder, productId, dpapi())
}
