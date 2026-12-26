import { join } from 'node:path'

import { catalog } from './missions/catalog.js'
import { openDestination } from './missions/destination.js'
import { Missions } from './missions/engine.js'
import { openLaboratory } from './missions/laboratory.js'
import { marketId } from './products.js'
import { type Options, Workspace } from './workspace.js'

/** Open the three databases, or none of them. */
function openDesk(folder: string, options: Omit<Options, 'demo' | 'desk'>) {
  const opened: { close: () => void }[] = []
  try {
    const laboratory = openLaboratory(folder)
    opened.push(laboratory)
    const destination = openDestination(folder)
    opened.push(destination)
    return new Missions({
      folder,
      catalog,
      laboratory,
      destination,
      allowAssistant: options.allowAssistant,
      delay: options.delay,
      ...(options.advisor && { advisor: options.advisor }),
    })
  } catch (error) {
    for (const item of opened) item.close()
    throw error
  }
}

/**
 * Workspace of the fictional Mercado Demo. Its missions, laboratory and destination live in a
 * folder of their own and never read a registered product.
 */
export function marketSpace(options: Omit<Options, 'demo' | 'desk'>) {
  const folder = join(options.folder, marketId)
  const desk = openDesk(folder, options)
  const profile = {
    product: 'Mercado Demo',
    base: '',
    scopes: [],
    sources: { zoho: {}, ids: [], projects: [] },
  }
  return new Workspace(profile, { ...options, folder, demo: true, desk })
}
