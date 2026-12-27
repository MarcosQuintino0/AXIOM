import { chromium } from 'playwright'

import { dpapi } from '../vault-dpapi.js'
import { mediaClient } from './client.js'
import { defaultLimits } from './model.js'

export type { MediaImage, MediaRef, MediaTarget } from './model.js'
export { mediaId } from './model.js'

const client = mediaClient({
  launch: (options) => chromium.launch(options),
  cipher: dpapi(),
  limits: defaultLimits,
})

/**
 * Open a separate window where the user signs in to Zoho and opens the item. When the item
 * appears, its session is saved encrypted for the current Windows user. Forms are never read.
 */
export const loginMedia = client.loginMedia

/**
 * Read the referenced images with the saved session, in an invisible browser.
 *
 * Images that are absent, invalid, too large or of a different size are left out, so callers
 * compare the returned identifiers. A missing or expired session rejects with `Error('login')`.
 */
export const readMedia = client.readMedia

/** Delete the saved session of one product. */
export const forgetMedia = client.forgetMedia

/** Whether a session file exists. It may have expired. */
export const hasMediaSession = client.hasMediaSession
