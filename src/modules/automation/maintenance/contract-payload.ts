import { isRecord } from '../../../contracts/record.js'
import { type Location, report, type Risk, unionNames } from './contract-changes.js'
import { equivalent, expand, type Side } from './contract-equal.js'
import { compareSchema, type Context, unresolved } from './contract-schema.js'

const jsonMedia = /^application\/(?:[\w.+-]*\+)?json\s*(?:;.*)?$/iu
const statusCode = /^(?:[1-5](?:\d\d|XX)|default)$/u

type Media = { json: Map<string, unknown>; other: Record<string, unknown> }

/** A response, body or media object that could be read, following local references. */
function readable(side: Side, value: unknown): Record<string, unknown> | undefined {
  const target = expand(side, value)
  if (!isRecord(target) || Object.hasOwn(target, '$ref') || Object.hasOwn(target, '$target')) return
  return target
}

/** Report an unreadable value only when the two sides differ there. */
function compareUnread(context: Context, first: unknown, second: unknown, at: Location): void {
  const defaults = at.place !== 'response'
  if (!equivalent(context, { first, second }, defaults)) unresolved(context, at)
}

/** Report a body difference at a location. */
function bodyChanged(context: Context, at: Location, risk: Risk, detail: string): void {
  report(context.emit, at, { kind: 'body-changed', risk, detail })
}

function mediaOf(body: Record<string, unknown>): Media {
  const result: Media = { json: new Map(), other: {} }
  if (!isRecord(body.content)) {
    if (body.content !== undefined) result.other.content = body.content
    return result
  }
  for (const [name, value] of Object.entries(body.content)) {
    if (jsonMedia.test(name))
      result.json.set((name.split(';')[0] ?? '').trim().toLowerCase(), value)
    else result.other[name] = value
  }
  return result
}

function compareMedia(context: Context, first: unknown, second: unknown, at: Location): void {
  const before = readable(context.left, first)
  const after = readable(context.right, second)
  if (!before || !after) {
    compareUnread(context, first, second, at)
    return
  }
  const { schema: previous, ...previousRest } = before
  const { schema: next, ...nextRest } = after
  compareSchema(context, { first: previous, second: next }, at)
  if (!equivalent(context, { first: previousRest, second: nextRest }))
    bodyChanged(context, at, 'ambiguous', 'A codificação do corpo mudou.')
}

function compareContent(
  context: Context,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  at: Location,
): void {
  const previous = mediaOf(before)
  const next = mediaOf(after)
  compareUnread(context, { content: previous.other }, { content: next.other }, at)
  for (const name of unionNames(previous.json.keys(), next.json.keys())) {
    if (!previous.json.has(name)) {
      bodyChanged(context, at, 'compatible', 'Um formato JSON foi adicionado.')
    } else if (!next.json.has(name)) {
      bodyChanged(context, at, 'breaking', 'Um formato JSON foi removido.')
    } else compareMedia(context, previous.json.get(name), next.json.get(name), at)
  }
}

function without(value: Record<string, unknown>, ...names: string[]) {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !names.includes(key)))
}

function reportBodyPresence(context: Context, after: unknown, at: Location): void {
  if (after === undefined) {
    bodyChanged(context, at, 'ambiguous', 'O corpo da requisição foi removido.')
    return
  }
  const body = expand(context.right, after)
  const needed = isRecord(body) && body.required === true
  const detail = needed
    ? 'Um corpo obrigatório foi adicionado.'
    : 'Um corpo opcional foi adicionado.'
  bodyChanged(context, at, needed ? 'breaking' : 'compatible', detail)
}

/** Compare two request body objects, either of which may be absent. */
export function compareRequest(
  context: Context,
  first: unknown,
  second: unknown,
  at: Location,
): void {
  if (first === undefined && second === undefined) return
  if (first === undefined || second === undefined) {
    reportBodyPresence(context, second, at)
    return
  }
  const before = readable(context.left, first)
  const after = readable(context.right, second)
  if (!before || !after) {
    compareUnread(context, first, second, at)
    return
  }
  const needed = after.required === true
  if ((before.required === true) !== needed) {
    const detail = needed ? 'O corpo passou a ser obrigatório.' : 'O corpo passou a ser opcional.'
    bodyChanged(context, at, needed ? 'breaking' : 'compatible', detail)
  }
  compareContent(context, before, after, at)
  const rest = {
    first: without(before, 'content', 'required'),
    second: without(after, 'content', 'required'),
  }
  if (!equivalent(context, rest))
    bodyChanged(context, at, 'ambiguous', 'Outra regra do corpo mudou.')
}

function compareResponse(context: Context, first: unknown, second: unknown, at: Location): void {
  const before = readable(context.left, first)
  const after = readable(context.right, second)
  if (!before || !after) {
    compareUnread(context, first, second, at)
    return
  }
  compareContent(context, before, after, at)
  const rest = { first: without(before, 'content'), second: without(after, 'content') }
  if (!equivalent(context, rest, false))
    bodyChanged(context, at, 'ambiguous', 'Os cabeçalhos ou vínculos mudaram.')
}

function statuses(responses: Record<string, unknown> | undefined): Map<string, unknown> {
  return new Map(Object.entries(responses ?? {}).filter(([status]) => statusCode.test(status)))
}

/** Compare the declared response statuses and their JSON bodies. */
export function compareResponses(
  context: Context,
  first: unknown,
  second: unknown,
  at: Location,
): void {
  const before = readable(context.left, first)
  const after = readable(context.right, second)
  if ((first !== undefined && !before) || (second !== undefined && !after)) {
    compareUnread(context, first, second, { ...at, place: 'response' })
    return
  }
  const previous = statuses(before)
  const next = statuses(after)
  for (const status of unionNames(previous.keys(), next.keys())) {
    const location: Location = { ...at, place: 'response', status }
    if (!previous.has(status)) {
      const detail = 'Um status de resposta surgiu.'
      report(context.emit, location, { kind: 'status-added', risk: 'ambiguous', detail })
    } else if (!next.has(status)) {
      const detail = 'Um status de resposta saiu.'
      report(context.emit, location, { kind: 'status-removed', risk: 'breaking', detail })
    } else compareResponse(context, previous.get(status), next.get(status), location)
  }
}
