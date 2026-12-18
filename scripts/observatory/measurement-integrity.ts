import { isRecord } from '../../src/contracts/record.js'

// Cross-field rules for a paired hit-rate measurement. JSON Schema draft-07 validates the shape of
// each field; these rules check arithmetic and comparability that span fields. They read only
// structured values and never the narrative `reason`, so prose cannot upgrade a decision.

type Arm = 'baseline' | 'candidate'
type Decision = 'gain' | 'regression' | 'unchanged' | 'inconclusive'

interface Attempt {
  arm: Arm
  id: string
  passed: boolean
  critical: boolean | undefined
}

interface Counts {
  baseline: number
  candidate: number
  opportunities: number
}

interface Pair {
  baseline: string
  candidate: string
}

interface Paired {
  gains: number
  losses: number
  lost: Set<string>
  nonCritical: Set<string>
  /** Known critical losses. Undefined when none are known but some losses lack severity. */
  critical: string[] | undefined
}

/** Facts derived exclusively from the structured input. */
interface MeasurementFacts {
  counts: Counts
  /** Exact change in percentage points before any rounding. */
  changePp: number
  versions: Pair | undefined
  protocols: Pair | undefined
  /** The shared case set, when both arms used the same one. */
  sample: string | undefined
  paired: Paired | undefined
  /** Critical regressions, or undefined when the input does not measure them. */
  critical: string[] | undefined
  /** Reasons that forbid reporting the arms as comparable. */
  gaps: string[]
}

const maxRecords = 20000
const decisions = new Set<unknown>(['gain', 'regression', 'unchanged', 'inconclusive'])
const differentCases = 'Different case sets'
const notAnObject = 'Measurement input must be an object'

function text(value: unknown) {
  return typeof value === 'string' && /\S/.test(value) ? value : undefined
}

function isArm(value: unknown): value is Arm {
  return value === 'baseline' || value === 'candidate'
}

function isDecision(value: unknown): value is Decision {
  return decisions.has(value)
}

function whole(value: unknown, label: string, issues: string[], minimum = 0) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum) return value
  issues.push(label + ' must be a whole number of at least ' + minimum)
  return undefined
}

function sameList(first: string[], second: string[]) {
  return first.length === second.length && first.every((item, index) => item === second[index])
}

function readCounts(input: Record<string, unknown>, issues: string[]): Counts | undefined {
  const opportunities = whole(input.opportunitiesPerArm, 'opportunitiesPerArm', issues, 1)
  const baseline = whole(input.baselineHits, 'baselineHits', issues)
  const candidate = whole(input.candidateHits, 'candidateHits', issues)
  if (opportunities === undefined || baseline === undefined || candidate === undefined)
    return undefined
  if (baseline > opportunities) issues.push('baselineHits exceeds opportunitiesPerArm')
  if (candidate > opportunities) issues.push('candidateHits exceeds opportunitiesPerArm')
  return { baseline, candidate, opportunities }
}

function pairOf(input: Record<string, unknown>, suffix: 'Version' | 'Protocol', issues: string[]) {
  const first = input['baseline' + suffix]
  const second = input['candidate' + suffix]
  if (first === undefined && second === undefined) return undefined
  const baseline = text(first)
  const candidate = text(second)
  if (baseline === undefined || candidate === undefined) {
    issues.push('Declare both baseline' + suffix + ' and candidate' + suffix)
    return undefined
  }
  return { baseline, candidate }
}

function identifiers(value: unknown, label: string, issues: string[]) {
  if (value === undefined) return undefined
  const items = Array.isArray(value) ? value.flatMap((item) => text(item) ?? []) : []
  if (!Array.isArray(value) || items.length !== value.length || items.length > maxRecords) {
    issues.push(label + ' must be a bounded list of identifiers')
    return undefined
  }
  if (new Set(items).size !== items.length) issues.push('Duplicate identifier in ' + label)
  return [...new Set(items)].sort()
}

function readAttempt(value: unknown): Attempt | undefined {
  if (!isRecord(value)) return undefined
  const id = text(value.id)
  const { arm, passed, critical } = value
  if (id === undefined || !isArm(arm) || typeof passed !== 'boolean') return undefined
  if (critical !== undefined && typeof critical !== 'boolean') return undefined
  return { arm, id, passed, critical: typeof critical === 'boolean' ? critical : undefined }
}

function readAttempts(value: unknown, issues: string[]) {
  if (value === undefined) return undefined
  const rows = Array.isArray(value) ? value.flatMap((item) => readAttempt(item) ?? []) : []
  if (!Array.isArray(value) || rows.length !== value.length || rows.length > maxRecords) {
    issues.push('attempts must be a bounded list of records with arm, id and passed')
    return undefined
  }
  return rows
}

function byArm(attempts: Attempt[], arm: Arm, gaps: string[]) {
  const rows = new Map<string, Attempt>()
  for (const row of attempts.filter((item) => item.arm === arm)) {
    if (rows.has(row.id)) gaps.push('Duplicate ' + arm + ' attempt ' + JSON.stringify(row.id))
    rows.set(row.id, row)
  }
  return rows
}

function coverage(rows: Map<string, Attempt>, arm: Arm, counts: Counts, gaps: string[]) {
  const expected = counts.opportunities
  if (rows.size !== expected)
    gaps.push(arm + ' has ' + rows.size + ' attempts for ' + expected + ' opportunities')
  const hits = [...rows.values()].filter((row) => row.passed).length
  if (hits !== counts[arm]) gaps.push(arm + 'Hits disagrees with ' + hits + ' passed attempts')
}

function balance(before: Map<string, Attempt>, after: Map<string, Attempt>, gaps: string[]) {
  const pairs = [...before].flatMap(([id, first]) => {
    const second = after.get(id)
    return second ? [{ id, first, second }] : []
  })
  for (const { id, first, second } of pairs)
    if (first.critical !== second.critical) gaps.push('Attempt ' + id + ' changed its severity')
  const gains = pairs.filter(({ first, second }) => !first.passed && second.passed).length
  const lost = pairs.filter(({ first, second }) => first.passed && !second.passed)
  const rated = lost.every(({ first }) => first.critical !== undefined)
  const severe = lost.filter(({ first, second }) => first.critical || second.critical)
  return {
    gains,
    losses: lost.length,
    lost: new Set(lost.map(({ id }) => id)),
    nonCritical: new Set(lost.filter(({ first }) => first.critical === false).map(({ id }) => id)),
    critical: rated || severe.length ? severe.map(({ id }) => id).sort() : undefined,
  }
}

function pairAttempts(attempts: Attempt[], counts: Counts, gaps: string[]): Paired | undefined {
  const start = gaps.length
  const before = byArm(attempts, 'baseline', gaps)
  const after = byArm(attempts, 'candidate', gaps)
  coverage(before, 'baseline', counts, gaps)
  coverage(after, 'candidate', counts, gaps)
  const unpaired = [...before.keys()]
    .filter((id) => !after.has(id))
    .concat([...after.keys()].filter((id) => !before.has(id)))
  if (unpaired.length) gaps.push('Unpaired attempts ' + JSON.stringify(unpaired.slice(0, 5)))
  const paired = balance(before, after, gaps)
  return gaps.length > start ? undefined : paired
}

function criticalEvidence(
  input: Record<string, unknown>,
  counts: Counts,
  paired: Paired | undefined,
  { issues, gaps }: { issues: string[]; gaps: string[] },
) {
  const declared = identifiers(input.criticalRegressions, 'criticalRegressions', issues)
  const possible = Math.min(counts.baseline, counts.opportunities - counts.candidate)
  if (declared && declared.length > possible)
    issues.push('criticalRegressions exceed the ' + possible + ' possible losses')
  if (!paired || !declared) return paired ? paired.critical : declared
  const stated = new Set(declared)
  if (
    paired.critical?.some((id) => !stated.has(id)) ||
    declared.some((id) => paired.nonCritical.has(id))
  )
    gaps.push('criticalRegressions disagree with the attempts')
  if (declared.some((id) => !paired.lost.has(id)))
    gaps.push('criticalRegressions name attempts that did not regress')
  return declared
}

function comparabilityGaps(input: Record<string, unknown>, versions?: Pair, protocols?: Pair) {
  const gaps: string[] = []
  if (text(input.baselineCases) !== text(input.candidateCases)) gaps.push(differentCases)
  if (versions && versions.baseline === versions.candidate)
    gaps.push('Baseline and candidate versions are identical')
  if (protocols && protocols.baseline !== protocols.candidate) gaps.push('Different protocols')
  return gaps
}

interface Derivation {
  /** Impossible or malformed input. */
  issues: string[]
  facts: MeasurementFacts | undefined
}

function measurementFacts(input: unknown): Derivation {
  if (!isRecord(input)) return { issues: [notAnObject], facts: undefined }
  const issues: string[] = []
  const counts = readCounts(input, issues)
  const versions = pairOf(input, 'Version', issues)
  const protocols = pairOf(input, 'Protocol', issues)
  const attempts = readAttempts(input.attempts, issues)
  if (!counts) return { issues, facts: undefined }
  const gaps = comparabilityGaps(input, versions, protocols)
  const paired = attempts && pairAttempts(attempts, counts, gaps)
  const critical = criticalEvidence(input, counts, paired, { issues, gaps })
  const sample = gaps.includes(differentCases) ? undefined : text(input.baselineCases)
  const changePp = (100 * (counts.candidate - counts.baseline)) / counts.opportunities
  const facts = { counts, changePp, versions, protocols, sample, paired, critical, gaps }
  return { issues, facts }
}

/** List impossible measurement inputs, such as more hits than opportunities. */
export function measurementInputIssues(input: unknown) {
  return measurementFacts(input).issues
}

function roundings(value: number) {
  return [0, 1, 2].flatMap((digits) => {
    const factor = 10 ** digits
    const away = (Math.sign(value) * Math.round(Math.abs(value) * factor)) / factor
    return [Math.round(value * factor) / factor, away]
  })
}

function changeIssues(exact: number, reported: number) {
  const accepted = [exact, ...roundings(exact)]
  if (accepted.some((value) => Math.abs(value - reported) < 1e-9)) return []
  return ['changePp ' + reported + ' differs from ' + exact + ' calculated from the hits']
}

// The decision follows the exact change, never the reported or rounded value.
function verdictIssues(facts: MeasurementFacts, decision: Decision) {
  if (facts.critical?.length)
    return decision === 'regression'
      ? []
      : ['A critical regression must be reported as regression, even with a net gain']
  const delta = facts.changePp
  const allowed = { gain: delta > 0, unchanged: delta === 0, regression: delta < 0 }
  if (decision === 'inconclusive' || allowed[decision]) return []
  return ['A ' + decision + ' contradicts the calculated change of ' + delta + ' pp']
}

function conclusion(output: Record<string, unknown>) {
  const { comparable, decision, changePp } = output
  if (typeof comparable !== 'boolean' || !isDecision(decision)) return undefined
  if (changePp !== null && typeof changePp !== 'number') return undefined
  return { comparable, decision, changePp }
}

function hasCriticalLoss(facts: MeasurementFacts) {
  return facts.gaps.length === 0 && Boolean(facts.critical?.length)
}

function decisionIssues(facts: MeasurementFacts, output: Record<string, unknown>) {
  const result = conclusion(output)
  if (!result) return ['Output requires comparable, decision and changePp']
  const { comparable, decision, changePp } = result
  if (!comparable && hasCriticalLoss(facts))
    return ['A critical regression in comparable evidence cannot be hidden as incomparable']
  if (!comparable)
    return decision === 'inconclusive' && changePp === null
      ? []
      : ['An incomparable result must be inconclusive without changePp']
  if (facts.gaps.length) return ['Reported as comparable despite: ' + facts.gaps.join('; ')]
  const missing = changePp === null && decision !== 'inconclusive'
  return [
    ...(missing ? ['A ' + decision + ' requires changePp'] : []),
    ...(changePp === null ? [] : changeIssues(facts.changePp, changePp)),
    ...verdictIssues(facts, decision),
  ]
}

function echo(label: string, reported: unknown, expected: unknown) {
  if (reported === undefined) return []
  if (expected === undefined) return [label + ' is not supported by the input']
  return reported === expected ? [] : [label + ' differs from the input']
}

function identityIssues(facts: MeasurementFacts, evidence: Record<string, unknown>) {
  const { versions, protocols, sample, counts } = facts
  const protocol = protocols?.baseline === protocols?.candidate ? protocols?.baseline : undefined
  return [
    ...echo('evidence.baselineVersion', evidence.baselineVersion, versions?.baseline),
    ...echo('evidence.candidateVersion', evidence.candidateVersion, versions?.candidate),
    ...echo('evidence.protocol', evidence.protocol, protocol),
    ...echo('evidence.sample', evidence.sample, sample),
    ...echo('evidence.denominator', evidence.denominator, counts.opportunities),
  ]
}

function pairIssues(facts: MeasurementFacts, evidence: Record<string, unknown>) {
  if (evidence.gains === undefined && evidence.losses === undefined) return []
  if (facts.gaps.length) return ['Paired gains and losses require a comparable sample']
  const issues: string[] = []
  const gains = whole(evidence.gains, 'evidence.gains', issues)
  const losses = whole(evidence.losses, 'evidence.losses', issues)
  if (gains === undefined || losses === undefined) return issues
  const { paired } = facts
  if (!paired) return ['Paired gains and losses require attempts']
  const consistent = gains === paired.gains && losses === paired.losses
  return consistent ? [] : ['evidence gains and losses are inconsistent with the input']
}

function criticalIssues(facts: MeasurementFacts, reported: unknown) {
  if (reported === undefined) return []
  const label = 'evidence.criticalRegressions'
  if (facts.critical === undefined) return [label + ' is not supported by the input']
  const issues: string[] = []
  const listed = identifiers(reported, label, issues)
  if (listed && !sameList(listed, facts.critical)) issues.push(label + ' differs from the input')
  return issues
}

function evidenceIssues(facts: MeasurementFacts, value: unknown) {
  if (value === undefined) return []
  if (!isRecord(value)) return ['evidence must be an object']
  return [
    ...identityIssues(facts, value),
    ...pairIssues(facts, value),
    ...criticalIssues(facts, value.criticalRegressions),
  ]
}

/**
 * Check a conclusion against the arithmetic of its own input. An invalid input invalidates any
 * conclusion. The narrative `reason` is never read.
 */
export function measurementOutputIssues(input: unknown, output: unknown) {
  const { issues, facts } = measurementFacts(input)
  if (issues.length || !facts) return issues.map((issue) => 'Input: ' + issue)
  if (!isRecord(output)) return ['Measurement output must be an object']
  return [...decisionIssues(facts, output), ...evidenceIssues(facts, output.evidence)]
}
