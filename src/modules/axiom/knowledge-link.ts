/**
 * Explicit link between a panel product and its private knowledge home. Only the operator writes
 * it, in `knowledge.json` of the AXIOM folder. Nothing here comes from HTTP and nothing is written.
 */
import { lstatSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

import { readKnowledge, readKnowledgeScope } from '../../context/knowledge/index.js'
import { readLocal } from '../../context/knowledge/paths.js'
import { identifier, object } from '../../context/knowledge/validation.js'
import { type KnowledgeModel, projectKnowledge } from './knowledge-rules.js'
import { knowledgeSample } from './knowledge-sample.js'
import type { Product, Repository } from './products.js'
import type { Workspace } from './workspace.js'

export type KnowledgeReading =
  { state: 'ready'; model: KnowledgeModel } | { state: 'unlinked' } | { state: 'failed' }

interface Link {
  id: string
  home: string
  organization: string
  product: string
}

const fileName = 'knowledge.json'
const maxBytes = 64 * 1024
const maxLinks = 200

function demand(condition: unknown): asserts condition {
  if (!condition) throw new Error('Untrusted knowledge link')
}

const fold = (text: string) => (process.platform === 'win32' ? text.toLowerCase() : text)

/** Comparable form of a path, following links when it exists. */
function canonical(path: string) {
  const exists = lstatSync(path, { throwIfNoEntry: false })
  return fold(exists ? realpathSync.native(path) : resolve(path))
}

function contains(parent: string, child: string) {
  const path = relative(parent, child)
  return path === '' || (!isAbsolute(path) && path.split(sep)[0] !== '..')
}

function parseLink(value: unknown): Link {
  const { id, home, organization, product } = object(value, [
    'id',
    'home',
    'organization',
    'product',
  ])
  demand(identifier(id) && identifier(organization) && identifier(product))
  demand(typeof home === 'string' && isAbsolute(home))
  demand(resolve(home) === home.replaceAll('/', sep))
  return { id, home: resolve(home), organization, product }
}

const unique = (values: string[]) => new Set(values).size === values.length

function parseLinks(data: unknown): Link[] {
  const { schema, products } = object(data, ['schema', 'products'])
  demand(schema === 1 && Array.isArray(products) && products.length <= maxLinks)
  const links = Array.from(products, parseLink)
  demand(unique(links.map((link) => link.id)))
  demand(unique(links.map((link) => canonical(link.home))))
  demand(unique(links.map((link) => JSON.stringify([link.organization, link.product]))))
  return links
}

/** Undefined when the operator has not written the file. */
function readLinks(folder: string) {
  const entry = lstatSync(join(folder, fileName), { throwIfNoEntry: false })
  if (!entry) return undefined
  demand(entry.isFile() && entry.size <= maxBytes)
  return parseLinks(readLocal(folder, fileName))
}

/** The home is a real folder that neither holds a registered repository nor lives inside one. */
function checkHome(home: string, repositories: readonly Repository[]) {
  const entry = lstatSync(home)
  demand(entry.isDirectory() && !entry.isSymbolicLink())
  const real = canonical(home)
  for (const { folder } of repositories) {
    if (!folder) continue
    const other = canonical(folder)
    demand(!contains(other, real) && !contains(real, other))
  }
}

function readLinked(
  folder: string,
  registered: Product,
  products: readonly Product[],
): KnowledgeReading {
  const link = readLinks(folder)?.find((entry) => entry.id === registered.id)
  if (!link) return { state: 'unlinked' }
  checkHome(link.home, [
    ...registered.repositories,
    ...products.flatMap((item) => item.repositories),
  ])
  const scope = readKnowledgeScope(link.home, 'scope.json')
  demand(scope.organization === link.organization && scope.product === link.product)
  const view = readKnowledge(link.home, scope)
  return { state: 'ready', model: projectKnowledge(view, scope.sources) }
}

/** Knowledge of the product on screen. A failure never carries a path or the text of an error. */
export function readProductKnowledge(
  { options, product }: Workspace,
  products: readonly Product[] = [],
): KnowledgeReading {
  if (options.demo) return { state: 'ready', model: knowledgeSample() }
  if (!product) return { state: 'unlinked' }
  try {
    return readLinked(options.folder, product, products)
  } catch {
    return { state: 'failed' }
  }
}
