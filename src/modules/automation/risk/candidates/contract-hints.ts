import { isRecord } from '../../../../core/shared/assertions.js'
import { accepted, declared, isScalar, printable, type RawClaim, records } from './hinted.js'
import { FIELD_TYPES, LOCATIONS } from './types.js'

const DOUBTS: readonly [key: string, question: string][] = [
  ['review', 'O esquema é composto ou referenciado. Quais regras valem?'],
  ['patternOmitted', 'O padrão existe, mas não foi publicado. Qual é?'],
  ['enumOmitted', 'A lista de valores existe, mas não foi publicada. Qual é?'],
  ['enumTruncated', 'A lista de valores foi cortada. Quais faltam?'],
]

/** Constraint entries of one hinted schema, and whether its enumeration was published. */
function entriesOf(shape: Record<string, unknown>) {
  const entries: [string, unknown][] = isRecord(shape.limits) ? Object.entries(shape.limits) : []
  for (const key of ['format', 'pattern']) {
    if (typeof shape[key] === 'string') entries.push([key, shape[key]])
  }
  const values = shape.enum
  const listed = Array.isArray(values) && values.every(isScalar)
  if (listed) entries.push(['enum', values])
  return { entries, listed }
}

function claim(
  shape: Record<string, unknown>,
  place: { location: string; name: string },
  source: string,
): RawClaim {
  const { entries, listed } = entriesOf(shape)
  const { constraints, pending } = accepted(entries)
  if (Number(shape.enumSize) > 0 && !listed)
    pending.push('O campo tem uma lista de valores não publicada. Quais são?')
  return {
    ...place,
    type: FIELD_TYPES.find((type) => type === shape.type) ?? 'unknown',
    required: declared(shape.required),
    nullable: declared(shape.nullable),
    constraints,
    sources: [{ origin: 'contract', source, authority: 'pending' }],
    pending: [...pending, ...DOUBTS.flatMap(([key, question]) => (shape[key] ? [question] : []))],
  }
}

interface Imported {
  fields: RawClaim[]
  pending: string[]
}

function parameterClaims(hints: Record<string, unknown>, source: string, found: Imported) {
  const own = records(hints.operationParameters)
  const key = (item: Record<string, unknown>) => String(item.location) + ':' + String(item.name)
  const overridden = new Set(own.map(key))
  const shared = records(hints.pathParameters).filter((item) => !overridden.has(key(item)))
  for (const item of [...shared, ...own]) {
    const name = printable(item.name)
    const location = LOCATIONS.find((known) => known === item.location)
    if (name && location && location !== 'body')
      found.fields.push(claim(item, { location, name }, source))
    else found.pending.push('Há um parâmetro que não pôde ser lido. Qual é a regra dele?')
  }
}

function bodyClaims(body: Record<string, unknown>, source: string, found: Imported) {
  const fields = records(body.fields)
  for (const item of fields) {
    const name = printable(item.field)
    if (name) found.fields.push(claim(item, { location: 'body', name }, source))
    else found.pending.push('Há um campo do corpo sem nome publicável. Qual é a regra dele?')
  }
  if (body.fieldsTruncated) found.pending.push('A lista de campos do corpo foi cortada.')
  if (body.review || !fields.length)
    found.pending.push('O corpo pode ter composição ou outros campos além dos lidos. Quais?')
}

/** Claims and doubts taken from the OpenAPI constraints of one discovered source. */
export function contractClaims(hints: Record<string, unknown>, source: string): Imported {
  const found: Imported = { fields: [], pending: [] }
  parameterClaims(hints, source, found)
  if (isRecord(hints.body)) bodyClaims(hints.body, source, found)
  if (hints.parametersTruncated) found.pending.push('A lista de parâmetros foi cortada.')
  return found
}
