import { isRecord } from '../../../src/contracts/record.js'

/**
 * Versioned input contract for an audited batch. It is independent from `qa-mission/1`:
 * `{ schema: 'qa-mission-audit/1', batch: string, responses: { id: string, response: unknown }[] }`.
 */
export const auditSchema = 'qa-mission-audit/1'

/** Reasons that block a whole batch. None of them is attributed to the QA under audit. */
type AuditCode =
  | 'invalid-format'
  | 'unknown-version'
  | 'batch-mismatch'
  | 'unexpected-field'
  | 'empty-batch'
  | 'duplicate-expected'
  | 'invalid-entry'
  | 'duplicate-id'
  | 'missing-id'
  | 'unexpected-id'
  | 'missing-verdict'
  | 'empty-verdict'
  | 'ambiguous-verdict'

/** One blocking problem. `id` names the response involved, or `null` for batch-level problems. */
interface AuditIssue {
  code: AuditCode
  batch: string
  id: string | null
}

/** Identity the caller expects before opening a batch: its id and the exact response ids. */
export interface ExpectedBatch {
  batch: string
  ids: readonly string[]
}

/**
 * Either every expected id yielded one verdict (`ready`), or the batch is blocked as a whole.
 * A blocked batch carries `qaFault: false`, so a malformed batch is never scored as a QA failure.
 */
export type AuditResult =
  | { status: 'ready'; batch: string; verdicts: Readonly<Record<string, string>> }
  | { status: 'blocked'; batch: string; qaFault: false; issues: AuditIssue[] }

/** Outcome of reading one response: the trimmed verdict text or the reason it is unusable. */
export type Extraction = { verdict: string } | { code: AuditCode }

function issue(code: AuditCode, batch: string, id: string | null): AuditIssue {
  return { code, batch, id }
}

function textVerdict(value: string): Extraction {
  const verdict = value.trim()
  return verdict ? { verdict } : { code: 'empty-verdict' }
}

/**
 * Read a verdict from an unknown response. Accepted shapes are a plain string, a top-level veredito or
 * `{ relatorio: { veredito: string } }` (one nesting level). A top-level `veredito`
 * next to `relatorio` is ambiguous; any other shape is a format error.
 */
export function extractVerdict(response: unknown): Extraction {
  if (response === undefined || response === null) return { code: 'missing-verdict' }
  if (typeof response === 'string') return textVerdict(response)
  if (!isRecord(response)) return { code: 'invalid-format' }
  const hasReport = Object.hasOwn(response, 'relatorio')
  if (Object.hasOwn(response, 'veredito')) {
    if (hasReport) return { code: 'ambiguous-verdict' }
    return textField(response['veredito'])
  }
  if (!hasReport) return { code: 'missing-verdict' }
  const report = response['relatorio']
  if (!isRecord(report)) return { code: 'invalid-format' }
  if (!Object.hasOwn(report, 'veredito')) return { code: 'missing-verdict' }
  return textField(report['veredito'])
}

function textField(value: unknown): Extraction {
  return typeof value === 'string' ? textVerdict(value) : { code: 'invalid-format' }
}

function extraKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).some((key) => !allowed.includes(key))
}

function expectationIssues(expected: ExpectedBatch): AuditIssue[] {
  const issues: AuditIssue[] = []
  if (expected.ids.length === 0) issues.push(issue('empty-batch', expected.batch, null))
  const seen = new Set<string>()
  for (const id of expected.ids) {
    if (seen.has(id)) issues.push(issue('duplicate-expected', expected.batch, id))
    seen.add(id)
  }
  return issues
}

function headerIssues(input: Record<string, unknown>, batch: string): AuditIssue[] {
  const issues: AuditIssue[] = []
  if (input['batch'] !== batch) issues.push(issue('batch-mismatch', batch, null))
  if (extraKeys(input, ['schema', 'batch', 'responses']))
    issues.push(issue('unexpected-field', batch, null))
  return issues
}

interface Entries {
  entries: Map<string, unknown>
  issues: AuditIssue[]
}

function readEntry(item: unknown): { id: string; response: unknown } | null {
  if (!isRecord(item) || extraKeys(item, ['id', 'response'])) return null
  const id = item['id']
  return typeof id === 'string' && id.trim() !== '' ? { id, response: item['response'] } : null
}

function readEntries(value: unknown, batch: string): Entries {
  const entries = new Map<string, unknown>()
  if (!Array.isArray(value)) return { entries, issues: [issue('invalid-format', batch, null)] }
  const list: unknown[] = value
  const issues: AuditIssue[] = []
  if (list.length === 0) issues.push(issue('empty-batch', batch, null))
  for (const item of list) {
    const entry = readEntry(item)
    if (entry === null) issues.push(issue('invalid-entry', batch, null))
    else if (entries.has(entry.id)) issues.push(issue('duplicate-id', batch, entry.id))
    else entries.set(entry.id, entry.response)
  }
  return { entries, issues }
}

function coverageIssues(entries: Map<string, unknown>, expected: ExpectedBatch): AuditIssue[] {
  const missing = expected.ids.filter((id) => !entries.has(id))
  const unexpected = [...entries.keys()].filter((id) => !expected.ids.includes(id))
  return [
    ...missing.map((id) => issue('missing-id', expected.batch, id)),
    ...unexpected.map((id) => issue('unexpected-id', expected.batch, id)),
  ]
}

function blocked(batch: string, issues: AuditIssue[]): AuditResult {
  return { status: 'blocked', batch, qaFault: false, issues }
}

/**
 * Open a batch only if it matches the expected identity and every response yields exactly one
 * verdict. Any error blocks the whole batch. Verdicts are returned by id, untouched apart from
 * trimming, so the caller can compare them with an independent oracle outside this module.
 */
export function auditBatch(input: unknown, expected: ExpectedBatch): AuditResult {
  const batch = expected.batch
  if (!isRecord(input)) return blocked(batch, [issue('invalid-format', batch, null)])
  if (input['schema'] !== auditSchema)
    return blocked(batch, [issue('unknown-version', batch, null)])
  const read = readEntries(input['responses'], batch)
  const issues = [
    ...expectationIssues(expected),
    ...headerIssues(input, batch),
    ...read.issues,
    ...coverageIssues(read.entries, expected),
  ]
  const verdicts: [string, string][] = []
  for (const [id, response] of read.entries) {
    const extraction = extractVerdict(response)
    if ('verdict' in extraction) verdicts.push([id, extraction.verdict])
    else issues.push(issue(extraction.code, batch, id))
  }
  if (issues.length > 0) return blocked(batch, issues)
  return { status: 'ready', batch, verdicts: Object.fromEntries(verdicts) }
}

/** Ordered links of the evidence chain, from the independent reference to the collected value. */
export const traceStages = [
  'reference',
  'tool',
  'received',
  'indicator',
  'sense',
  'collected',
] as const

/** One link of the evidence chain. */
type TraceStage = (typeof traceStages)[number]

/** A normalized value; `null` or `undefined` means the data was not available. */
type TraceValue = string | number | boolean | null | undefined

/**
 * Values observed at each link, already normalized to one comparable domain by the caller.
 * `reference` and `sense` must be produced independently of the tool under audit.
 */
export type Trace = Readonly<Record<TraceStage, TraceValue>>

/** Result of walking the chain: aligned, the first divergent link, or the first missing link. */
export type Deviation =
  | { status: 'aligned' }
  | { status: 'indeterminate'; stage: TraceStage }
  | {
      status: 'deviation'
      stage: TraceStage
      previous: TraceStage
      expected: string | number | boolean
      actual: string | number | boolean
    }

/**
 * Walk the chain in order and report the first link whose value differs (strict equality)
 * from the link before it. Missing data before any divergence makes the result indeterminate,
 * since a later difference could not be placed. A disagreement with the reference
 * identifies a boundary, not which of the two values is correct.
 */
export function firstDeviation(trace: Trace): Deviation {
  let last: { stage: TraceStage; value: string | number | boolean } | null = null
  for (const stage of traceStages) {
    const actual = trace[stage]
    if (actual === null || actual === undefined) return { status: 'indeterminate', stage }
    if (last && last.value !== actual)
      return { status: 'deviation', stage, previous: last.stage, expected: last.value, actual }
    last = { stage, value: actual }
  }
  return { status: 'aligned' }
}
