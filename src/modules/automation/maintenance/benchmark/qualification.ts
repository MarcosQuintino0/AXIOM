import { requireThat as check } from '../../../../core/shared/assertions.js'
import type { EvidenceRun } from '../model.js'
import { costFindings, usesCost } from './cost.js'
import { compareRuns } from './equivalence.js'
import {
  type Comparison,
  type ControlView,
  type CriterionView,
  type DefectView,
  type LoadedLaboratory,
  type LoadedRun,
  type PairView,
  PROTOCOL,
  type QualificationView,
  type UnstableCase,
} from './model.js'
import { assessControls, assessDefects, assessResidue, conclude, type Finding } from './quality.js'

/** The two executions of one pair, as loaded from the laboratory. */
interface Sides {
  view: PairView
  reference: LoadedRun
  candidate: LoadedRun
}

const pending = (reason: string): Finding => ({ verdict: 'pending', reason })
const notMet = (reason: string): Finding => ({ verdict: 'not-met', reason })
const code = (reason: string) => reason.split(': ')[0] ?? reason

const criterion = (name: CriterionView['code'], findings: Finding[]): CriterionView => ({
  code: name,
  ...conclude(findings),
})

function pairedSides({ runs }: LoadedLaboratory, { pairs }: Comparison): Sides[] {
  const find = (id: string) => {
    const run = runs.find(({ request }) => request.id === id)
    check(run, 'Benchmark pair names a run that was not loaded')
    return run
  }
  return [...pairs]
    .sort((left, right) => left.pair - right.pair)
    .map((view) => ({ view, reference: find(view.reference), candidate: find(view.candidate) }))
}

const bothSides = (sides: Sides[]) =>
  sides.flatMap(({ reference, candidate }) => [reference, candidate])

// Both sides run a correct delivery, so a functional failure in any attempt is a wrong result.
function runFindings({ request, evidence, issues }: LoadedRun) {
  const suffix = ': ' + request.id
  const findings = issues.map((issue) => pending(issue + suffix))
  if (!evidence) return [...findings, pending('evidence-missing' + suffix)]
  const kinds = evidence.attempts.map(({ terminal }) => terminal.kind)
  if (kinds.includes('failed')) findings.push(notMet('correct-run-failed' + suffix))
  if (kinds.includes('interrupted')) findings.push(pending('attempt-interrupted' + suffix))
  if (kinds.includes('skipped')) findings.push(pending('attempt-skipped' + suffix))
  return findings
}

/**
 * Measured runs that no pair uses, and warmups that started after a measurement. Either one could
 * hide an unfavourable execution. A reference run may belong to the pair of another candidate.
 */
function omittedFindings(
  { request: lab, runs }: LoadedLaboratory,
  sides: Sides[],
  candidate: string,
) {
  const paired = new Set(bothSides(sides).map(({ request }) => request.id))
  const start = Math.min(...bothSides(sides).map(({ native }) => native.startedAt))
  const usedByOther = (pair: number) =>
    runs.some(
      ({ request }) =>
        !request.warmup &&
        request.pair === pair &&
        request.profile !== lab.reference &&
        request.profile !== candidate,
    )
  return runs.flatMap(({ request, native }) => {
    const { id, pair, profile, warmup } = request
    if (profile !== candidate && profile !== lab.reference) return []
    if (warmup) return native.startedAt > start ? [pending('warmup-late: ' + id)] : []
    if (paired.has(id) || (profile === lab.reference && usedByOther(pair))) return []
    return [pending('run-unpaired: ' + id)]
  })
}

function unstableFindings(profiles: string[], unstable: UnstableCase[]) {
  return unstable
    .filter(({ sources }) => sources.some((source) => profiles.includes(source)))
    .map(({ caseId }) => notMet('unstable-case: ' + caseId))
}

function evidenceFindings(laboratory: LoadedLaboratory, sides: Sides[], candidate: string) {
  const omitted = omittedFindings(laboratory, sides, candidate)
  if (!sides.length) return [...omitted, pending('no-pairs')]
  return [...bothSides(sides).flatMap(runFindings), ...omitted]
}

/** A difference is only a fact when both executions finished everything that they planned. */
const finished = ({ batch, attempts }: EvidenceRun) =>
  attempts.length >= batch.expected.length &&
  attempts.every(({ terminal, readings }) => terminal.kind === 'passed' && readings.length > 0)

/** Compare each pair, and each later reference with the first one. */
function equivalenceFindings(sides: Sides[]) {
  const [first] = sides
  if (!first) return [pending('no-pairs')]
  return sides.flatMap((side) => {
    const suffix = ': pair ' + side.view.pair
    const reference = side.reference.evidence
    const candidate = side.candidate.evidence
    if (!reference || !candidate) return [pending('evidence-missing' + suffix)]
    const origin = first.reference.evidence
    return [
      ...differences(reference, candidate, suffix),
      ...(side !== first && origin ? differences(origin, reference, suffix) : []),
    ]
  })
}

function differences(left: EvidenceRun, right: EvidenceRun, suffix: string) {
  const finding = finished(left) && finished(right) ? notMet : pending
  return compareRuns(left, right).map((reason) => finding(code(reason) + suffix))
}

function controlFindings(controls: ControlView[]) {
  if (!controls.length) return [pending('no-control')]
  return controls
    .filter(({ state }) => state !== 'accepted')
    .map(({ id, state, reason }) =>
      (state === 'false-positive' ? notMet : pending)(code(reason) + ': ' + id),
    )
}

function defectFindings(defects: DefectView[]) {
  if (!defects.length) return [pending('no-defect')]
  return defects
    .filter(({ state }) => state !== 'detected')
    .map(({ id, state, reason }) =>
      (state === 'not-detected' ? notMet : pending)(code(reason) + ': ' + id),
    )
}

/** Start and end of the two executions of one pair, according to the native reports. */
function span({ reference, candidate }: Sides) {
  const runs = [reference.native, candidate.native]
  return {
    start: Math.min(...runs.map(({ startedAt }) => startedAt)),
    end: Math.max(...runs.map(({ startedAt, durationMs }) => startedAt + durationMs)),
  }
}

function pairFindings(side: Sides, previous: Sides | undefined) {
  const { view, reference, candidate } = side
  const findings: Finding[] = []
  const add = (name: string) => findings.push(pending(name + ': ' + view.pair))
  const left = reference.request.executor
  const right = candidate.request.executor
  if (view.first === 'overlap') add('pair-overlap')
  if (previous?.view.first === view.first) add('order-not-alternated')
  if (left.id !== right.id || left.kind !== right.kind) add('executor-differs')
  if (previous && span(side).start < span(previous).end) add('pairs-out-of-order')
  if ([left.kind, right.kind].includes('synthetic')) findings.push(pending('executor-synthetic'))
  return findings
}

function protocolFindings(sides: Sides[]) {
  const findings = sides.flatMap((side, index) => pairFindings(side, sides[index - 1]))
  if (sides.length < PROTOCOL.pairs) findings.push(pending('pairs-insufficient: ' + sides.length))
  return findings
}

// Time never compensates quality, so the gain is only judged after every other criterion.
function gainFindings(previous: CriterionView[], { gain }: Comparison) {
  if (previous.some(({ verdict }) => verdict !== 'met')) return [pending('quality-first')]
  const interval = gain?.interval
  if (!interval) return [pending('gain-uncertain')]
  if (interval.low >= PROTOCOL.gainPercent) return []
  return interval.high < PROTOCOL.gainPercent
    ? [notMet('gain-below-target')]
    : [pending('gain-uncertain')]
}

function status(criteria: CriterionView[]): QualificationView['status'] {
  if (criteria.some(({ verdict }) => verdict === 'not-met')) return 'rejected'
  return criteria.every(({ verdict }) => verdict === 'met') ? 'evidence-sufficient' : 'pending'
}

/** Judge one candidate profile against the reference. It never grants acceptance. */
export function qualify(
  laboratory: LoadedLaboratory,
  comparison: Comparison,
  unstable: UnstableCase[],
): QualificationView {
  const { candidate } = comparison
  const sides = pairedSides(laboratory, comparison)
  const controls = assessControls(laboratory, candidate)
  const defects = assessDefects(laboratory, candidate)
  const profiles = [candidate, laboratory.request.reference]
  const quality: CriterionView[] = [
    criterion('evidence', [
      ...evidenceFindings(laboratory, sides, candidate),
      ...unstableFindings(profiles, unstable),
    ]),
    criterion('equivalence', equivalenceFindings(sides)),
    criterion('controls', controlFindings(controls)),
    { code: 'residue', ...assessResidue(bothSides(sides)) },
    criterion('defects', defectFindings(defects)),
    criterion('protocol', protocolFindings(sides)),
  ]
  const cost = usesCost(laboratory) ? [criterion('cost', costFindings(laboratory, comparison))] : []
  const criteria = [...quality, criterion('gain', gainFindings(quality, comparison)), ...cost]
  return { candidate, status: status(criteria), criteria, controls, defects }
}
