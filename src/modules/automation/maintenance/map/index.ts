import { digest } from '../../../../core/shared/hash.js'
import { publishMap } from '../../../product-map/files.js'
import { discoverApi } from '../../api/discovery.js'
import { reportProofs } from '../compare/index.js'
import { assessEfficacy } from '../efficacy/index.js'
import { planImpact } from '../impact/index.js'
import type { MaintenanceContext } from '../model.js'
import { buildApiMap, serializeApiMap } from './build.js'
import { renderApiMap } from './render.js'

async function discover(context: MaintenanceContext, grants: string[]) {
  const { inventory, catalog } = context.request
  if (!inventory) return null
  const args = [inventory, ...(catalog ? ['--catalog', catalog] : []), ...grants]
  return discoverApi(context.root, args)
}

/**
 * Compose the maintenance reports into `mapa-api.json` and `mapa-api.html` in a new snapshot
 * under `.qa/`. Nothing is executed and the suite is never written.
 */
export async function publishApiMap(context: MaintenanceContext, grants: string[]) {
  const map = buildApiMap(context, {
    discovery: await discover(context, grants),
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact: await planImpact(context),
  })
  const json = serializeApiMap(map)
  const files = { 'mapa-api.json': json, 'mapa-api.html': renderApiMap(map) }
  const identity = { kind: map.kind, project: map.project, delivery: map.delivery }
  return {
    ...publishMap(context.root, identity, files),
    fingerprint: digest(json),
    status: map.status,
    summary: map.summary,
  }
}
