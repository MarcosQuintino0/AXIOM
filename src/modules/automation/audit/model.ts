import { safeRelative } from '../../../context/safety.js'
import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { CASE_ID } from '../case-id.js'
import type { Finding, Location } from '../standards/model.js'

export interface FileReference {
  path: string
  sha256: string
}

type Profile = 'playwright' | 'cypress' | 'api'

interface Identity {
  project: string
  product: string
  profile: Profile
  productVersion: string
  testRevision: string
}

export interface CasePlan {
  id: string
  spec: string
  required: boolean
  source: FileReference & { anchor: string }
}

interface Exception {
  id: string
  owner: string
  reason: string
  expiresOn: string
}

export interface DocumentReference extends FileReference {
  kind: 'rule' | 'supplement'
}

export interface Plan extends Identity {
  documents: DocumentReference[]
  specs: FileReference[]
  configs: FileReference[]
  cases: CasePlan[]
  exceptions: Exception[]
}

interface CaseResult {
  id: string
  status: 'passed' | 'failed' | 'skipped'
}

interface ExecutionCheck {
  exitCode: number
  artifact: FileReference
}

export const CHECK_NAMES = ['configuration', 'types', 'lint', 'execution'] as const

type CheckName = (typeof CHECK_NAMES)[number]

export interface Receipt extends Identity {
  planSha256: string
  checks: Record<CheckName, ExecutionCheck>
  results: CaseResult[]
}

/** Require exact keys before interpreting declarations from an input file. */
export function record(value: unknown, keys: string, optional: string[] = []) {
  const fields = keys.split(' ')
  const allowed = new Set([...fields, ...optional])
  check(
    isRecord(value) &&
      Object.keys(value).every((key) => allowed.has(key)) &&
      fields.every((field) => Object.hasOwn(value, field)),
    'Expected fields: ' + keys,
  )
  return value
}

function string(value: unknown, label: string, max = 300) {
  check(
    typeof value === 'string' &&
      value.length > 0 &&
      value.length <= max &&
      value.trim() === value &&
      !/[\r\n\u2028\u2029]/u.test(value),
    'Expected text for ' + label,
  )
  return value
}

function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function hash(value: unknown) {
  check(isSha256(value), 'Expected lowercase SHA-256')
  return value
}

function confinedPath(value: unknown) {
  const path = safeRelative(value)
  return path && !path.includes('#') ? path : null
}

/** Keep project-relative and QA-relative inputs in their respective roots. */
export function filePath(value: unknown) {
  const path = confinedPath(value)
  check(path, 'Expected a confined relative path')
  return path
}

function isCaseId(value: unknown): value is string {
  return typeof value === 'string' && CASE_ID.test(value)
}

function id(value: unknown) {
  check(isCaseId(value), 'Expected a literal case ID')
  return value.toLowerCase()
}

function reference(value: unknown): FileReference {
  const file = record(value, 'path sha256')
  return { path: filePath(file.path), sha256: hash(file.sha256) }
}

function ruleSource(value: unknown) {
  const { path, sha256, anchor } = record(value, 'path sha256 anchor')
  const referencePath = filePath(path)

  check(
    typeof anchor === 'string' && /^[\p{L}\p{M}\p{N}_-]{1,240}$/u.test(anchor),
    'Expected a literal Markdown anchor',
  )
  return { path: referencePath, anchor, sha256: hash(sha256) }
}

function auditCase(value: unknown): CasePlan {
  const fields = record(value, 'id spec required source')
  check(typeof fields.required === 'boolean', 'Mark the case as required or optional')
  return {
    id: id(fields.id),
    spec: filePath(fields.spec),
    required: fields.required,
    source: ruleSource(fields.source),
  }
}

export class AuditInputIssue extends Error {
  constructor(
    readonly rule: string,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

function exceptionText(value: unknown, field: 'owner' | 'reason' | 'expiresOn') {
  try {
    return string(value, field, field === 'reason' ? 1000 : 300)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    const code = field === 'expiresOn' ? 'exception-invalid-date' : 'exception-missing-' + field
    throw new AuditInputIssue('QA-29', code, 'Skip exception requires a valid ' + field)
  }
}

function expiry(value: unknown) {
  const date = exceptionText(value, 'expiresOn')
  const time = new Date(date + 'T00:00:00.000Z')
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(time.getTime()) &&
    time.toISOString().startsWith(date + 'T')
  if (!valid) {
    throw new AuditInputIssue(
      'QA-29',
      'exception-invalid-date',
      'Skip exception expiry must be a valid calendar date in YYYY-MM-DD format',
    )
  }
  if (date < new Date().toISOString().slice(0, 10)) {
    throw new AuditInputIssue('QA-29', 'exception-expired', 'Skip exception expired on ' + date)
  }
  return date
}

function exception(value: unknown): Exception {
  if (!isRecord(value)) {
    throw new AuditInputIssue('QA-29', 'invalid-exception', 'Skip exception must be an object')
  }
  const owner = exceptionText(value.owner, 'owner')
  const reason = exceptionText(value.reason, 'reason')
  const expiresOn = expiry(value.expiresOn)
  try {
    record(value, 'id owner reason expiresOn')
    return { id: id(value.id), owner, reason, expiresOn }
  } catch (error) {
    if (!(error instanceof Error)) throw error
    throw new AuditInputIssue(
      'QA-29',
      'invalid-exception',
      'Skip exception must identify one literal case ID and contain only the documented fields',
    )
  }
}

function document(value: unknown): DocumentReference {
  const { path, sha256, kind } = record(value, 'path sha256 kind')
  if (kind !== 'rule' && kind !== 'supplement') {
    throw new AuditInputIssue(
      'QA-19',
      'incompatible-document-kind',
      'Document kind must be rule or supplement',
    )
  }
  return { path: filePath(path), sha256: hash(sha256), kind }
}

function result(value: unknown): CaseResult {
  const { id: caseId, status } = record(value, 'id', ['status'])
  const normalized = id(caseId)
  if (status !== 'passed' && status !== 'failed' && status !== 'skipped') {
    throw new AuditInputIssue(
      'QA-13',
      'unknown-result-status',
      'Unknown result status for planned case ' + normalized,
    )
  }
  return { id: normalized, status }
}
export class ArtifactDeclarationIssue extends AuditInputIssue {
  constructor(
    readonly name: CheckName,
    message: string,
  ) {
    super('QA-25', 'invalid-receipt', 'Unreadable or invalid audit receipt')
    this.artifactMessage = message
  }

  readonly artifactMessage: string
}

function artifactReference(name: CheckName, value: unknown): FileReference {
  if (value === undefined) throw new ArtifactDeclarationIssue(name, 'no artifact is declared')
  if (
    !isRecord(value) ||
    Object.keys(value).some((field) => field !== 'path' && field !== 'sha256')
  )
    throw new ArtifactDeclarationIssue(
      name,
      'the artifact reference must contain a path and SHA-256',
    )
  const path = confinedPath(value.path)
  if (!path)
    throw new ArtifactDeclarationIssue(name, 'the artifact path must be relative and confined')
  if (!isSha256(value.sha256))
    throw new ArtifactDeclarationIssue(name, 'the artifact reference requires a lowercase SHA-256')
  return { path, sha256: value.sha256 }
}

function executionCheck(name: CheckName, value: unknown): ExecutionCheck {
  const { exitCode, artifact } = record(value, 'exitCode', ['artifact'])
  check(
    typeof exitCode === 'number' && Number.isInteger(exitCode) && exitCode >= 0 && exitCode <= 255,
    'Expected a conventional process exit code',
  )
  return { exitCode, artifact: artifactReference(name, artifact) }
}

function list<T>(value: unknown, label: string, parse: (item: unknown) => T) {
  check(Array.isArray(value) && value.length <= 5000, 'Expected a bounded array for ' + label)
  return value.map(parse)
}

const IDENTITY = 'project product profile productVersion testRevision'

function identity(value: Record<string, unknown>): Identity {
  const { profile } = value
  check(profile === 'playwright' || profile === 'cypress' || profile === 'api', 'Invalid profile')
  return {
    project: string(value.project, 'project'),
    product: string(value.product, 'product'),
    profile,
    productVersion: string(value.productVersion, 'product version'),
    testRevision: string(value.testRevision, 'test revision'),
  }
}

export class CaseExceptionIssue extends AuditInputIssue {
  constructor(
    issue: AuditInputIssue,
    readonly plannedCase: CasePlan,
  ) {
    super(issue.rule, issue.code, issue.message)
  }
}

function caseException(value: unknown, cases: CasePlan[]) {
  try {
    return exception(value)
  } catch (error) {
    if (!(error instanceof AuditInputIssue) || !isRecord(value) || !isCaseId(value.id)) throw error
    const caseId = value.id.toLowerCase()
    const plannedCase = cases.find(({ id }) => id === caseId)
    if (!plannedCase) throw error
    throw new CaseExceptionIssue(error, plannedCase)
  }
}

/** Read the versioned audit plan shape and normalize case IDs. */
export function parsePlan(value: unknown): Plan {
  const fields = record(value, 'schema ' + IDENTITY + ' specs configs cases exceptions', [
    'documents',
  ])
  check(fields.schema === 1, 'Invalid audit plan schema')
  const plan = {
    ...identity(fields),
    specs: list(fields.specs, 'specs', reference),
    configs: list(fields.configs, 'configuration files', reference),
    documents: Object.hasOwn(fields, 'documents')
      ? list(fields.documents, 'documents', document)
      : [],
    cases: list(fields.cases, 'cases', auditCase),
  }
  const cases = plan.cases
  return {
    ...plan,
    exceptions: list(fields.exceptions, 'exceptions', (item) => caseException(item, cases)),
  }
}

/** Read declarations separately from the plan so foreign receipts can be rejected. */
export function parseReceipt(value: unknown): Receipt {
  const fields = record(value, 'schema ' + IDENTITY + ' planSha256 checks results')
  check(fields.schema === 1, 'Invalid audit receipt schema')
  const checks = record(fields.checks, CHECK_NAMES.join(' '))
  return {
    ...identity(fields),
    planSha256: hash(fields.planSha256),
    checks: {
      configuration: executionCheck('configuration', checks.configuration),
      types: executionCheck('types', checks.types),
      lint: executionCheck('lint', checks.lint),
      execution: executionCheck('execution', checks.execution),
    },
    results: list(fields.results, 'results', result),
  }
}

/** Audit findings use the same coordinates and severity vocabulary as standards. */
export function blocker(
  notes: Finding[],
  rule: string,
  detail: Pick<Finding, 'code' | 'message'>,
  location: Location,
) {
  notes.push({ rule, ...detail, severity: 'blocker', ...location })
}
