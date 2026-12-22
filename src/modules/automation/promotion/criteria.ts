import { sameDelivery } from '../../product-map/engine/delivery.js'
import { assessPlannedScope, parsePlan, type ProofKind } from '../planned-scope.js'
import type { parseScope } from '../review.js'
import type { Contrasts } from './contrast.js'
import type { Inputs } from './inputs.js'
import type { reasonLog } from './reasons.js'

type Scope = ReturnType<typeof parseScope>
type Requirement = Scope['required'][number]
type Add = ReturnType<typeof reasonLog>['add']

/** Compare the optional plan with the gate scope and list every criterion either one names. */
export function assessPlan(plan: Inputs['plan'], scope: Scope) {
  const parsed = plan ? parsePlan(plan.data) : undefined
  const aligned = parsed !== undefined && sameDelivery(parsed.delivery, scope.delivery)
  const coveragePlan = plan && aligned ? assessPlannedScope(plan.data, scope) : null
  const planned = new Map((aligned ? parsed.planned : []).map((item) => [item.id, item]))
  const required = new Set(scope.required.map((item) => item.id))
  const omitted = [...planned.values()].filter((item) => !required.has(item.id))
  return {
    coveragePlan,
    foreign: parsed !== undefined && !aligned,
    planned,
    rows: [
      ...scope.required.map(({ id, layer, binding }) => ({ id, layer, binding })),
      ...omitted.map(({ id, layer }) => ({ id, layer, binding: undefined })),
    ],
  }
}

/** The plan projected against the gate scope. */
export type Plan = ReturnType<typeof assessPlan>

/** Report an absent, foreign or different plan. */
export function reportPlan(plan: Plan, present: boolean, add: Add) {
  const ids = plan.rows.map((row) => row.id)
  if (!present) add('plan-missing', ids)
  if (plan.foreign) add('plan-mismatch', ids, 'delivery')
  for (const detail of ['missing', 'changed', 'unexpected'] as const) {
    const differences = plan.coveragePlan?.[detail]
    if (differences?.length) add('plan-mismatch', differences, detail)
  }
}

/** No gate takes this mix: `gate` refuses writes and `api gate` refuses frontend criteria. */
export function reportGateSplit({ required }: Scope, add: Add) {
  const web = required.filter((row) => row.layer === 'frontend')
  const writes = required.filter((row) => row.layer === 'backend' && row.dataMode === 'write')
  if (web.length && writes.length)
    add(
      'gate-split-required',
      [...web, ...writes].map((row) => row.id),
    )
}

/** The proof kind every attempt reached, preferring to expose one that differs from the plan. */
export function observedProof(
  row: Requirement,
  planned: ProofKind | undefined,
  contrasts: Contrasts,
) {
  const kinds = contrasts.observed(row)
  if (kinds.some((kind) => kind === undefined)) return null
  return kinds.find((kind) => kind !== planned) ?? kinds[0] ?? null
}

function reportProofKind(
  id: string,
  planned: ProofKind | undefined,
  observed: ProofKind | null,
  add: Add,
) {
  if (planned === undefined) add('proof-kind-missing', [id])
  else if (planned === 'manual') add('manual-review', [id])
  else if (planned === 'sequence' || planned === 'repetition' || planned === 'concurrency')
    add('unsupported-proof', [id], planned)
  else if (observed === null || observed === planned) return
  else if (planned === 'persistence' && observed === 'response') add('proof-insufficient', [id])
  else add('proof-mismatch', [id])
}

/** Check the data mode, the fresh contrast and the proof kind of one mandatory criterion. */
export function reportRequirement(row: Requirement, plan: Plan, contrasts: Contrasts, add: Add) {
  const expected = plan.planned.get(row.id)
  const refused = contrasts.refused.some((item) => item.binding === row.binding)
  if (!contrasts.covers(row) && !refused) add('missing-reviewed-contrast', [row.id])
  if (row.dataMode === undefined) add('data-unclassified', [row.id])
  if (row.dataMode === 'read' && contrasts.observed(row).includes('persistence'))
    add('write-declared-as-read', [row.id])
  if (expected?.layer === row.layer)
    reportProofKind(row.id, expected.proof, observedProof(row, expected.proof, contrasts), add)
}
