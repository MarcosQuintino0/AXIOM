import { arrayOf, isRecord, requireThat } from '../core/shared/assertions.js'
import type { MissionSources } from './evidence-types.js'
import { boundedText, redact, safeRelative, scopedPath } from './safety.js'
import { isTest } from './sources.js'

/** A redacted source line that contains at least one requested term. */
interface SourceBatchHit {
  /** One-based line number. */
  line: number
  text: string
}

/** The matching lines of one authorized local file. */
interface SourceBatchFile {
  /** Normalized path relative to the workspace root. */
  path: string
  kind: 'document' | 'source' | 'test'
  hits: SourceBatchHit[]
}

/** Outcome of a literal lookup across the mission sources. */
export interface SourceBatchResult {
  /** True only without gaps, so that a missing hit is a conclusive absence. */
  complete: boolean
  files: SourceBatchFile[]
  /** Unique gap codes in order of first occurrence. */
  gaps: string[]
}

const gapCodes = [
  'source-path-invalid',
  'source-limit',
  'source-list-invalid',
  'no-sources',
  'source-unavailable',
  'source-redacted',
  'source-lines-changed',
  'line-too-long',
  'hit-limit',
  'response-limit',
] as const

type Gaps = Set<(typeof gapCodes)[number]>
type Candidates = Map<string, SourceBatchFile['kind']>

interface Report {
  files: SourceBatchFile[]
  gaps: Gaps
  hitCount: number
  /** Upper bound of the serialized result length. */
  size: number
}

const invalidInput = 'invalid-source-batch'
const marker = '[REDACTED]'
const maxTerms = 16
const maxTermLength = 100
const maxSources = 80
const maxFile = 256 * 1024
const maxLine = 360
const maxHits = 200
const maxResponse = 24_000

function isTerm(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxTermLength &&
    value.trim() === value &&
    !/[\p{Cc}\u2028\u2029]/u.test(value) &&
    redact(value) === value
  )
}

function parseTerms(input: unknown): string[] {
  requireThat(isRecord(input), invalidInput)
  const keys = Object.keys(input)
  requireThat(keys.length === 1 && keys[0] === 'terms', invalidInput)
  const declared = input.terms
  requireThat(Array.isArray(declared), invalidInput)
  requireThat(declared.length >= 1 && declared.length <= maxTerms, invalidInput)
  // Array.from turns holes into undefined, so sparse arrays are rejected.
  const terms: unknown[] = Array.from(declared)
  requireThat(arrayOf(terms, isTerm), invalidInput)
  requireThat(new Set(terms).size === terms.length, invalidInput)
  return terms
}

function addCandidate(
  candidates: Candidates,
  requested: unknown,
  kind: 'document' | 'source',
  gaps: Gaps,
) {
  const source = safeRelative(requested)
  if (!source || source.split('/').some((name) => name.toLowerCase() === '.qa')) {
    gaps.add('source-path-invalid')
    return
  }
  if (candidates.has(source)) return
  if (candidates.size >= maxSources) {
    gaps.add('source-limit')
    return
  }
  candidates.set(source, isTest(source) ? 'test' : kind)
}

function declaredCandidates(mission: MissionSources, gaps: Gaps): Candidates {
  const candidates: Candidates = new Map()
  for (const [field, kind] of [
    ['documents', 'document'],
    ['sources', 'source'],
  ] as const) {
    const values: unknown = mission[field]
    if (values === undefined) continue
    if (!Array.isArray(values)) {
      gaps.add('source-list-invalid')
      continue
    }
    for (const requested of values) addCandidate(candidates, requested, kind, gaps)
  }
  if (!candidates.size) gaps.add('no-sources')
  return candidates
}

/** Return searchable redacted lines, or none when the file cannot be reported reliably. */
async function redactedLines(root: string, source: string, gaps: Gaps): Promise<string[]> {
  let raw: string
  try {
    raw = await boundedText(await scopedPath(root, source), maxFile)
  } catch {
    gaps.add('source-unavailable')
    return []
  }
  const redacted = redact(raw)
  const lines = redacted.replace(/\r\n?/g, '\n').split('\n')
  if (redacted !== raw || redacted.includes(marker)) gaps.add('source-redacted')
  if (raw === redacted) return lines
  const original = raw.replace(/\r\n?/g, '\n').split('\n')
  if (original.length !== lines.length) {
    gaps.add('source-lines-changed')
    return []
  }
  // Never fabricate an occurrence by joining fragments around a removed character.
  return lines.map((line, index) => (line === original[index] ? line : ''))
}

function* matchingHits(
  lines: readonly string[],
  terms: readonly string[],
  gaps: Gaps,
): Generator<SourceBatchHit> {
  for (const [index, text] of lines.entries()) {
    // A term must never match the redaction marker itself.
    const searchable = text.replaceAll(marker, '\0')
    if (!terms.some((term) => searchable.includes(term))) continue
    if (text.length > maxLine) gaps.add('line-too-long')
    else yield { line: index + 1, text }
  }
}

/** Add hits within both budgets and report whether the scan may continue. */
function appendHits(
  report: Report,
  file: SourceBatchFile,
  hits: Iterable<SourceBatchHit>,
): boolean {
  const envelope = JSON.stringify(file).length + 1
  for (const hit of hits) {
    if (report.hitCount >= maxHits) {
      report.gaps.add('hit-limit')
      return false
    }
    const cost = JSON.stringify(hit).length + 1 + (file.hits.length ? 0 : envelope)
    if (report.size + cost > maxResponse) {
      report.gaps.add('response-limit')
      return false
    }
    if (!file.hits.length) report.files.push(file)
    file.hits.push(hit)
    report.hitCount++
    report.size += cost
  }
  return true
}

/**
 * Look up literal, case-sensitive identifiers in the mission documents and sources.
 *
 * @param root - Workspace root that bounds every read.
 * @param mission - Mission declaring the authorized documents and sources.
 * @param input - Record holding only `terms`, an array of 1 to 16 distinct identifiers.
 * @returns Redacted matching lines and the gaps that limit the conclusion.
 * @throws Error `invalid-source-batch` when the input breaks the contract.
 */
export async function sourceBatch(
  root: string,
  mission: MissionSources,
  input: unknown,
): Promise<SourceBatchResult> {
  const terms = parseTerms(input)
  const report: Report = {
    files: [],
    gaps: new Set(),
    hitCount: 0,
    size: JSON.stringify({ complete: false, files: [], gaps: gapCodes }).length,
  }
  for (const [path, kind] of declaredCandidates(mission, report.gaps)) {
    const lines = await redactedLines(root, path, report.gaps)
    const hits = matchingHits(lines, terms, report.gaps)
    if (!appendHits(report, { path, kind, hits: [] }, hits)) break
  }
  return { complete: report.gaps.size === 0, files: report.files, gaps: [...report.gaps] }
}
