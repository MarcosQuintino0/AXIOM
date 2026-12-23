import { digest } from '../../../../core/shared/hash.js'
import { publishMap } from '../../../product-map/files.js'
import { reportProofs } from '../compare/index.js'
import { summarizeComparisons } from '../comparisons/index.js'
import { assessEfficacy } from '../efficacy/index.js'
import { planImpact } from '../impact/index.js'
import type { MaintenanceContext } from '../model.js'
import { discoverFor } from '../risks/union.js'
import { summarizeTasks } from '../tasks/index.js'
import { buildApiMap, serializeApiMap } from './build.js'
import { renderApiMap } from './render.js'

/**
 * Compose the maintenance reports into `mapa-api.json` and `mapa-api.html` in a new snapshot
 * under `.qa/`. Nothing is executed and the suite is never written.
 */
export async function publishApiMap(context: MaintenanceContext, grants: string[]) {
  const discovery = await discoverFor(context, grants)
  const impact = await planImpact(context)
  const map = buildApiMap(context, {
    discovery,
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact,
    comparisons: summarizeComparisons(context),
    tasks: summarizeTasks(context, impact),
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
