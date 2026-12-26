import { join } from 'node:path'

import { type FailureLab, openFailureLab } from './failure-lab/lab.js'
import type { MissionAgents } from './missions/agent-model.js'
import { catalog } from './missions/catalog.js'
import { openDestination } from './missions/destination.js'
import { Missions } from './missions/engine.js'
import { openLaboratory } from './missions/laboratory.js'
import { marketId } from './products.js'
import { beginCapture } from './proofs/capture.js'
import { type Options, Workspace } from './workspace.js'

/** Options of the simulation. Real agents come only from the configuration of the operator. */
export type MarketOptions = Omit<Options, 'demo' | 'desk'> & {
  agents?: MissionAgents
  /** Evidence of the executions. Without `capture` it keeps records and opens no browser. */
  proofs?: { capture: boolean; impactProfile?: string }
}

function proofOptions({ capture, impactProfile }: NonNullable<MarketOptions['proofs']>) {
  return { product: marketId, capture: capture ? beginCapture : undefined, impactProfile }
}

/** Open every database of the simulation, or none of them. */
function openParts(
  folder: string,
  options: MarketOptions,
): { desk: Missions; failures: FailureLab } {
  const opened: { close: () => unknown }[] = []
  try {
    const { allowAssistant } = options
    const laboratory = openLaboratory(folder)
    opened.push(laboratory)
    const destination = openDestination(folder)
    opened.push(destination)
    const failures = options.failures ?? openFailureLab({ folder, allowAssistant })
    opened.push(failures)
    const desk = new Missions({
      folder,
      catalog,
      laboratory,
      destination,
      allowAssistant,
      delay: options.delay,
      ...(options.advisor && { advisor: options.advisor }),
      ...(options.agents && { agents: options.agents }),
      ...(options.proofs && { proofs: proofOptions(options.proofs) }),
    })
    return { desk, failures }
  } catch (error) {
    for (const item of opened) void item.close()
    throw error
  }
}

/**
 * Workspace of the fictional Mercado Demo. Its missions, laboratories and destination live in a
 * folder of their own and never read a registered product.
 */
export function marketSpace(options: MarketOptions) {
  const folder = join(options.folder, marketId)
  const parts = openParts(folder, options)
  const profile = {
    product: 'Mercado Demo',
    base: '',
    scopes: [],
    sources: { zoho: {}, ids: [], projects: [] },
  }
  return new Workspace(profile, { ...options, folder, demo: true, ...parts })
}
