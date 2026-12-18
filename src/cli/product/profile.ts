import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { readKnowledgeScope, readLocal } from '../../context/knowledge/paths.js'
import { identifier, identifiers, object } from '../../context/knowledge/validation.js'
import { safeRelative } from '../../context/safety.js'
import { checkOutput } from '../../core/persistence/artifacts.js'
import { loadMission } from '../../core/session/mission.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import type { ProductProfile, ResolvedProduct } from '../../modules/product/types.js'
import { sameDelivery } from '../../modules/product-map/engine/delivery.js'
import { parseDelivery } from '../../modules/product-map/validation.js'

const profileKeys = ['id', 'workspace', 'delivery', 'access', 'integrations']
const maxProfiles = 1000

function absolute(value: unknown) {
  check(
    typeof value === 'string' && isAbsolute(value) && resolve(value) === value.replaceAll('/', sep),
    'Expected a normalized absolute path',
  )
  return resolve(value)
}

function parseProfile(value: unknown): ProductProfile {
  const raw = object(value, profileKeys)
  check(
    profileKeys.every((key) => key in raw),
    'Incomplete product profile',
  )
  const { id, access } = raw
  check(identifier(id) && safeRelative(id) === id, 'Invalid product profile ID')
  check(access === 'read' || access === 'record', 'Invalid product profile access')
  return {
    id,
    workspace: absolute(raw.workspace),
    delivery: parseDelivery(raw.delivery),
    access,
    integrations: identifiers(raw.integrations),
  }
}

function parseRegistry(registry: string): ProductProfile[] {
  const file = absolute(registry)
  const raw = object(readLocal(dirname(file), basename(file)), ['schema', 'products'])
  const products: unknown = raw.products
  check(raw.schema === 1, 'Expected product registry schema 1')
  check(
    Array.isArray(products) && products.length <= maxProfiles,
    'Expected a bounded product list',
  )
  const list: unknown[] = products
  const profiles = list.map(parseProfile)
  check(
    new Set(profiles.map((profile) => profile.id)).size === profiles.length,
    'Duplicate product profile ID',
  )
  return profiles
}

function contains(parent: string, child: string) {
  const path = relative(parent, child)
  return path === '' || (!isAbsolute(path) && path.split(sep)[0] !== '..')
}

function realWorkspace(path: string, here: string) {
  const entry = lstatSync(path, { throwIfNoEntry: false })
  if (!entry) return undefined
  const real = realpathSync(path)
  if (!contains(real, here)) return undefined
  check(entry.isDirectory(), 'Product workspaces must be real directories, not links')
  return real
}

/** Raised when several profiles contain the folder. Still a failure for every caller. */
export class AmbiguousProduct extends Error {
  constructor() {
    super('Ambiguous product profile for this folder')
    this.name = 'AmbiguousProduct'
  }
}

function select(cwd: string, profiles: ProductProfile[]) {
  const here = realpathSync(cwd)
  const matches = profiles.filter((profile) => {
    return realWorkspace(profile.workspace, here) !== undefined
  })
  if (matches.length > 1) throw new AmbiguousProduct()
  return matches[0]
}

/** Reuse one profile for distinct sessions without inheriting a parent mission's grant. */
function missionRoot(workspace: string, cwd: string) {
  const here = realpathSync(cwd)
  const root = realpathSync(workspace)
  const parts = relative(root, here).split(sep).filter(Boolean)
  let candidate = root
  let selected = root
  for (const part of parts) {
    candidate = join(candidate, part)
    if (!existsSync(join(candidate, 'mission.json'))) continue
    check(dirname(candidate) === join(root, 'missions'), 'Nested mission requires its own profile')
    selected = candidate
  }
  check(parts[0] !== 'missions' || selected !== root, 'Missing mission in product workspace')
  return selected
}

function readMission({ workspace, delivery }: ProductProfile) {
  const file = join(workspace, 'mission.json')
  check(existsSync(file), 'Missing mission.json in the product workspace')
  checkOutput(file)
  const { mission } = loadMission(file)
  check(mission.authorized === true, 'Only authorized missions can open product knowledge')
  check(mission.blind === false, 'Blind or unspecified missions cannot use product knowledge')
  check(
    mission.environment === 'lab' && delivery.environment === mission.environment,
    'Product missions must run in the lab environment',
  )
  check(
    mission.mapDelivery !== undefined && sameDelivery(parseDelivery(mission.mapDelivery), delivery),
    'Mission delivery mismatch',
  )
  check(
    (mission.project ?? delivery.product) === delivery.product &&
      mission.version === delivery.version,
    'Mission project or version mismatch',
  )
  return mission
}

function openHome(registry: string, { id, workspace, delivery }: ProductProfile) {
  const products = join(dirname(registry), 'products')
  const home = join(products, id)
  checkOutput(products, true)
  checkOutput(home, true)
  check(existsSync(home), 'Missing private product home')
  const [realHome, realRoot] = [realpathSync(home), realpathSync(workspace)]
  check(
    !contains(realRoot, realHome) && !contains(realHome, realRoot),
    'The product home must stay outside the mission workspace',
  )
  const scope = readKnowledgeScope(home, 'scope.json')
  check(
    scope.organization === delivery.organization &&
      scope.product === delivery.product &&
      scope.version === delivery.version,
    'Knowledge scope does not match the product delivery',
  )
  return { home, scope }
}

/**
 * Select the operator's private product profile for a folder, without writing anything.
 * Returns undefined when no registry is configured or no workspace contains the folder.
 * Fails closed on ambiguity, links, invalid JSON or any mission/scope identity mismatch.
 */
export function resolveProduct(
  cwd: string,
  registry = process.env.QA_PRODUCT_REGISTRY,
): ResolvedProduct | undefined {
  if (registry === undefined || registry === '') return undefined
  const profile = select(cwd, parseRegistry(registry))
  if (!profile) return undefined
  const root = missionRoot(profile.workspace, cwd)
  const mission = readMission({ ...profile, workspace: root })
  const { home, scope } = openHome(registry, profile)
  return { profile, home, root, mission, scope }
}
