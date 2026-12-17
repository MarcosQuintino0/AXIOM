export const captureAttachment = 'qa-direct-api-capture-v1'
export const maxRecords = 200
export const maxPacketBytes = 512 * 1024

export const phases = ['preparation', 'transport', 'readback', 'runner', 'cleanup'] as const
export type Phase = (typeof phases)[number]
export const phaseStatuses = [
  'unawaited',
  'running',
  'passed',
  'failed',
  'comparison-failed',
] as const
export type PhaseStatus = (typeof phaseStatuses)[number]
export const testStatuses = ['passed', 'failed', 'timedOut', 'skipped', 'interrupted'] as const
export type TestStatus = (typeof testStatuses)[number]
export const runStatuses = ['passed', 'failed', 'timedout', 'interrupted'] as const
export type RunStatus = (typeof runStatuses)[number]

export type Scalar = string | number | boolean | null
export type Observed = Scalar | { kind: 'missing' | 'object' | 'array' }
export type EntityId = string | number

export interface Subject {
  stage: 'request' | 'api' | 'persistence'
  target: string
  field: string
}

export interface Assertion {
  criterion: string
  subject: Subject
  actual: unknown
  expected: Scalar
  entity?: { alias: string; field: string; actual: unknown }
}

export interface EntityReading {
  alias: string
  field: string
  actual: Observed
  expected: EntityId
}

interface CheckReading {
  criterion: string
  subject: Subject
  expected: Scalar
}

export type Reading = CheckReading &
  (
    | { actual: Observed; entity?: EntityReading; outcome: 'match' }
    | { actual: Observed; entity?: EntityReading; outcome: 'mismatch'; token: string }
    | { entity: EntityReading; outcome: 'entity-mismatch' }
  )

export interface PhaseReading {
  phase: Phase
  status: PhaseStatus
}

export interface Packet {
  nativeId: string
  nativeProject?: string
  caseId: string
  retry: number
  repeat: number
  readings: Reading[]
  phases: PhaseReading[]
}

export interface NativeAttempt {
  id: string
  project: string
  caseId: string | null
  retry: number
  repeat: number
  status: TestStatus
  expectedStatus: TestStatus
  errorCount: number
  assertionToken: string | null
  lifecycleError: boolean
  packets: string[]
}

export interface CaptureScope {
  organization: string
  product: string
  environment: string
  project: string
  profile: 'api'
  testRevision: string
}

export interface CaptureReport {
  schema: 1
  scope: CaptureScope
  delivery: string
  run: string
  status: RunStatus
  globalError: boolean
  attempts: NativeAttempt[]
}

/** Limit metadata to exact, single-line diagnostic labels. */
export function captureLabel(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 500 &&
    value.trim() === value &&
    !/[\r\n\t]/u.test(value)
  )
}

/** Read the same terminal title marker used to identify planned specs. */
export function caseIdFromTitle(title: string) {
  return /\[([a-z\d][a-z\d._:-]{0,239})\]$/iu.exec(title)?.[1] ?? null
}

/** Match a literal scalar that JSON can preserve exactly for comparison. */
export function scalar(value: unknown): value is Scalar {
  return (
    value === null ||
    typeof value === 'boolean' ||
    (typeof value === 'string' && value.length <= 2000) ||
    (typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0))
  )
}

/** Expose shape mismatches without recording a response object or array. */
export function observed(value: unknown): Observed {
  if (scalar(value)) return value
  if (value === undefined) return { kind: 'missing' }
  if (typeof value === 'object' && value !== null) {
    if ('then' in value && typeof value.then === 'function')
      throw new Error('QA API observation is pending; await its value before comparing')
    return { kind: Array.isArray(value) ? 'array' : 'object' }
  }
  throw new Error('QA API observation cannot be represented')
}

/** Record only a synthetic identifier that can be compared exactly. */
export function entityId(value: unknown): value is EntityId {
  return (
    captureLabel(value) ||
    (typeof value === 'number' && Number.isSafeInteger(value) && !Object.is(value, -0))
  )
}

/** Bind a failure to one native attempt without embedding values in the error. */
export function mismatchMessage(token: string) {
  return 'QA direct API comparison mismatch: ' + token
}
