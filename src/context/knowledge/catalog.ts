import { requireThat as check } from '../../core/shared/assertions.js'
import { safeRelative } from '../safety.js'
import type { KnowledgeScope } from './types.js'
import { day, identifier, object, text, versionLabel } from './validation.js'

const formats = [
  'document',
  'rule',
  'release',
  'code',
  'test',
  'commit',
  'ticket',
  'evidence',
  'stored',
] as const

function source(input: unknown) {
  const row = object(input, ['id', 'component', 'revision', 'kind', 'path', 'validFrom', 'validTo'])
  const { id, component, revision } = row
  check(identifier(id), 'Invalid source')
  const kind = formats.find((value) => value === row.kind)
  check(kind, 'Invalid source kind')
  if (kind === 'stored') {
    check(Object.keys(row).length === 2, 'Stored sources accept only id and kind')
    return { id, kind } as const
  }
  check(identifier(component) && identifier(revision), 'Invalid component or revision')
  const path = safeRelative(row.path)
  check(path && path.startsWith('inputs/') && path === row.path, 'Expected a file under inputs/')
  const validFrom = row.validFrom === undefined ? undefined : day(row.validFrom)
  const validTo = row.validTo === undefined ? undefined : day(row.validTo)
  check(!validFrom || !validTo || validFrom <= validTo, 'Inverted source interval')
  return {
    id,
    component,
    revision,
    kind,
    path,
    ...(validFrom && { validFrom }),
    ...(validTo && { validTo }),
  }
}

export type CatalogSource = ReturnType<typeof source>

function product(input: unknown) {
  const raw = object(input, ['organization', 'product', 'name', 'version', 'sources'])
  const { organization, product, sources } = raw
  check(identifier(organization) && identifier(product), 'Invalid catalog identity')
  check(
    Array.isArray(sources) && sources.length > 0 && sources.length <= 80,
    'Expected 1 to 80 sources',
  )
  const entries = Array.from(sources, source)
  const components = new Map<string, string>()
  const ids = new Set<string>()
  for (const entry of entries) {
    check(!ids.has(entry.id), 'Duplicate catalog source')
    ids.add(entry.id)
    if (entry.kind === 'stored') continue
    const prior = components.get(entry.component)
    check(!prior || prior === entry.revision, 'Ambiguous component revision')
    components.set(entry.component, entry.revision)
  }
  return {
    organization,
    product,
    version: versionLabel(raw.version),
    name: text(raw.name, 160),
    entries,
  }
}

/** A catalog describes possible inputs. Only the mission can authorize reading them. */
export function selectProduct(scope: KnowledgeScope, input: unknown) {
  const { products } = object(input, ['products'])
  check(Array.isArray(products) && products.length <= 200, 'Expected a bounded catalog')
  const catalog = Array.from(products, product)
  const keys = new Set<string>()
  const paths = new Set<string>()
  for (const row of catalog) {
    const key = JSON.stringify([row.organization, row.product, row.version])
    check(!keys.has(key), 'Ambiguous catalog identity')
    keys.add(key)
    for (const entry of row.entries) {
      if (entry.kind === 'stored') continue
      const path = entry.path.normalize('NFC').toLowerCase()
      check(!paths.has(path), 'Ambiguous source path')
      paths.add(path)
    }
  }
  const match = catalog.find(
    (row) =>
      row.organization === scope.organization &&
      row.product === scope.product &&
      row.version === scope.version,
  )
  check(match, 'Unknown product or version')
  const selected = match.entries.filter((entry) => scope.sources.includes(entry.id))
  const sources = selected.map((entry) => entry.id).sort()
  const excluded = scope.sources.filter((id) => !sources.includes(id))
  return { name: match.name, scope: { ...scope, sources }, selected, excluded }
}
