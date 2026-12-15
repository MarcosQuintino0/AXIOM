import { digest } from '../../../core/shared/hash.js'
import { discoverDocument, discoverHtml } from './document.js'
import { discoverBackend, discoverFrontend, discoverTests } from './script.js'
import { discoverFixture, discoverOpenApi, maxItems } from './structure.js'
import type { Discovery, InventoryReport, InventorySource, InventorySourceResult } from './types.js'

export type { InventorySource } from './types.js'

const maxSourceBytes = 1024 * 1024
const limitations = [
  'Only explicitly supplied sources are examined. No code runs and no references are fetched.',
  'Signals are inventory candidates. They establish neither a product rule nor coverage, execution or a verified comparison.',
  'OpenAPI enumeration concerns explicit JSON path operations; JSON decoding retains the last value of a repeated key.',
  'Routes, browser/server call signals, test declarations and document markers cover recognized literal patterns. Dynamically generated items and other formats may be absent.',
  'Literal backend paths may omit mount prefixes, class-level prefixes and framework configuration.',
  'A fixture describes observed JSON field names and value types. Null field segments represent array items.',
]

function sourceProfile(source: InventorySource) {
  if ((source.kind === 'test' || source.kind === 'backend') && /\.py$/i.test(source.path ?? ''))
    return 'python'
  if (source.kind === 'document' && /\.feature$/i.test(source.path ?? '')) return 'gherkin'
  return 'default'
}

function inspect(source: InventorySource, profile: string): Discovery {
  if (Buffer.byteLength(source.content) > maxSourceBytes) {
    return { items: [], status: 'unreadable', notes: ['source-size-limit-reached'] }
  }
  switch (source.kind) {
    case 'openapi':
      return discoverOpenApi(source.content)
    case 'backend':
      return discoverBackend(source.content, profile === 'python')
    case 'frontend':
      return discoverFrontend(source.content)
    case 'html':
      return discoverHtml(source.content)
    case 'test':
      return discoverTests(source.content, profile === 'python')
    case 'document':
      return discoverDocument(source.content, profile === 'gherkin')
    case 'fixture':
      return discoverFixture(source.content)
  }
}

function summarize(
  source: InventorySource,
  contentSha256: string,
  discovery: Discovery,
): InventorySourceResult {
  const itemLimitReached = discovery.items.length > maxItems
  return {
    id: source.id,
    kind: source.kind,
    ...(source.path !== undefined && { path: source.path }),
    contentSha256,
    status: itemLimitReached ? 'partial' : discovery.status,
    itemCount: Math.min(discovery.items.length, maxItems),
    notes: itemLimitReached ? [...discovery.notes, 'item-limit-reached'] : [...discovery.notes],
  }
}

/**
 * Discover static signals from authorized content supplied by the caller.
 * Sources use unique IDs and optional authorized display paths. No I/O is performed.
 * Fingerprints identify content changes; a matching fingerprint does not transfer authority.
 */
export function discoverInventory(sources: readonly InventorySource[]): InventoryReport {
  const report: InventoryReport = {
    schemaVersion: 1,
    sources: [],
    items: [],
    limitations: [...limitations],
  }
  const index = new Map<string, Discovery>()
  const sourcesById = new Map(sources.map((source) => [source.id, source]))
  if (sourcesById.size !== sources.length) throw new Error('Inventory source IDs must be unique.')
  for (const id of [...sourcesById.keys()].sort()) {
    const source = sourcesById.get(id)
    if (!source) continue
    const contentSha256 = digest(source.content)
    const profile = sourceProfile(source)
    const fingerprint = [source.kind, profile, contentSha256].join(':')
    const discovery = index.get(fingerprint) ?? inspect(source, profile)
    index.set(fingerprint, discovery)
    report.sources.push(summarize(source, contentSha256, discovery))
    report.items.push(
      ...discovery.items.slice(0, maxItems).map((item) => ({ ...item, sourceId: id })),
    )
  }
  return report
}
