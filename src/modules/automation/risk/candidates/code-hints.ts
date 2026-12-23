import { isRecord } from '../../../../core/shared/assertions.js'
import { accepted, declared, printable, type RawClaim, records } from './hinted.js'
import { LOCATIONS } from './types.js'

const CONSTRAINTS = new Set([
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'multipleOf',
  'pattern',
  'format',
])

export interface CodeClaim {
  endpoint?: string
  claim?: RawClaim
  doubt?: string
}

function doubts(hint: Record<string, unknown>, constraint: string) {
  const omitted = printable(hint.omitted)
  const listed: unknown[] = Array.isArray(hint.ambiguity) ? hint.ambiguity : []
  const ambiguity = listed.map((item) => printable(item))
  return [
    ...(omitted ? ['O valor de ' + constraint + ' não foi publicado (' + omitted + ').'] : []),
    ...ambiguity.flatMap((item) => (item ? ['Pista ambígua em ' + constraint + ': ' + item] : [])),
  ]
}

function codeSource(hint: Record<string, unknown>): RawClaim['sources'][number] {
  const line = Number(hint.line)
  return {
    origin: 'code',
    source: printable(hint.sourceId, 500) ?? 'code',
    ...(Number.isSafeInteger(line) && line >= 1 && { line }),
    authority: 'pending',
  }
}

/** The limit a hint declares, or the doubt raised when the plan has no equivalent for it. */
function limitOf(hint: Record<string, unknown>, constraint: string) {
  const value = hint.value
  if (CONSTRAINTS.has(constraint) && value !== null && value !== undefined)
    return accepted([[constraint, value]])
  const flag = constraint === 'required' || constraint === 'nullable'
  const doubt = 'A pista ' + constraint + ' não tem limite equivalente. Qual é a regra?'
  return { constraints: {}, pending: flag || hint.omitted ? [] : [doubt] }
}

function rawClaim(hint: Record<string, unknown>, location: string, name: string): RawClaim {
  const constraint = printable(hint.constraint, 40) ?? 'restrição'
  const { constraints, pending } = limitOf(hint, constraint)
  return {
    location,
    name,
    type: 'unknown',
    required: constraint === 'required' ? declared(hint.value) : 'unknown',
    nullable: constraint === 'nullable' ? declared(hint.value) : 'unknown',
    constraints,
    sources: [codeSource(hint)],
    pending: [...pending, ...doubts(hint, constraint)],
  }
}

function fromValidator(hint: Record<string, unknown>): CodeClaim[] {
  const name = printable(hint.field)
  const location = LOCATIONS.find((known) => known === hint.location)
  const endpoints = records(hint.operations).flatMap(({ method, path }) => {
    const text = printable(path, 400)
    return typeof method === 'string' && text ? [method.toUpperCase() + ' ' + text] : []
  })
  if (!name || !location || !endpoints.length) {
    const label = (name ?? 'sem nome') + ' (' + (printable(hint.sourceId) ?? 'code') + ')'
    return [{ doubt: 'Pista de código sem operação ou local provado: ' + label }]
  }
  const claim = rawClaim(hint, location, name)
  return endpoints.map((endpoint) => ({ endpoint, claim }))
}

/** Claims from the unreviewed validator hints of a discovery report. */
export function codeClaims(report: Record<string, unknown>): CodeClaim[] {
  const hints = isRecord(report.codeHints) ? report.codeHints : {}
  const truncated = hints.validatorsTruncated || hints.routesTruncated
  return [
    ...records(hints.validators).flatMap(fromValidator),
    ...(truncated ? [{ doubt: 'As pistas de código foram cortadas. O que ficou de fora?' }] : []),
  ]
}
