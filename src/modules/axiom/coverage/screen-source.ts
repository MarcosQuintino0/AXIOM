import { discoverInventory } from '../../product-map/inventory/index.js'
import type { SourceFile } from './sources.js'

const known = new Map<string, boolean>()
const maxKnown = 5000

/** Whether a script declares screens. Other scripts may be the server and stay on this computer. */
export function isScreenSource({ kind, digest, content }: SourceFile) {
  if (kind !== 'script') return false
  const before = known.get(digest)
  if (before !== undefined) return before
  const { items } = discoverInventory([{ id: 'screen', kind: 'frontend', content }])
  const found = items.some((item) => item.kind === 'route')
  if (known.size >= maxKnown) known.clear()
  known.set(digest, found)
  return found
}
