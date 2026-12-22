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

const proofKinds = [
  'response',
  'persistence',
  'screen',
  'sequence',
  'repetition',
  'concurrency',
  'manual',
] as const

/** Kind of evidence an independent plan expects for one criterion. */
export type ProofKind = (typeof proofKinds)[number]

function parseProof(value: unknown, layer: 'frontend' | 'backend') {
  if (value === undefined) return undefined
  const proof = choice(value, proofKinds)
  check(proof !== 'screen' || layer === 'frontend', 'Screen proof requires the frontend layer')
  check(
    (proof !== 'response' && proof !== 'persistence') || layer === 'backend',
    'Response and persistence proofs require the backend layer',
  )
  return proof
}

function parsePlannedCriterion(value: unknown) {
  const {
    id,
    revision,
    layer,
    runs,
    dataMode: mode,
    proof,
  } = fields(value, 'id revision layer runs dataMode proof')
  const parsedRuns = entries(runs, runLabel)
  const runSet = new Set<string | undefined>(parsedRuns)
  check(
    runSet.size > 0 && runSet.size === parsedRuns.length && !runSet.has(undefined),
    'Expected unique planned runs',
  )
  const parsedLayer = choice(layer, ['frontend', 'backend'])
  return {
    id: label(id),
    revision: label(revision),
    layer: parsedLayer,
    proof: parseProof(proof, parsedLayer),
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

/** Validate the shape of an independent plan, requiring one delivery only when a scope is given. */
export function parsePlan(manifest: unknown, scope?: Scope) {
  const raw = fields(manifest, 'schema delivery planned')
  check(raw.schema === 1, 'Expected planned scope schema 1')
  const delivery = parseDelivery(raw.delivery)
  check(!scope || sameDelivery(delivery, scope.delivery), 'Unexpected delivery for planned scope')
  const planned = entries(raw.planned, parsePlannedCriterion)
  check(planned.length > 0, 'A delivery requires at least one planned criterion')
  unique(planned, 'planned criterion')
  return { delivery, planned }
}

/** Validate an independent plan and report criterion differences in their source order. */
export function assessPlannedScope(manifest: unknown, scope: Scope) {
  const { planned } = parsePlan(manifest, scope)
  const plannedIds = new Set(planned.map((item) => item.id))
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
