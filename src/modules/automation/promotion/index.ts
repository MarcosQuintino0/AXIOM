import { assessDelivery } from '../review.js'
import { assessCleanup } from './cleanup.js'
import { type Contrasts, freshContrasts } from './contrast.js'
import {
  assessPlan,
  observedProof,
  type Plan,
  reportGateSplit,
  reportPlan,
  reportRequirement,
} from './criteria.js'
import { type Inputs, readInputs } from './inputs.js'
import { reasonLog, verdict } from './reasons.js'

type Log = ReturnType<typeof reasonLog>
type Add = Log['add']
type Decision = ReturnType<typeof assessDelivery>

function productStatus(results: Decision['results'], complete: boolean) {
  if (results.some(({ status }) => status === 'failed' || status === 'unstable')) return 'failed'
  return complete && results.every(({ status }) => status === 'passed') ? 'passed' : 'incomplete'
}

function reportDelivery(decision: Decision, add: Add) {
  for (const { id, status } of decision.results) {
    if (status === 'failed' || status === 'unstable') add('product-failed', [id])
    else if (status !== 'passed') add('delivery-not-passed', [id], status)
  }
  if (decision.omitted.length) add('high-risk-omitted', decision.omitted)
}

function reportEvidence({ scope }: Inputs, contrasts: Contrasts, ids: string[], add: Add) {
  if (!scope.controlToken) add('control-not-pinned', ids)
  if (!scope.review) add('normalized-evidence', ids)
  if (contrasts.reviewAbsent) add('review-missing', ids)
  for (const { binding, detail } of contrasts.refused) {
    const affected = scope.required.filter((row) => row.binding === binding).map((row) => row.id)
    // Without a criterion of this scope to point at, the binding identifies the link to correct.
    add('contrast-refused', affected, affected.length ? detail : binding + ': ' + detail)
  }
}

// An accepted contrast that no mandatory row asks about would otherwise never be assessed.
function reportOutsideScope({ scope, resolved }: Inputs, contrasts: Contrasts, add: Add) {
  for (const { binding, testRevision, run } of contrasts.outside) {
    const criterion = resolved.input.bindings.find((item) => item.id === binding)?.criterion
    const affected = scope.required.filter((row) => row.id === criterion).map((row) => row.id)
    const detail = scope.required.some((row) => row.binding === binding)
      ? `accepted attempt outside the gate scope (testRevision ${testRevision}, run ${run})`
      : 'accepted contrast outside the gate scope'
    add('contrast-outside-scope', affected, binding + ': ' + detail)
  }
}

function inventoryOf({ resolved }: Inputs) {
  return { ...resolved.scope, withheld: resolved.withheld, changed: resolved.changes.length }
}

function criteria(
  { scope }: Inputs,
  plan: Plan,
  contrasts: Contrasts,
  reasons: ReturnType<Log['report']>,
) {
  return plan.rows.map(({ id, layer, binding }) => {
    const codes = reasons.filter((reason) => reason.ids.includes(id)).map((reason) => reason.code)
    const required = scope.required.find((row) => row.id === id)
    const planned = plan.planned.get(id)?.proof
    return {
      id,
      layer,
      ...(binding && { binding }),
      status: verdict(codes),
      proof: {
        planned: planned ?? null,
        observed: required ? observedProof(required, planned, contrasts) : null,
      },
      reasons: [...new Set(codes)],
    }
  })
}

/**
 * Observation-only opinion on whether generated suites could be promoted. It recalculates the
 * reviewed contrasts, never records human acceptance and leaves the release gates unchanged.
 * Malformed inputs throw, while absent or refused evidence becomes a reason per criterion.
 */
export async function promotionCommand(root: string, args: string[]) {
  const inputs = await readInputs(root, args)
  const { scope, resolved } = inputs
  const plan = assessPlan(inputs.plan, scope)
  const ids = plan.rows.map((row) => row.id)
  const log = reasonLog(ids)
  const inventory = inventoryOf(inputs)
  const usable = Object.values(inventory).every((count) => count === 0)
  if (!usable) log.add('inventory-incomplete', ids)
  const contrasts = await freshContrasts(root, resolved.input, scope, usable)
  const observations = [...resolved.input.observations, ...contrasts.imported]
  const decision = assessDelivery({ ...resolved.input, observations }, inputs.manifest)
  reportPlan(plan, inputs.plan !== undefined, log.add)
  reportEvidence(inputs, contrasts, ids, log.add)
  reportOutsideScope(inputs, contrasts, log.add)
  reportDelivery(decision, log.add)
  reportGateSplit(scope, log.add)
  for (const row of scope.required) reportRequirement(row, plan, contrasts, log.add)
  const cleanup = await assessCleanup(root, inputs, contrasts, log.add)
  const reasons = log.report()
  const complete = !plan.coveragePlan?.missing.length && !decision.omitted.length
  return {
    schemaVersion: 1,
    mode: 'observation',
    decision: verdict(reasons.map((reason) => reason.code)),
    humanAcceptance: 'not-recorded',
    delivery: decision.delivery,
    ...(inputs.plan && { planHash: inputs.plan.hash }),
    product: {
      status: productStatus(decision.results, complete),
      results: decision.results.map(({ id, status }) => ({ id, status })),
    },
    coveragePlan: plan.coveragePlan,
    cleanup,
    inventory,
    criteria: criteria(inputs, plan, contrasts, reasons),
    reasons,
  }
}
