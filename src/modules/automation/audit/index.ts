import { lstatSync, realpathSync } from 'node:fs'
import { relative, resolve } from 'node:path'

import { requireThat as check } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { strictJson } from '../json.js'
import type { Finding } from '../standards/model.js'
import { auditDocuments } from './documents.js'
import { inputBytes, utf8 } from './files.js'
import {
  ArtifactDeclarationIssue,
  AuditInputIssue,
  blocker,
  CaseExceptionIssue,
  filePath,
  parsePlan,
  parseReceipt,
} from './model.js'
import { auditProject } from './project.js'
import { artifactFinding, auditReceipt, auditRejectedSkip } from './receipt.js'

const USAGE = 'Expected automation audit PROJECT PLAN.json RECEIPT.json'

function qaRoot(root: string) {
  const declared = resolve(root)
  const real = realpathSync(declared)
  check(
    !relative(declared, real) && lstatSync(real).isDirectory(),
    'Select a QA root without links',
  )
  return real
}

function manifest<T>(
  root: string,
  { path, type, parse }: { path: string; type: 'plan' | 'receipt'; parse: (data: unknown) => T },
  notes: Finding[],
) {
  let sha256: string | undefined
  try {
    check(path.endsWith('.json'), 'Expected a JSON manifest')
    const bytes = inputBytes(root, path)
    sha256 = digest(bytes)
    return { value: parse(strictJson(utf8(bytes))), sha256 }
  } catch (error) {
    if (!(error instanceof Error)) throw error
    if (error instanceof AuditInputIssue) {
      blocker(notes, error.rule, { code: error.code, message: error.message }, { file: path })
      if (error instanceof ArtifactDeclarationIssue)
        artifactFinding(notes, error.name, error.artifactMessage, path)
      return { issue: error, sha256 }
    }
    blocker(
      notes,
      type === 'plan' ? 'QA-19' : 'QA-25',
      { code: 'invalid-' + type, message: 'Unreadable or invalid audit ' + type },
      { file: path },
    )
    return {}
  }
}

function checkProject(
  root: string,
  project: string,
  plan: ReturnType<typeof parsePlan>,
  notes: Finding[],
) {
  try {
    const suite = auditProject(root, project, plan, notes)
    auditDocuments(resolve(root, project), plan, notes)
    return suite
  } catch (error) {
    if (!(error instanceof Error)) throw error
    blocker(
      notes,
      'QA-19',
      {
        code: 'unreadable-project',
        message: 'Unable to read a complete inventory from the designated automation project',
      },
      { file: '.qa-automation-project.json' },
    )
    return undefined
  }
}

function report(
  notes: Finding[],
  suite: ReturnType<typeof checkProject>,
  results: ReturnType<typeof auditReceipt> | undefined,
) {
  const controlsPassed = !notes.some(({ severity }) => severity === 'blocker')
  return {
    schema: 1,
    status: controlsPassed ? 'review-pending' : 'blocked',
    controlsPassed,
    evidenceOrigin: 'unverified',
    summary: {
      reportedPassed: results?.reportedPassed ?? 0,
      consistentPassRecords: controlsPassed ? (results?.reportedPassed ?? 0) : 0,
      exceptedSkips: results?.exceptedSkips ?? 0,
    },
    findings: notes,
    pendingReviews: suite?.pendingReviews ?? [],
  }
}

/** Audit a designated automation suite as data, without running its scripts or approving delivery. */
export function auditCommand(root: string, parameters: string[]) {
  check(parameters.length === 3 && parameters.every((value) => value.trim()), USAGE)
  const [project, planInput, receiptInput] = parameters
  check(project, USAGE)
  const directory = qaRoot(root)
  const planPath = filePath(planInput)
  const receiptPath = filePath(receiptInput)
  const findings: Finding[] = []
  const plan = manifest(directory, { path: planPath, type: 'plan', parse: parsePlan }, findings)
  const receipt = manifest(
    directory,
    { path: receiptPath, type: 'receipt', parse: parseReceipt },
    findings,
  )
  if (!plan.value) {
    if (
      plan.issue instanceof CaseExceptionIssue &&
      receipt.value &&
      receipt.value.planSha256 === plan.sha256
    )
      auditRejectedSkip(plan.issue, receipt.value, findings)
    return report(findings, undefined, undefined)
  }
  const suite = checkProject(directory, project, plan.value, findings)
  const results = receipt.value
    ? auditReceipt(
        directory,
        plan.value,
        {
          receipt: receipt.value,
          planSha256: plan.sha256,
          staticSkips: suite?.staticSkips ?? new Set(),
          file: receiptPath,
        },
        findings,
      )
    : undefined
  return report(findings, suite, results)
}
