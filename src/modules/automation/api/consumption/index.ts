import { requireThat as check } from '../../../../core/shared/assertions.js'
import { readMapJson } from '../../../product-map/files.js'
import { strictJson } from '../../json.js'
import { type Consumption, parseConsumption, type Receipt } from './input.js'
import { divideAmount, formatAmount } from './money.js'
import { elapsedOf, totalsOf } from './totals.js'

export { parseConsumption }

const usage = 'Expected automation api consumption FILE.json'

function group(receipts: Receipt[], keys: (receipt: Receipt) => string[]) {
  const groups = new Map<string, Receipt[]>()
  for (const receipt of receipts)
    for (const key of keys(receipt)) {
      const members = groups.get(key) ?? []
      members.push(receipt)
      groups.set(key, members)
    }
  return [...groups].sort(([left], [right]) => (left < right ? -1 : 1))
}

function breakdown(receipts: Receipt[], key: (receipt: Receipt) => string) {
  return group(receipts, (receipt) => [key(receipt)]).map(([name, members]) => ({
    key: name,
    ...totalsOf(members),
  }))
}

function byModel(receipts: Receipt[]) {
  // A space cannot appear in an identifier, so the combined key stays unambiguous.
  return group(receipts, ({ model, effort }) => [(model ?? '') + ' ' + (effort ?? '')]).map(
    ([, members]) => ({
      model: members[0]?.model ?? null,
      effort: members[0]?.effort ?? null,
      ...totalsOf(members),
    }),
  )
}

/** Each receipt lands in exactly one bucket, so shared work is never counted twice. */
function attribution(receipts: Receipt[]) {
  const single = receipts.filter(({ criteria }) => criteria.length === 1)
  return {
    criteria: breakdown(single, ({ criteria }) => criteria.join('')),
    shared: totalsOf(receipts.filter(({ criteria }) => criteria.length > 1)),
    unattributed: totalsOf(receipts.filter(({ criteria }) => !criteria.length)),
  }
}

type Reason =
  | 'proofs_not_declared'
  | 'no_accepted_proofs'
  | 'expected_receipts_missing'
  | 'cost_incomplete'
  | 'multiple_currencies'

function refusal(input: Consumption, gap: boolean): Reason | undefined {
  if (!input.acceptedProofs) return 'proofs_not_declared'
  if (!input.acceptedProofs.length) return 'no_accepted_proofs'
  if (gap) return 'expected_receipts_missing'
  const { receipts } = input
  if (!receipts.length || receipts.some(({ cost }) => !cost)) return 'cost_incomplete'
  const currencies = new Set(receipts.map(({ cost }) => cost?.currency))
  return currencies.size > 1 ? 'multiple_currencies' : undefined
}

/** Failures, corrections and unattributed work all stay in the numerator. */
function costPerProof(input: Consumption, gap: boolean) {
  const reason = refusal(input, gap)
  if (reason) return { value: null, reason }
  const costs = input.receipts.flatMap(({ cost }) => cost ?? [])
  const numerator = costs.reduce((total, item) => total + item.units, 0n)
  const proofs = input.acceptedProofs?.length ?? 0
  return {
    value: {
      currency: costs[0]?.currency ?? '',
      amount: formatAmount(divideAmount(numerator, proofs)),
      includesEstimated: costs.some((item) => item.origin === 'estimated'),
      numerator: formatAmount(numerator),
      acceptedProofs: proofs,
    },
    reason: null,
  }
}

function missingExpected({ expected, receipts }: Consumption) {
  const stages = new Set(receipts.map(({ stage }) => stage))
  const agents = new Set(receipts.map(({ agent }) => agent))
  return {
    stages: expected.stages.filter((item) => !stages.has(item)),
    agents: expected.agents.filter((item) => !agents.has(item)),
  }
}

/** Add up the receipts of one round. Deterministic: input order does not change the figures. */
export function assessConsumption(value: unknown) {
  const input = parseConsumption(value)
  const { receipts } = input
  const missing = missingExpected(input)
  const gap = missing.stages.length > 0 || missing.agents.length > 0
  const totals = totalsOf(receipts, gap)
  return {
    schemaVersion: 1 as const,
    kind: 'automation-consumption' as const,
    receipts: receipts.length,
    deduplicated: input.deduplicated,
    complete:
      totals.tokens.total.total !== null &&
      totals.durationMs.total !== null &&
      receipts.length > 0 &&
      !gap &&
      totals.cost.missing === 0,
    missing,
    totals,
    elapsed: elapsedOf(receipts, gap),
    byStage: breakdown(receipts, ({ stage }) => stage),
    byAgent: breakdown(receipts, ({ agent }) => agent),
    byKind: breakdown(receipts, ({ kind }) => kind),
    byOutcome: breakdown(receipts, ({ outcome }) => outcome),
    byAttempt: breakdown(receipts, ({ attempt }) => String(attempt).padStart(7, '0')).map(
      (item) => ({ ...item, key: String(Number(item.key)) }),
    ),
    byModel: byModel(receipts),
    attribution: attribution(receipts),
    costPerAcceptedProof: costPerProof(input, gap),
  }
}

/** Read one local consumption file below the root and summarize it. */
export async function consumptionCommand(root: string, args: string[]) {
  const [file] = args
  check(args.length === 1 && file, usage)
  return assessConsumption(await readMapJson(root, file, strictJson))
}
