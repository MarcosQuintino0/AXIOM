import { safeLabel } from '../../context/safety.js'
import { arrayOf } from '../../core/shared/assertions.js'
import { isCalendarTime } from '../../core/shared/calendar.js'

export interface ArtifactPair {
  run: string
  status: string
  plan: string
  planHash: string
  result: string
  resultHash: string
}

export interface Evidence {
  finding: string
  title: string
  environment: string
  version: { status: 'unknown' } | { status: 'known'; label: string }
  origin: string
  reproduction: string
  setup: string | null
  observed: string
  expected: string
  impact: string
  alternative: string
  limitations: string[] | null
  records: ArtifactPair[]
}

type Stage =
  | 'request'
  | 'risk'
  | 'decision'
  | 'command'
  | 'plan'
  | 'observation'
  | 'criterion'
  | 'report'
  | 'finding'
  | 'review'
export interface TraceStep {
  stage: Stage
  ref: string
  at: string | null
  facts: Record<string, string | string[] | number | null>
  issues: string[]
}

export interface EvidenceGap {
  stage: Stage
  ref: string
  code: string
}

export interface EvidenceTrace {
  schema: 1
  session: string
  missionHash: string
  reportHash: string | null
  decisions: TraceStep[]
  timeline: { at: string; ref: string; stage: Stage }[]
  evidence: Evidence[]
  gaps: EvidenceGap[]
  firstGap: EvidenceGap | null
}

/** Keep only bounded, redacted text. Missing facts remain visible as empty fields. */
export function label(value: unknown) {
  return safeLabel(value, 4000).trim()
}

/** An empty list is an explicit declaration. A missing list is a documentation gap. */
export function declarations(value: unknown) {
  return arrayOf(value, (entry): entry is string => typeof entry === 'string' && !!label(entry))
    ? value.map(label)
    : null
}

/** Keep the existing report's unknown-version placeholder distinct from a known release. */
export function productVersion(value: unknown): Evidence['version'] {
  const text = label(value)
  return !text || /^(unknown|não verificada|desconhecida|n\/a)$/i.test(text)
    ? { status: 'unknown' }
    : { status: 'known', label: text }
}

/** Check contract completeness separately from the reviewer's verdict. */
export function missingEvidence(item: Evidence) {
  const fields = [
    'title',
    'environment',
    'origin',
    'reproduction',
    'observed',
    'expected',
    'impact',
    'alternative',
  ] as const
  const gaps = fields.filter((field) => !label(item[field])).map((field) => 'missing-' + field)
  if (!item.limitations) gaps.push('missing-limitations')
  if (!item.records.length) gaps.push('missing-records')
  return gaps
}

/** Preserve the source timestamp or an explicit absence, never a guessed time. */
export function step(
  stage: Stage,
  ref: string,
  at: unknown,
  { facts = {}, issues = [] }: Partial<Pick<TraceStep, 'facts' | 'issues'>>,
): TraceStep {
  const timestamp = isCalendarTime(at) ? label(at) : null
  return { stage, ref, at: timestamp, facts, issues }
}
