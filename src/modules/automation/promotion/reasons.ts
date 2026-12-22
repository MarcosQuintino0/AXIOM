import { compareText } from '../../product-map/engine/delivery.js'

type Owner = 'planner' | 'author' | 'reviewer' | 'executor' | 'qa-owner'
type Level = 'hold' | 'review'

function rule(level: Level, owner: Owner, action: string) {
  return { level, owner, action }
}

// The declaration order is the order in which reasons are reported.
const rules = {
  'plan-missing': rule('hold', 'planner', 'Provide the plan fixed before generation with --plan.'),
  'plan-mismatch': rule('hold', 'planner', 'Align the gate scope with the pre-generation plan.'),
  'proof-kind-missing': rule('review', 'planner', 'Declare the expected proof kind in the plan.'),
  'data-unclassified': rule('hold', 'author', 'Declare dataMode as read or write.'),
  'control-not-pinned': rule('hold', 'qa-owner', 'Pin controlToken from automation identity.'),
  'review-missing': rule('hold', 'reviewer', 'Provide the review file declared by the scope.'),
  'normalized-evidence': rule('hold', 'reviewer', 'Declare a reviewed contrast in the scope.'),
  'missing-reviewed-contrast': rule(
    'review',
    'reviewer',
    'Review a fresh contrast for every mandatory attempt.',
  ),
  'contrast-refused': rule('hold', 'reviewer', 'Correct the refused contrast and review it again.'),
  'contrast-outside-scope': rule(
    'hold',
    'planner',
    'Add the contrast to the plan and scope, or split catalog, plan, scope and review together.',
  ),
  'inventory-incomplete': rule('hold', 'author', 'Resolve the incomplete or changed inventory.'),
  'product-failed': rule('hold', 'qa-owner', 'Triage the product failure before promoting.'),
  'delivery-not-passed': rule('hold', 'executor', 'Run every mandatory attempt on this delivery.'),
  'high-risk-omitted': rule('hold', 'planner', 'Add the omitted high-risk criteria to the scope.'),
  'gate-split-required': rule('hold', 'planner', 'Split the gate inputs by layer.'),
  'cleanup-missing': rule('hold', 'executor', 'Provide cleanup receipts with --cleanup.'),
  'cleanup-refused': rule('hold', 'executor', 'Repair the cleanup receipts and their index.'),
  'cleanup-unverified': rule(
    'review',
    'reviewer',
    'Review the missing contrasts, then check the receipts again.',
  ),
  'web-cleanup-review': rule('review', 'qa-owner', 'Confirm the web write cleanup manually.'),
  'proof-insufficient': rule('hold', 'author', 'Assert the stored state required by the plan.'),
  'proof-mismatch': rule('hold', 'author', 'Make the observed proof match the planned kind.'),
  'write-declared-as-read': rule('hold', 'author', 'Declare the writing journey as a write.'),
  'unsupported-proof': rule('review', 'qa-owner', 'Review this proof kind by hand.'),
  'manual-review': rule('review', 'qa-owner', 'Record the manual verification separately.'),
}

/** Stable identifier of one cause that keeps a suite from being ready. */
export type ReasonCode = keyof typeof rules

function isReasonCode(value: string): value is ReasonCode {
  return Object.hasOwn(rules, value)
}

interface Cause {
  code: ReasonCode
  detail: string | undefined
  ids: Set<string>
}

/** Gather causes by code and detail, then project them in a deterministic order. */
export function reasonLog(order: readonly string[]) {
  const found = new Map<string, Cause>()
  const add = (code: ReasonCode, ids: readonly string[], detail?: string) => {
    const key = JSON.stringify([code, detail])
    const cause = found.get(key) ?? { code, detail, ids: new Set<string>() }
    for (const id of ids) cause.ids.add(id)
    found.set(key, cause)
  }
  return { add, report: () => report([...found.values()], order) }
}

function position(order: readonly string[], id: string) {
  const index = order.indexOf(id)
  return index < 0 ? order.length : index
}

function report(found: Cause[], order: readonly string[]) {
  const codes = Object.keys(rules).filter(isReasonCode)
  return found
    .toSorted(
      (first, second) =>
        codes.indexOf(first.code) - codes.indexOf(second.code) ||
        compareText(first.detail ?? '', second.detail ?? ''),
    )
    .map(({ code, detail, ids }) => ({
      code,
      ids: [...ids].toSorted(
        (first, second) =>
          position(order, first) - position(order, second) || compareText(first, second),
      ),
      owner: rules[code].owner,
      action: rules[code].action,
      ...(detail && { detail }),
    }))
}

/** A blocking cause prevails over one that only asks for human review. */
export function verdict(codes: readonly ReasonCode[]) {
  if (codes.some((code) => rules[code].level === 'hold')) return 'hold'
  return codes.length ? 'review' : 'ready'
}
