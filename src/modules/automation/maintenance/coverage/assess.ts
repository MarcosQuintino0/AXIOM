import { attemptKey, subjectKey } from '../../diagnostics/identity.js'
import type { MaintenanceContext, ProofState, Requirement } from '../model.js'
import type { ProofReport, ProofView } from '../reports.js'
import { canonical } from '../risks/union.js'
import type { CoverageItem, CoverageLink, CoverageProof, CoverageState } from './model.js'

/** What one plan asks for, before looking at any link. */
export interface Planned extends Omit<CoverageItem, 'state' | 'missing' | 'proofs'> {
  readback?: boolean
  expectedStatus?: number
  definition: string
  /** Set when the plan itself has no answer: no link can turn it into a proof. */
  open: 'conflict' | 'undecided' | null
  requires: string[]
}

interface Lookup {
  requirements: Map<string, Requirement>
  endpoints: Map<string, string>
  proofs: Map<string, ProofView>
  links: Map<string, CoverageLink[]>
  /** Requirements linked to more than one item: which one did the comparison prove? */
  shared: Set<string>
}

const keyOf = ({ kind, id }: Pick<CoverageLink, 'kind' | 'id'>) => kind + ' ' + id

function sharedRequirements(links: CoverageLink[], requirements: Map<string, Requirement>) {
  const groups = Map.groupBy(links, ({ requirement }) => {
    const item = requirements.get(requirement)
    return item
      ? JSON.stringify([item.case, item.criterion, subjectKey(item.subject)])
      : requirement
  })
  return new Set(
    [...groups.values()].flatMap((items) =>
      items.length > 1 ? items.map((item) => item.requirement) : [],
    ),
  )
}

/** Index the declared requirements, the judged proofs and the links once per map. */
export function lookupFor(
  { requirements }: MaintenanceContext,
  { proofs }: ProofReport,
  links: CoverageLink[],
): Lookup {
  const records = new Map(requirements.requirements.map((item) => [item.id, item]))
  return {
    requirements: records,
    endpoints: new Map(requirements.operations.map(({ id, endpoint }) => [id, endpoint])),
    proofs: new Map(proofs.map((proof) => [proof.requirement.id, proof])),
    links: Map.groupBy(links, keyOf),
    shared: sharedRequirements(links, records),
  }
}

/** An endpoint known on both sides decides. Otherwise the operation ID must be the same. */
function sameOperation(item: Planned, requirement: Requirement, lookup: Lookup) {
  const endpoint = lookup.endpoints.get(requirement.operation)
  if (item.endpoint && endpoint) return canonical(item.endpoint) === canonical(endpoint)
  return item.operation === requirement.operation
}

/** The step in which each part of an access case can be observed. */
function rightStep(
  { proves }: CoverageLink,
  { step, subject, expected }: Requirement,
  item: Planned,
) {
  if (item.readback) return step === 'readback' && subject.stage === 'persistence'
  if (proves === 'decision') {
    if (step !== 'action' || subject.stage !== 'api') return false
    if (item.expectedStatus === undefined) return true
    return subject.field === 'status' && expected === item.expectedStatus
  }
  if (proves === 'before') return step === 'preparation'
  if (proves === 'after' || proves === 'readback')
    return step === 'readback' && subject.stage === 'persistence'
  return true
}

/** Each part of an access decision must refer to exactly the same case and attempts. */
function consistentCase(links: CoverageLink[], lookup: Lookup) {
  const cases = links.map(({ requirement }) => {
    const attempts = lookup.proofs
      .get(requirement)
      ?.attempts.map((item) => attemptKey(item.attempt))
      .sort()
    return JSON.stringify([lookup.requirements.get(requirement)?.case, attempts])
  })
  return new Set(cases).size <= 1
}

/** A shared alias cannot establish preservation of unrelated fields or values. */
function sameEntity(links: CoverageLink[], lookup: Lookup) {
  const names = links
    .filter(({ proves }) => proves === 'before' || proves === 'after')
    .map(({ requirement }) => lookup.requirements.get(requirement))
    .map((item) =>
      item?.entity
        ? JSON.stringify([item.entity, item.subject.field, item.expected, item.expectedFrom])
        : undefined,
    )
  return names.every((name) => name !== undefined && name === names[0])
}

function mismatched(item: Planned, links: CoverageLink[], lookup: Lookup) {
  const wrong = links.some((link) => {
    const requirement = lookup.requirements.get(link.requirement)
    return (
      !requirement ||
      !sameOperation(item, requirement, lookup) ||
      !rightStep(link, requirement, item)
    )
  })
  const unasked = links.some(({ proves }) => proves && !item.requires.includes(proves))
  return (
    wrong ||
    unasked ||
    !sameEntity(links, lookup) ||
    (item.kind === 'access' && !consistentCase(links, lookup))
  )
}

const PROOF_STATES: Record<ProofState, CoverageState> = {
  failed: 'failed',
  doubtful: 'doubtful',
  missing: 'unproven',
  'not-executed': 'unproven',
  proven: 'proven',
}

function proofState(links: CoverageLink[], lookup: Lookup): CoverageState {
  const states = links.map(
    ({ requirement }) => PROOF_STATES[lookup.proofs.get(requirement)?.state ?? 'not-executed'],
  )
  const order: CoverageState[] = ['failed', 'doubtful', 'unproven']
  return order.find((state) => states.includes(state)) ?? 'proven'
}

function stateOf(item: Planned, links: CoverageLink[], missing: string[], lookup: Lookup) {
  if (item.open) return item.open
  if (!links.length) return 'unlinked'
  if (links.some(({ definition }) => definition !== item.definition)) return 'stale'
  if (mismatched(item, links, lookup)) return 'mismatch'
  if (links.some(({ requirement }) => lookup.shared.has(requirement))) return 'ambiguous'
  const state = proofState(links, lookup)
  return state === 'proven' && missing.length ? 'partial' : state
}

function proofPath({ requirement: id, proves }: CoverageLink, lookup: Lookup): CoverageProof {
  const subject = lookup.requirements.get(id)?.subject
  const proof = lookup.proofs.get(id)
  return {
    requirement: id,
    proves: proves ?? null,
    comparison: subject ? `${subject.stage} · ${subject.target}.${subject.field}` : null,
    state: proof?.state ?? null,
    attempts: (proof?.attempts ?? []).map(({ attempt, state }) => ({
      run: attempt.run,
      repeat: attempt.repeat,
      retry: attempt.retry,
      state,
    })),
  }
}

/** Decide one item from its links. A declared link without a proven requirement gives no credit. */
export function assessItem(item: Planned, lookup: Lookup): CoverageItem {
  const links = lookup.links.get(keyOf(item)) ?? []
  const linked = new Set(links.map(({ proves }) => proves))
  const missing = item.requires.filter((part) => !linked.has(part))
  const { definition, open, requires, expectedStatus, readback, ...shown } = item
  return {
    ...shown,
    state: stateOf(item, links, missing, lookup),
    missing,
    proofs: links.map((link) => proofPath(link, lookup)),
  }
}
