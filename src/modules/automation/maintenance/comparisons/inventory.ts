import type { Reading } from '../../api/capture/runner/api-capture-model.js'
import { attemptKey } from '../../diagnostics/identity.js'
import { expectationKey } from '../expectation.js'
import type { AttemptEvidence, EvidenceRun, Requirement } from '../model.js'
import { readingsFor } from '../proof.js'
import { compareText } from '../view.js'
import type { ComparisonLabel, ComparisonOutcome } from './model.js'

/** Readings of one label in one reported attempt. */
interface Tally {
  total: number
  matches: number
  outcomes: Set<ComparisonOutcome>
  /** Matches per set of linked requirements, to notice more confirmations than asked. */
  linked: Map<string, { matches: number; asked: number }>
}

/** Every reading of one label inside one case of one run. */
export interface Group {
  key: string
  /** Label shared by every case, used by the totals. */
  labelKey: string
  case: string
  label: ComparisonLabel
  tallies: Map<AttemptEvidence, Tally>
  requirements: Map<string, Requirement>
  expectations: Set<string>
  unlinked: boolean
}

export interface CaseIndex {
  planned: Set<string>
  entries: AttemptEvidence[]
  groups: Map<string, Group>
}

function labelOf({ criterion, subject, entity }: Reading): ComparisonLabel {
  const { stage, target, field } = subject
  return { criterion, stage, target, field, entity: entity?.alias ?? null }
}

/** Order labels field by field, with the absent entity first. */
export function compareLabels(left: ComparisonLabel, right: ComparisonLabel) {
  return (
    compareText(left.criterion, right.criterion) ||
    compareText(left.stage, right.stage) ||
    compareText(left.target, right.target) ||
    compareText(left.field, right.field) ||
    compareText(left.entity ?? '', right.entity ?? '')
  )
}

function groupFor(index: CaseIndex, caseId: string, reading: Reading): Group {
  const label = labelOf(reading)
  const labelKey = JSON.stringify(Object.values(label))
  const found = index.groups.get(labelKey)
  if (found) return found
  const group: Group = {
    key: JSON.stringify([caseId, labelKey]),
    labelKey,
    case: caseId,
    label,
    tallies: new Map(),
    requirements: new Map(),
    expectations: new Set(),
    unlinked: false,
  }
  index.groups.set(labelKey, group)
  return group
}

function tallyFor(group: Group, evidence: AttemptEvidence): Tally {
  const found = group.tallies.get(evidence)
  if (found) return found
  const tally: Tally = { total: 0, matches: 0, outcomes: new Set(), linked: new Map() }
  group.tallies.set(evidence, tally)
  return tally
}

/** An identity bound in each attempt differs by design, so it counts as one expectation. */
function expectationOf({ expected }: Reading, linked: Requirement[]) {
  const dynamic = linked.find(({ expectedFrom }) => expectedFrom)
  return expectationKey(dynamic ?? { expected })
}

function record(group: Group, evidence: AttemptEvidence, reading: Reading, own: Requirement[]) {
  const linked = own.filter((item) => readingsFor(item, [reading]).length > 0)
  const tally = tallyFor(group, evidence)
  tally.total += 1
  tally.outcomes.add(reading.outcome)
  group.expectations.add(expectationOf(reading, linked))
  for (const item of linked) group.requirements.set(item.id, item)
  if (!linked.length) group.unlinked = true
  if (reading.outcome !== 'match') return
  tally.matches += 1
  if (!linked.length) return
  const signature = JSON.stringify(linked.map(({ id }) => id).sort(compareText))
  const found = tally.linked.get(signature)
  if (found) found.matches += 1
  else tally.linked.set(signature, { matches: 1, asked: Math.max(...linked.map((i) => i.times)) })
}

function byCase<T>(items: T[], caseOf: (item: T) => string) {
  const grouped = new Map<string, T[]>()
  for (const item of items) {
    const found = grouped.get(caseOf(item))
    if (found) found.push(item)
    else grouped.set(caseOf(item), [item])
  }
  return grouped
}

/** Group the planned attempts and the readings of one run by case and label, in one pass. */
export function indexRun(run: EvidenceRun, requirements: Requirement[]): Map<string, CaseIndex> {
  const planned = byCase(run.batch.expected, ({ caseId }) => caseId)
  const reported = byCase(run.attempts, ({ attempt }) => attempt.caseId)
  const declared = byCase(requirements, (item) => item.case)
  const cases = new Map<string, CaseIndex>()
  for (const caseId of new Set([...planned.keys(), ...reported.keys()])) {
    const index: CaseIndex = {
      planned: new Set((planned.get(caseId) ?? []).map(attemptKey)),
      entries: reported.get(caseId) ?? [],
      groups: new Map(),
    }
    const own = declared.get(caseId) ?? []
    for (const evidence of index.entries)
      for (const reading of evidence.readings)
        record(groupFor(index, caseId, reading), evidence, reading, own)
    cases.set(caseId, index)
  }
  return cases
}

/** Fewest confirmed comparisons among the passed attempts of the case, zero when none passed. */
export function confirmedMinimum(index: CaseIndex, group: Group) {
  const passed = index.entries.filter(({ terminal }) => terminal.kind === 'passed')
  const counts = passed.map((entry) => group.tallies.get(entry)?.matches ?? 0)
  return counts.length ? counts.reduce((least, count) => Math.min(least, count)) : 0
}
