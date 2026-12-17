import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { save } from '../../src/core/persistence/json.js'
import { type CriterionAnswer, criterionWorkspace } from './product-map-criterion.js'
import { contents, delivery, expectedTotal } from './product-map-evidence.js'

/** Any document printed by `product-map index-rebuild` or `product-map lookup`. */
export interface RoutingOutput {
  schema: 1
  status: 'indexed' | 'not-indexed' | 'refresh-required' | 'unavailable' | 'ambiguous' | 'resolved'
  catalogs?: number
  references?: number
  fingerprint?: string
  count?: number
  catalog?: string
  answer?: CriterionAnswer
  omitted?: number
}

/** A catalog declared by the operator in a routing manifest. */
export interface CatalogEntry {
  id: string
  path: string
}

/** Answers that carry no authority and no detail. */
export const notIndexed = { schema: 1, status: 'not-indexed' }
export const refreshRequired = { schema: 1, status: 'refresh-required' }
export const unavailable = { schema: 1, status: 'unavailable' }

/** Raw values that must never appear in an output or in the product store. */
const privateDetails = [expectedTotal, 'helena', 'marina', 'anita', 'grant.json', 'rule.md']

/**
 * Workspace with an approved knowledge store and helpers that publish catalog files,
 * declare routing manifests and run the routing commands through the CLI entry point.
 */
export async function routingWorkspace(t: TestContext) {
  const workspace = await criterionWorkspace(t)
  const { root } = workspace
  /** Write a catalog file below the QA root. Defaults to the current workspace map. */
  const publish = (path: string, map: object = workspace.map) => save(join(root, path), map)
  /** Write one manifest with the given access and catalogs. */
  const manifest = (
    file: string,
    access: string,
    catalogs: CatalogEntry[],
    changes: Record<string, unknown> = {},
  ) =>
    save(join(root, file), {
      schema: 1,
      blind: false,
      access,
      scopeFile: 'grant.json',
      delivery,
      catalogs,
      ...changes,
    })
  /** Declare the same catalogs for rebuilding (`rebuild.json`) and reading (`read.json`). */
  const declare = (catalogs: CatalogEntry[]) => {
    manifest('rebuild.json', 'rebuild', catalogs)
    manifest('read.json', 'read', catalogs)
  }
  const rebuild = (file = 'rebuild.json') =>
    main<RoutingOutput>(root, ['product-map', 'index-rebuild', file])
  /** Write `lookup.json` from the criterion request plus changes and run the lookup. */
  const invokeLookup = (file = 'read.json') =>
    main<RoutingOutput>(root, ['product-map', 'lookup', file, 'lookup.json'])
  const lookup = (changes: Record<string, unknown> = {}, file = 'read.json') => {
    save(join(root, 'lookup.json'), { ...workspace.request, ...changes })
    return invokeLookup(file)
  }
  /** Run the established read-only criterion command against one catalog file. */
  const criterion = (path: string, changes: Record<string, unknown> = {}) => {
    save(join(root, 'request.json'), { ...workspace.request, ...changes })
    return main<CriterionAnswer>(root, ['product-map', 'criterion', path, 'request.json'])
  }
  return { workspace, root, publish, manifest, declare, rebuild, lookup, invokeLookup, criterion }
}

/** A copy of the workspace map whose criteria carry no knowledge reference. */
export function withoutReferences(map: object) {
  return { ...map, knowledge: { scopeFile: 'grant.json', references: [] } }
}

function inStore(root: string, path: unknown) {
  return String(path).startsWith(join(root, '.qa', 'knowledge'))
}

/** Digests of every file outside the private product knowledge store. */
export function outsideStore(root: string) {
  return contents(root).filter(([path]) => !inStore(root, path))
}

/** Digests of the files inside the private product knowledge store. */
export function storeFiles(root: string) {
  return contents(root).filter(([path]) => inStore(root, path))
}

/** Every byte of the product store, decoded leniently so text values can be searched. */
export function storeText(root: string) {
  const directory = join(root, '.qa', 'knowledge')
  return readdirSync(directory)
    .map((name) => readFileSync(join(directory, name)).toString('latin1'))
    .join('\n')
}

/** An output never reveals the QA root, declared paths, reviewers or raw statements. */
export function assertSealed(output: RoutingOutput, root: string, hidden: string[] = []) {
  const text = JSON.stringify(output)
  for (const detail of [...privateDetails, ...hidden, root, root.replaceAll('\\', '\\\\')])
    assert.ok(!text.includes(detail), 'Output leaked ' + detail)
}
