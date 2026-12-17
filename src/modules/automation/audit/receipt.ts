import type { Finding } from '../standards/model.js'
import { AuditFileIssue, matchingBytes } from './files.js'
import {
  blocker,
  type CaseExceptionIssue,
  type CasePlan,
  CHECK_NAMES,
  type FileReference,
  type Plan,
  type Receipt,
} from './model.js'

function exceptionDenial(required: boolean | undefined, duplicate: boolean) {
  if (required === undefined) return 'the case is absent from the plan'
  if (required) return 'the case is mandatory'
  if (duplicate) return 'the case has more than one exception'
  return undefined
}

function activeExceptions(plan: Plan, file: string, notes: Finding[]) {
  const cases = new Map(plan.cases.map(({ id, required }) => [id, required]))
  const exceptions = new Map<string, 'allowed' | 'invalid'>()
  for (const { id } of plan.exceptions) {
    const reason = exceptionDenial(cases.get(id), exceptions.has(id))
    exceptions.set(id, reason ? 'invalid' : 'allowed')
    if (reason) {
      blocker(
        notes,
        'QA-29',
        {
          code: 'invalid-exception',
          message: 'Skip exception for ' + id + ' rejected because ' + reason,
        },
        { file },
      )
    }
  }
  return exceptions
}
interface ReceiptEvidence {
  receipt: Receipt
  planSha256: string
  staticSkips: Set<string>
  file: string
}

function verifyIdentity(
  plan: Plan,
  { receipt, planSha256, file }: ReceiptEvidence,
  notes: Finding[],
) {
  const fields = ['project', 'product', 'profile', 'productVersion', 'testRevision'] as const
  const changed = fields.filter((name) => receipt[name] !== plan[name])
  if (changed.length) {
    blocker(
      notes,
      'QA-20',
      {
        code: 'receipt-identity-mismatch',
        message: 'Receipt differs from the plan for: ' + changed.join(', '),
      },
      { file },
    )
  }
  if (receipt.planSha256 !== planSha256) {
    blocker(
      notes,
      'QA-19',
      {
        code: 'receipt-plan-hash-mismatch',
        message: 'Receipt hash does not identify the exact audit plan',
      },
      { file },
    )
  }
}
/** Report a known verification or declaration problem without forwarding system errors. */
export function artifactFinding(
  notes: Finding[],
  name: keyof Receipt['checks'],
  reason: string,
  file: string,
) {
  blocker(
    notes,
    'QA-25',
    {
      code: name + '-invalid-artifact',
      message: 'Invalid artifact for the ' + name + ' check because ' + reason,
    },
    { file },
  )
}

function verifyArtifact(
  root: string,
  artifact: FileReference,
  seen: { paths: Set<string>; hashes: Set<string> },
) {
  const path = artifact.path.toLowerCase()
  if (seen.paths.has(path) || seen.hashes.has(artifact.sha256))
    throw new AuditFileIssue('its path or SHA-256 was reused by another check')
  seen.paths.add(path)
  seen.hashes.add(artifact.sha256)
  if (!matchingBytes(root, artifact).some((byte) => byte > 32))
    throw new AuditFileIssue('the file has no non-whitespace content')
}

function checkArtifacts(root: string, receipt: Receipt, notes: Finding[]) {
  const paths = new Set<string>()
  const hashes = new Set<string>()
  for (const name of CHECK_NAMES) {
    const { artifact, exitCode } = receipt.checks[name]
    const location = { file: artifact.path }
    if (exitCode !== 0) {
      blocker(
        notes,
        'QA-25',
        {
          code: name + '-failed',
          message: 'The required ' + name + ' check did not exit successfully',
        },
        location,
      )
    }
    try {
      verifyArtifact(root, artifact, { paths, hashes })
    } catch (error) {
      if (!(error instanceof Error)) throw error
      const reason = error instanceof AuditFileIssue ? error.message : 'the file could not be read'
      artifactFinding(notes, name, reason, artifact.path)
    }
  }
}

function resultMap(plan: Plan, receipt: Receipt, file: string, notes: Finding[]) {
  const planned = new Set(plan.cases.map(({ id }) => id))
  const results = new Map<string, Receipt['results'][number]['status']>()
  for (const { id, status } of receipt.results) {
    if (results.has(id) || !planned.has(id)) {
      blocker(
        notes,
        'QA-13',
        {
          code: 'extra-or-duplicate-result',
          message: 'Receipt case ' + id + ' must identify a planned case exactly once',
        },
        { file },
      )
    }
    results.set(id, status)
  }
  return results
}

function checkTerminal(
  status: Receipt['results'][number]['status'] | undefined,
  staticSkip: boolean,
  file: string,
  notes: Finding[],
) {
  if (!status) {
    blocker(
      notes,
      'QA-13',
      { code: 'missing-result', message: 'A planned case is missing its terminal result' },
      { file },
    )
  }
  if (status === 'failed') {
    blocker(
      notes,
      'QA-25',
      { code: 'failed-case', message: 'A planned case reported a failure' },
      { file },
    )
  }
  if (staticSkip && status === 'passed') {
    blocker(
      notes,
      'QA-14',
      {
        code: 'static-skip-result-mismatch',
        message: 'The receipt contradicts a static exclusion',
      },
      { file },
    )
  }
}

function unapprovedSkip(
  notes: Finding[],
  { id, required, spec }: CasePlan,
  exception?: 'invalid' | 'expired',
) {
  const reason = required
    ? 'the case is mandatory'
    : 'the optional case ' +
      (exception ? 'has an ' + exception + ' skip exception' : 'has no skip exception')
  blocker(
    notes,
    'QA-14',
    { code: 'unapproved-skip', message: 'Cannot skip ' + id + ' because ' + reason },
    { file: spec },
  )
}

/** Explain a reported skip tied to the rejected exception without reconciling an invalid plan. */
export function auditRejectedSkip(issue: CaseExceptionIssue, receipt: Receipt, notes: Finding[]) {
  const result = receipt.results.findLast(({ id }) => id === issue.plannedCase.id)
  if (result?.status === 'skipped')
    unapprovedSkip(
      notes,
      issue.plannedCase,
      issue.code === 'exception-expired' ? 'expired' : 'invalid',
    )
}

function reconcileResults(
  plan: Plan,
  { receipt, staticSkips, file }: ReceiptEvidence,
  notes: Finding[],
) {
  const exceptions = activeExceptions(plan, file, notes)
  const results = resultMap(plan, receipt, file, notes)
  let exceptedSkips = 0
  for (const item of plan.cases) {
    const { id, spec, required } = item
    const status = results.get(id)
    const staticSkip = staticSkips.has(id)
    checkTerminal(status, staticSkip, spec, notes)
    if (!staticSkip && status !== 'skipped') continue
    const exception = exceptions.get(id)
    if (required || exception !== 'allowed') {
      unapprovedSkip(notes, item, exception === 'invalid' ? exception : undefined)
    } else if (status === 'skipped') {
      exceptedSkips++
    }
  }
  return {
    reportedPassed: receipt.results.filter(({ status }) => status === 'passed').length,
    exceptedSkips,
  }
}

/** Require each stage and terminal outcome to agree with the frozen audit plan. */
export function auditReceipt(
  root: string,
  plan: Plan,
  evidence: ReceiptEvidence,
  notes: Finding[],
) {
  verifyIdentity(plan, evidence, notes)
  checkArtifacts(root, evidence.receipt, notes)
  return reconcileResults(plan, evidence, notes)
}
