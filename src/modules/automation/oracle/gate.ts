import { subjectKey } from '../diagnostics/identity.js'
import type { ObservedValue } from '../diagnostics/types.js'
import { assessRequest } from './assess.js'
import { satisfies } from './constraint.js'
import type { Assertion, ReviewedExecution } from './documents.js'
import type { Execution } from './execution.js'
import { type Code, type Finding, finding } from './reasons.js'
import { canonical, type Json } from './values.js'

interface Requirement {
  id: string
  binding: string
  testRevision: string
  runs: readonly string[]
}

interface Approved {
  assertion: Assertion
  execution: ReviewedExecution
}

type Assessment = Awaited<ReturnType<typeof assessRequest>>

/** Accepted assertions whose sealed review names an execution. */
function approvedLinks({ report, context }: Assessment): Approved[] {
  const accepted = new Set(
    report.assertions.filter((item) => item.disposition === 'accepted').map((item) => item.id),
  )
  const links = new Map(
    context.reviews.reviews.map((review) => [review.assertion, review.execution]),
  )
  return context.subject.manifest.assertions.flatMap((assertion) => {
    const execution = links.get(assertion.id)
    return accepted.has(assertion.id) && execution ? [{ assertion, execution }] : []
  })
}

function jsonOf(value: ObservedValue): Json | undefined {
  if (value === null || typeof value !== 'object') return value
  return value.kind === 'missing' ? undefined : { kind: value.kind }
}

function sameValue(left: Json | undefined, right: Json | undefined) {
  if (left === undefined || right === undefined) return left === right
  return canonical(left) === canonical(right)
}

/** Compare one approved assertion with what the trace holds for its reviewed subject. */
function valueCodes({ assertion, execution }: Approved, { effect, observations }: Execution) {
  const subject = subjectKey(execution.subject)
  const { constraint, observed } = assertion
  const codes: Code[] = []
  if (subjectKey(effect.subject) === subject && !satisfies(constraint, effect.expected))
    codes.push('captured-expected-mismatch')
  const [captured, duplicate] = observations.filter((item) => subjectKey(item.subject) === subject)
  if (!captured || duplicate) {
    codes.push('not-captured')
    return codes
  }
  const actual = jsonOf(captured.value)
  if (!satisfies(constraint, actual)) codes.push('captured-divergence')
  if (observed && !sameValue(observed.value, actual)) codes.push('observed-mismatch')
  return codes
}

function judgeExecution(criterion: string, execution: Execution, approved: Approved[]) {
  const { run, caseId, project, testRevision, effect } = execution
  const at = { criterion, case: caseId, run }
  const linked = approved.filter(
    (item) =>
      item.assertion.case === caseId &&
      item.execution.project === project &&
      item.execution.testRevision === testRevision,
  )
  const own = linked.filter((item) => item.assertion.criterion === criterion)
  const covering = own.filter(
    (item) => subjectKey(item.execution.subject) === subjectKey(effect.subject),
  )
  const findings = linked.flatMap((item) =>
    valueCodes(item, execution).map((code) =>
      finding(code, { ...at, assertion: item.assertion.id }),
    ),
  )
  if (!own.length) findings.push(finding('execution-not-reviewed', at))
  else if (!covering.length) findings.push(finding('effect-not-reviewed', at))
  return { accepted: covering.map((item) => item.assertion.id), findings }
}

function judgeRequirement(
  assessment: Assessment,
  { id, binding, testRevision, runs }: Requirement,
  executions: readonly Execution[],
) {
  const approved = approvedLinks(assessment)
  const findings: Finding[] = []
  const attempts = runs.map((run) => {
    const execution = executions.find(
      (item) => item.binding === binding && item.testRevision === testRevision && item.run === run,
    )
    if (!execution) {
      findings.push(finding('missing-execution', { criterion: id, run }))
      return { run, accepted: [] }
    }
    const { caseId, project } = execution
    const judged = judgeExecution(id, execution, approved)
    findings.push(...judged.findings)
    return { run, case: caseId, project, accepted: judged.accepted }
  })
  const criterion = { criterion: id, binding, testRevision, attempts }
  return { findings, criterion: { ...criterion, catalogValue: 'unlinked' as const } }
}

/**
 * Oracle verdict for a gate. Every mandatory attempt needs an accepted assertion whose sealed
 * review names its case, logical project, test revision and captured effect.
 */
export async function gateOracle(
  root: string,
  request: string,
  seal: string,
  { required, executions }: { required: readonly Requirement[]; executions: readonly Execution[] },
) {
  const assessment = await assessRequest(root, request, seal)
  const { report } = assessment
  const judged = required.map((item) => judgeRequirement(assessment, item, executions))
  const linkFindings = judged.flatMap((item) => item.findings)
  const blocked = linkFindings.some((item) => item.severity === 'blocker')
  return {
    passed: report.passed && !blocked,
    status: blocked ? 'blocked' : report.status,
    verification: report.verification,
    summary: report.summary,
    criteria: judged.map((item) => item.criterion),
    findings: [...report.findings, ...linkFindings],
  }
}
