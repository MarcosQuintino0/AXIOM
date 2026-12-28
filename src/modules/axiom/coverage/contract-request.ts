/** What one operation of an OpenAPI or Swagger contract says about its request. */
import { safeLabel } from '../../../context/safety.js'
import { isRecord } from '../../../contracts/record.js'
import { isSensitiveName } from '../../automation/api/hints/safe-value.js'
import { documentReader } from '../../automation/api/references.js'
import { exactJson } from './contract-decimal.js'
import { fieldOf, isNote, type Json, type Place, unclearField } from './contract-field.js'
import type { Field, Location } from './contract-values.js'

type Reader = ReturnType<typeof documentReader>

/** A part of the request that could not be read, in words for people. */
export interface Doubt {
  kind: 'unread-body' | 'unread-parameters'
  missing: string
}
export interface Request {
  fields: Field[]
  codes: string[]
  doubts: Doubt[]
}
export interface Contract {
  paths: Json
  read: Reader
}
interface Reading {
  fields: Field[]
  doubts: string[]
}

const maxFields = 200
const maxParts = 200

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** The body after joining the parts of `allOf`. */
interface Parts {
  properties: Map<string, unknown[]>
  required: Set<string>
  doubts: Set<string>
  visits: number
  /** Some part refuses names that it does not know. */
  sealed: boolean
}

const objectKeys = new Set(['type', 'properties', 'required', 'allOf', 'additionalProperties'])

/** What one part says beyond its list of fields. */
function noteShape(schema: Json, parts: Parts) {
  for (const key of Object.keys(schema))
    if (!isNote(key) && !objectKeys.has(key)) parts.doubts.add(`usa ${safeLabel(key, 40)}`)
  const types = Array.isArray(schema.type) ? listOf(schema.type) : [schema.type ?? 'object']
  if (!types.includes('object')) parts.doubts.add('não é um objeto com campos')
  if (schema.additionalProperties === false) parts.sealed = true
}

function collect(source: unknown, read: Reader, parts: Parts) {
  parts.visits += 1
  const schema = parts.visits > maxParts ? undefined : read(source)
  if (!isRecord(schema)) {
    parts.doubts.add('uma parte da descrição não pôde ser lida')
    return
  }
  noteShape(schema, parts)
  const properties = isRecord(schema.properties) ? schema.properties : {}
  for (const [name, definition] of Object.entries(properties))
    parts.properties.set(name, [...(parts.properties.get(name) ?? []), read(definition)])
  const required = listOf(schema.required).filter((name) => typeof name === 'string')
  for (const name of required) parts.required.add(name)
  for (const part of listOf(schema.allOf)) if (parts.visits <= maxParts) collect(part, read, parts)
}

function bodyField(name: string, definitions: readonly unknown[], parts: Parts): Field {
  const required = parts.required.has(name)
  const place: Place = { name, required, location: 'body', partial: parts.doubts.size > 0 }
  const texts = new Set(definitions.map((item) => JSON.stringify(item)))
  // No part cancels another one, so none of them alone is the whole rule.
  if (texts.size > 1)
    return unclearField(place, 'aparece com descrições diferentes em mais de uma parte do corpo')
  return fieldOf(place, definitions[0])
}

function schemaFields(source: unknown, read: Reader): Reading {
  const parts: Parts = {
    ...{ properties: new Map<string, unknown[]>(), required: new Set<string>() },
    ...{ doubts: new Set<string>(), visits: 0, sealed: false },
  }
  collect(source, read, parts)
  const { properties, required, doubts } = parts
  if (parts.sealed && parts.visits > 1) doubts.add('junta allOf com additionalProperties false')
  // A required name without a description still has to be sent.
  for (const name of required) if (!properties.has(name)) properties.set(name, [])
  if (!properties.size && !doubts.size) doubts.add('nenhum campo está descrito')
  if (properties.size > maxFields)
    doubts.add(`tem ${properties.size} campos, e só os primeiros ${maxFields} foram lidos`)
  return {
    fields: [...properties].slice(0, maxFields).map(([name, list]) => bodyField(name, list, parts)),
    doubts: [...doubts],
  }
}

/** The JSON body of OpenAPI 3. Other formats are announced, because their fields can differ. */
function bodyFields(source: unknown, read: Reader): Reading {
  const body = read(source)
  const content = isRecord(body) && isRecord(body.content) ? body.content : {}
  const names = Object.keys(content)
  const json = names.find((name) => /^application\/json\s*(?:;|$)/i.test(name))
  const others = names.filter((name) => name !== json).map((name) => safeLabel(name, 60))
  const also = others.length ? [`também descreve ${others.join(', ')}, que não foi lido`] : []
  const media = json === undefined ? undefined : content[json]
  if (!isRecord(media)) return { fields: [], doubts: ['não há um corpo em JSON descrito', ...also] }
  const { fields, doubts } = schemaFields(media.schema, read)
  return { fields, doubts: [...doubts, ...also] }
}

interface Parameter {
  name: string
  place: string
  entry: Json
}

function parameterOf(entry: unknown): Parameter | undefined {
  if (!isRecord(entry) || typeof entry.name !== 'string') return undefined
  return typeof entry.in === 'string' ? { name: entry.name, place: entry.in, entry } : undefined
}

function parameterKey({ name, place }: Parameter) {
  // Names of headers ignore case, and a request has only one body.
  const known = place === 'header' ? name.toLowerCase() : name
  return JSON.stringify([place, place === 'body' ? '' : known])
}

/** Parameters in force. One of the operation replaces the same one of the address. */
function parametersOf(lists: readonly unknown[], read: Reader) {
  const found = new Map<string, Parameter>()
  let unread = 0
  for (const list of lists) {
    if (list !== undefined && !Array.isArray(list)) unread += 1
    for (const item of listOf(list)) {
      const parameter = parameterOf(read(item))
      if (!parameter) {
        unread += 1
        continue
      }
      found.set(parameterKey(parameter), parameter)
    }
  }
  return { parameters: [...found.values()], unread }
}

const locations: ReadonlyMap<string, Location> = new Map(
  (['query', 'header', 'cookie', 'formData', 'path'] as const).map((name) => [name, name]),
)
const parameterKeys = new Set([
  ...['name', 'in', 'required', 'schema', 'style', 'explode'],
  ...['allowReserved', 'allowEmptyValue', 'collectionFormat'],
])

/** Reasons why the refusal of a parameter may not have the code of invalid data. */
function parameterReasons({ name, entry }: Parameter, location: Location) {
  const secret = isSensitiveName(name) && location !== 'formData'
  return [
    ...(secret ? ['parece uma credencial, e a recusa pode ter outro código'] : []),
    ...(location === 'path'
      ? ['faz parte do endereço, e um valor recusado pode responder como endereço inexistente']
      : []),
    ...(entry.allowEmptyValue === true ? ['usa allowEmptyValue'] : []),
  ]
}

function parameterField(parameter: Parameter, read: Reader): Field[] {
  const { name, place, entry } = parameter
  const location = locations.get(place)
  if (!location) return []
  // Swagger 2.0 writes the restrictions in the parameter itself.
  const own = Object.fromEntries(Object.entries(entry).filter(([key]) => !parameterKeys.has(key)))
  const schema = entry.schema === undefined ? own : read(entry.schema)
  const { readOnly: _, ...field } = fieldOf(
    { name, required: entry.required === true, location },
    schema,
  )
  const restricted = Object.keys(field.limits).length > 0 || field.enumSize || field.pattern
  // Every address has variable parts. Only a declared restriction is worth a question.
  if (location === 'path' && !restricted) return []
  const reasons = [...(field.reasons ?? []), ...parameterReasons(parameter, location)]
  return [{ ...field, reasons, review: reasons.length > 0 }]
}

function answerCodes(value: unknown) {
  if (!isRecord(value)) return []
  return Object.keys(value)
    .filter((key) => /^(?:[1-5](?:\d\d|XX)|default)$/u.test(key))
    .sort()
}

/** Read a contract once. Undefined means that it has no operations to read. */
export function openContract(content: string): Contract | undefined {
  try {
    const document = exactJson(content)
    if (!isRecord(document) || !isRecord(document.paths)) return undefined
    return { paths: document.paths, read: documentReader(document) }
  } catch (error) {
    // The map already announces a contract that is not valid JSON.
    if (error instanceof SyntaxError) return undefined
    throw error
  }
}

function doubtList(body: readonly string[], unread: number): Doubt[] {
  const list: Doubt[] = []
  if (body.length)
    list.push({
      kind: 'unread-body',
      missing: `O corpo do pedido não foi calculado por inteiro. Motivo: ${body.join('; ')}.`,
    })
  if (unread)
    list.push({
      kind: 'unread-parameters',
      missing: `O contrato tem parâmetros que não puderam ser lidos. Quantidade: ${unread}.`,
    })
  return list
}

/** Everything that one operation declares about its request, and what could not be read. */
export function requestOf(
  { paths, read }: Contract,
  path: string,
  method: string,
): Request | undefined {
  const endpoint = Object.hasOwn(paths, path) ? read(paths[path]) : undefined
  const operation = isRecord(endpoint) ? endpoint[method.toLowerCase()] : undefined
  if (!isRecord(endpoint) || !isRecord(operation)) return undefined
  const { parameters, unread } = parametersOf([endpoint.parameters, operation.parameters], read)
  const legacy = parameters.find(({ place }) => place === 'body')
  let body: Reading = { fields: [], doubts: [] }
  if (legacy) body = schemaFields(legacy.entry.schema, read)
  else if (operation.requestBody !== undefined) body = bodyFields(operation.requestBody, read)
  const strange = parameters.filter(({ place }) => place !== 'body' && !locations.has(place)).length
  return {
    fields: [...body.fields, ...parameters.flatMap((item) => parameterField(item, read))],
    codes: answerCodes(operation.responses),
    doubts: doubtList(body.doubts, unread + strange),
  }
}
