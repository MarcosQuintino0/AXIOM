import { isDeepStrictEqual, types } from 'node:util'

import { requireThat } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { exactRecord } from '../../src/modules/lifecycle/effect-input.js'
import { compareRegression } from './regression.js'
import { protocol as regressionProtocol } from './regression-input.js'

const protocol = 'knowledge-history/1'
const studyProtocol = 'knowledge-comparison/1'
const maxCases = 300
const maxHits = 5
const maxChars = 6000
/** Nested containers from the envelope down to one row. */
const maxDepth = 7
const labelPattern = /^[\w-]{1,64}$/

/** Profiles of the study protocol, in report order. Only the last one is compared. */
const variants = ['default', 'V5', 'V6', 'V7', 'V8', 'V9', 'V10']
const observedVariants = ['V9', 'V10']
const comparedVariant = 'V10'

const coverageKeys = ['hit1', 'hit5', 'complete3', 'complete5'] as const
const summedKeys = ['lines', 'attached', 'outside', 'chars', 'bytes'] as const
const countKeys = [...summedKeys, 'conflicts', 'alerts'] as const
const rowKeys = [...coverageKeys, ...countKeys, 'variant', 'empty', 'observed', 'action', 'ms']

/** Names the fixed criterion applied here. It does not attest how either study was produced. */
const policy = digest(
  JSON.stringify({ studyProtocol, comparedVariant, metric: 'complete5', maxHits, maxChars }),
)

type CoverageKey = (typeof coverageKeys)[number]
type CountKey = (typeof countKeys)[number]

interface Row extends Record<CoverageKey, boolean | null>, Record<CountKey, number> {
  variant: string
  empty: boolean
  observed: boolean
  action: string
  ms: number
}

interface Case {
  id: string
  category: string
  rows: Row[]
}

/** An ordinary array without holes or extra properties owns only its items and its length. */
function isPlainList(list: unknown[]) {
  return (
    Object.getPrototypeOf(list) === Array.prototype &&
    Reflect.ownKeys(list).length === list.length + 1
  )
}

/**
 * Accept only JSON data, without converting it or running foreign code. An accessor has no
 * descriptor value, so it is refused like any other undefined field.
 */
function isPlainData(value: unknown, depth: number): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object' || depth === 0 || types.isProxy(value)) return false
  const isPlain = Array.isArray(value) ? isPlainList(value) : exactRecord(value, Object.keys(value))
  const descriptors = Object.values(Object.getOwnPropertyDescriptors(value))
  return isPlain && descriptors.every(({ value: field }) => isPlainData(field, depth - 1))
}

function isLabel(value: unknown): value is string {
  return typeof value === 'string' && labelPattern.test(value)
}

function isCount(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) >= 0
}

/** Coverage is entirely boolean for an eligible case and entirely null for a gap. */
function isRow(value: unknown, variant: string): value is Row {
  if (!exactRecord(value, rowKeys)) return false
  const coverage = coverageKeys.map((key) => value[key])
  return (
    value.variant === variant &&
    value.observed === observedVariants.includes(variant) &&
    typeof value.empty === 'boolean' &&
    isLabel(value.action) &&
    typeof value.ms === 'number' &&
    value.ms >= 0 &&
    countKeys.every((key) => isCount(value[key])) &&
    (coverage.every((entry) => entry === null) ||
      coverage.every((entry) => typeof entry === 'boolean'))
  )
}

/** Each hit adds one line and at most one attached line. */
function fitsBudget({ lines, attached, outside, chars, empty }: Row) {
  const hits = lines - attached
  return (
    hits <= maxHits &&
    attached <= hits &&
    outside <= lines &&
    chars <= maxChars &&
    empty === (lines === 0)
  )
}

/** A line inside the required evidence is a hit, and complete evidence includes a hit. */
function hasCoherentCoverage({ hit1, hit5, complete3, complete5, lines, outside }: Row) {
  const hasRequiredLine = outside < lines
  return (
    hasRequiredLine === (hit5 === true) &&
    (!hit1 || hit5) &&
    (!complete3 || complete5) &&
    (!complete5 || hit5)
  )
}

/** Short lists and a single required line leave only one possible value for the earlier cuts. */
function hasCoherentPositions(row: Row) {
  const { hit1, hit5, complete3, complete5, lines, attached, outside } = row
  const hits = lines - attached
  const needsOneLine = complete5 === true && lines - outside === 1
  return (
    ((hits > 1 && outside > 0) || hit1 === hit5) &&
    (hits > 3 || complete3 === complete5) &&
    (!needsOneLine || !hit1 || complete3 === true)
  )
}

/**
 * Citations are unique, so every complete row of one exercise returns the same number of required
 * lines and an incomplete row returns fewer. Without a complete row that number stays unknown.
 */
function hasSameRequirement(rows: Row[]) {
  const countRequired = ({ lines, outside }: Row) => lines - outside
  const complete = rows.find(({ complete5 }) => complete5)
  if (!complete) return true
  const required = countRequired(complete)
  return rows.every((row) =>
    row.complete5 ? countRequired(row) === required : countRequired(row) < required,
  )
}

/** Observation and transport change only these measurements, never the underlying response. */
function hasSameResponse(rows: Row[]) {
  const [first, ...others] = rows.map(({ variant, observed, bytes, ms, ...response }) => response)
  return others.every((response) => isDeepStrictEqual(response, first))
}

function isCase(value: unknown): value is Case {
  if (!exactRecord(value, ['id', 'category', 'rows']) || !Array.isArray(value.rows)) return false
  const rows = Array.from<unknown>(value.rows)
  if (rows.length !== variants.length) return false
  if (!rows.every((row, index): row is Row => isRow(row, variants[index] ?? ''))) return false
  return (
    isLabel(value.id) &&
    isLabel(value.category) &&
    rows.every((row) => fitsBudget(row) && hasCoherentCoverage(row) && hasCoherentPositions(row)) &&
    new Set(rows.map(({ hit5 }) => hit5 === null)).size === 1 &&
    hasSameResponse(rows.slice(variants.indexOf('V8')))
  )
}

/** Recompute the native summary, where each profile is also compared with the previous one. */
function summarize(cases: Case[]) {
  return variants.map((variant, index) => {
    const rows = cases.flatMap((entry) => entry.rows.slice(index, index + 1))
    const count = (matches: (row: Row) => boolean) => rows.filter(matches).length
    const countChanged = (complete: boolean) =>
      cases.filter(
        (entry) =>
          entry.rows[index]?.complete5 === complete &&
          entry.rows[index - 1]?.complete5 === !complete,
      ).length
    const sums = summedKeys.map((key): [string, number] => {
      return [key, rows.reduce((total, row) => total + row[key], 0)]
    })
    return {
      variant,
      cases: rows.length,
      eligible: count(({ hit5 }) => hit5 !== null),
      hit5: count(({ hit5 }) => hit5 === true),
      complete5: count(({ complete5 }) => complete5 === true),
      noEvidence: count(({ hit5 }) => hit5 === null),
      noHitsWhenAbsent: count(({ hit5, empty }) => hit5 === null && empty),
      observed: count(({ observed }) => observed),
      ...Object.fromEntries(sums),
      gained: countChanged(true),
      lost: countChanged(false),
    }
  })
}

function parseStudy(value: unknown) {
  const message = 'Invalid history study'
  requireThat(exactRecord(value, ['protocol', 'corpus', 'summary', 'observations']), message)
  const { corpus, summary, observations } = value
  requireThat(value.protocol === studyProtocol && Array.isArray(observations), message)
  const cases = Array.from<unknown>(observations)
  requireThat(cases.length >= 1 && cases.length <= maxCases, message)
  requireThat(cases.every(isCase), 'Invalid history case')
  requireThat(new Set(cases.map(({ id }) => id)).size === cases.length, 'Repeated history case')
  requireThat(isDeepStrictEqual(summary, summarize(cases)), 'Mismatched history summary')
  return { corpus, cases }
}

/** Keep gaps in the population, but leave them out of the graded run. */
function parseSnapshot(value: unknown) {
  requireThat(exactRecord(value, ['revision', 'study']), 'Invalid history snapshot')
  const { corpus, cases } = parseStudy(value.study)
  const graded = cases.map(({ id, category, rows }) => {
    const passed = rows.find(({ variant }) => variant === comparedVariant)?.complete5 ?? null
    return { id, category, passed }
  })
  return {
    cases,
    population: graded.map(({ id, category, passed }) => [id, category, passed !== null]),
    run: {
      revision: value.revision,
      corpus,
      policy,
      rows: graded.flatMap(({ id, passed }) =>
        passed === null ? [] : [{ id: digest(id), passed }],
      ),
    },
  }
}

/**
 * Compare complete evidence in five positions, under the V10 profile, between two native studies of
 * the same corpus. `total` counts eligible cases. `gaps` counts cases without required evidence,
 * which are neither right nor wrong here. Any lost case is a regression, even when gains offset it.
 *
 * The checks find inconsistent reports. They cannot prove that a study came from the declared
 * revision, because a coherent forgery would also pass.
 *
 * @throws When the input is malformed or the studies are not comparable. Messages never quote it.
 */
export function compareHistory(input: unknown) {
  const message = 'Invalid history input'
  requireThat(isPlainData(input, maxDepth), message)
  requireThat(exactRecord(input, ['protocol', 'baseline', 'candidate']), message)
  requireThat(input.protocol === protocol, message)
  const baseline = parseSnapshot(input.baseline)
  const candidate = parseSnapshot(input.candidate)
  requireThat(
    isDeepStrictEqual(baseline.population, candidate.population),
    'Mismatched history population',
  )
  requireThat(baseline.run.rows.length > 0, 'No eligible history case')
  const comparison = compareRegression({
    protocol: regressionProtocol,
    baseline: baseline.run,
    candidate: candidate.run,
  })
  requireThat(
    baseline.cases.every(({ rows }, index) =>
      hasSameRequirement([...rows, ...(candidate.cases[index]?.rows ?? [])]),
    ),
    'Mismatched history evidence',
  )
  const cases = baseline.cases.length
  return { ...comparison, protocol, cases, gaps: cases - comparison.total }
}
