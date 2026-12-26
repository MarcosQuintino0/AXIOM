import {
  discoverInventory,
  type InventorySource,
} from '../../src/modules/product-map/inventory/index.js'
import type { InventoryItem } from '../../src/modules/product-map/inventory/types.js'
import type { PreparedSource } from './sources.js'

const examples = 20
const scripts = /\.(?:[cm]?[jt]s|[jt]sx|vue|svelte)$/i

function inventoryKinds({ kind, path }: PreparedSource): InventorySource['kind'][] {
  if (kind === 'document' || /\.feature$/i.test(path)) return ['document']
  if (kind === 'test') return ['test']
  // The extension alone cannot tell a server script from a browser script.
  return scripts.test(path) ? ['backend', 'frontend'] : ['backend']
}

function describe(item: InventoryItem) {
  switch (item.kind) {
    case 'api-operation':
      return { group: 'operations', text: item.method + ' ' + item.path, line: item.line }
    case 'route':
      return { group: 'routes', text: item.path, line: item.line }
    case 'test':
      return { group: 'tests', text: item.title, line: item.line }
    case 'document-item':
      return { group: 'documents', text: item.title, line: item.line }
    default:
      return null
  }
}

function inspect(source: PreparedSource) {
  const { path, content } = source
  // Each kind appears once per file, so it also serves as the unique inventory ID.
  const inputs = inventoryKinds(source).map((kind) => ({ id: kind, kind, path, content }))
  return discoverInventory(inputs).items.flatMap((item) => {
    const signal = describe(item)
    return signal ? [{ ...signal, path }] : []
  })
}

/** Run the product map scanner on text already loaded. Signals never confirm a rule. */
export function findSignals(selected: PreparedSource[]) {
  const found = selected.flatMap(inspect)
  const summarize = (group: string) => {
    const rows = found.filter((row) => row.group === group)
    return {
      count: rows.length,
      examples: rows.slice(0, examples).map(({ text, path, line }) => ({ text, path, line })),
    }
  }
  return {
    operations: summarize('operations'),
    routes: summarize('routes'),
    tests: summarize('tests'),
    documents: summarize('documents'),
  }
}
