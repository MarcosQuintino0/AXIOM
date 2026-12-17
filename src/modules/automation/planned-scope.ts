import { requireThat as check } from '../../core/shared/assertions.js'
import { sameDelivery } from '../product-map/engine/delivery.js'
import {
  choice,
  entries,
  fields,
  label,
  parseDelivery,
  runLabel,
  unique,
} from '../product-map/validation.js'
import { dataMode, type parseScope } from './review.js'

type Scope = ReturnType<typeof parseScope>

function parsePlannedCriterion(value: unknown) {
  const {
    id,
    revision,
    layer,
    runs,
    dataMode: mode,
  } = fields(value, 'id revision layer runs dataMode')
  const parsedRuns = entries(runs, runLabel)
  const runSet = new Set<string | undefined>(parsedRuns)
  check(
    runSet.size > 0 && runSet.size === parsedRuns.length && !runSet.has(undefined),
    'Expected unique planned runs',
  )
  return {
    id: label(id),
    revision: label(revision),
    layer: choice(layer, ['frontend', 'backend']),
    dataMode: dataMode(mode),
    runs: runSet,
  }
}

function matchesCriterion(
  planned: ReturnType<typeof parsePlannedCriterion>,
  required: Scope['required'][number],
) {
  if (
    planned.dataMode !== required.dataMode ||
    planned.revision !== required.revision ||
    planned.layer !== required.layer ||
    planned.runs.size !== required.runs.length
  )
    return false
  for (const run of required.runs) if (!planned.runs.has(run)) return false
  return true
}

/** Validate an independent plan and report criterion differences in their source order. */
export function assessPlannedScope(manifest: unknown, scope: Scope) {
  const raw = fields(manifest, 'schema delivery planned')
  check(raw.schema === 1, 'Expected planned scope schema 1')
  check(
    sameDelivery(parseDelivery(raw.delivery), scope.delivery),
    'Unexpected delivery for planned scope',
  )
  const planned = entries(raw.planned, parsePlannedCriterion)
  check(planned.length > 0, 'A delivery requires at least one planned criterion')
  const plannedIds = unique(planned, 'planned criterion')
  const requiredById = new Map(scope.required.map((item) => [item.id, item]))
  const missing: string[] = []
  const changed: string[] = []
  for (const item of planned) {
    const required = requiredById.get(item.id)
    if (!required) missing.push(item.id)
    else if (!matchesCriterion(item, required)) changed.push(item.id)
  }
  const unexpected = scope.required
    .filter((item) => !plannedIds.has(item.id))
    .map((item) => item.id)
  return {
    matched: missing.length === 0 && unexpected.length === 0 && changed.length === 0,
    planned: planned.length,
    required: scope.required.length,
    missing,
    unexpected,
    changed,
  }
}
