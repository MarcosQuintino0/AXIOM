import { recoverRouteStore } from '../../../context/knowledge/routes.js'
import { requireThat as check } from '../../../core/shared/assertions.js'
import { lookupIndex, type LookupResult } from './lookup.js'
import { readManifest, readRoutingScope } from './manifest.js'
import { rebuildIndex, type RebuildResult } from './rebuild.js'

export type { LookupResult } from './lookup.js'
export type { RebuildResult } from './rebuild.js'

/** Consistency was checked after a writable open, not proof of a specific interrupted write. */
export interface RecoveryResult {
  schema: 1
  status: 'verified'
}
/** Check an authorized product store, letting SQLite finish journal recovery. */
export function routingCommand(
  root: string,
  mode: 'index-recover',
  args: string[],
): Promise<RecoveryResult>
/** Rebuild the private routing index of the declared catalogs. */
export function routingCommand(
  root: string,
  mode: 'index-rebuild',
  args: string[],
): Promise<RebuildResult>
/** Route one criterion request and answer it from live evidence without writing anything. */
export function routingCommand(root: string, mode: 'lookup', args: string[]): Promise<LookupResult>
/** Dispatch either routing mode from untyped CLI arguments. */
export function routingCommand(
  root: string,
  mode: 'index-rebuild' | 'lookup' | 'index-recover',
  args: string[],
): Promise<RebuildResult | LookupResult | RecoveryResult>
export async function routingCommand(
  root: string,
  mode: 'index-rebuild' | 'lookup' | 'index-recover',
  args: string[],
): Promise<RebuildResult | LookupResult | RecoveryResult> {
  if (mode === 'index-recover') {
    const [file, ...rest] = args
    check(file && rest.length === 0, 'Expected product-map index-recover MANIFEST.json')
    const manifest = await readManifest(root, file, 'recover')
    recoverRouteStore(root, readRoutingScope(root, manifest))
    return { schema: 1, status: 'verified' }
  }
  if (mode === 'index-rebuild') {
    const [manifest, ...extra] = args
    check(
      manifest !== undefined && extra.length === 0,
      'Expected product-map index-rebuild MANIFEST.json',
    )
    return rebuildIndex(root, manifest)
  }
  const [manifest, request, ...grants] = args
  check(
    manifest !== undefined && request !== undefined,
    'Expected product-map lookup MANIFEST.json REQUEST.json [alias=directory ...]',
  )
  return lookupIndex(root, manifest, request, grants)
}
