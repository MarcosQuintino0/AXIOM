import { joined, literalNumber, literalString, splitTop, type Token } from './lexer.js'
import { type Call, parseCall } from './python-model.js'
import { publishText } from './safe-value.js'
import type { Constraint, HintValue, Omission } from './types.js'

export type Kind = 'string' | 'items' | 'primitive' | 'unknown'

export interface Declared {
  name: string
  line: number
  annotation: Token[]
  initial: Token[] | undefined
}

export interface Annotated {
  core: string[]
  nullable: boolean
  anything: boolean
  markers: Call[]
}

const markerNames = new Set(['Field', 'Query', 'Path', 'Body', 'Header', 'Cookie', 'Form', 'File'])
const itemTypes = new Set(['list', 'List', 'set', 'Set', 'dict', 'Dict', 'tuple', 'Sequence'])
const scalarTypes = new Set(['int', 'float', 'bool', 'Decimal', 'datetime', 'date', 'time', 'UUID'])
const knownTypes = new Set([...itemTypes, ...scalarTypes, 'str', 'bytes', 'EmailStr', 'Any'])
const bounds = new Map([
  ['ge', 'minimum'],
  ['gt', 'exclusiveMinimum'],
  ['le', 'maximum'],
  ['lt', 'exclusiveMaximum'],
  ['multiple_of', 'multipleOf'],
])
const lengths = new Map([
  ['min_length', 'min'],
  ['max_length', 'max'],
  ['min_items', 'min'],
  ['max_items', 'max'],
])
const aliases = ['alias', 'validation_alias', 'serialization_alias']

/** Read a FastAPI or Pydantic parameter call such as `Field(...)` or `Query(...)`. */
export function marker(tokens: Token[] | undefined) {
  const call = tokens && parseCall(tokens)
  return call && markerNames.has(call.callee.split('.').at(-1) ?? '') ? call : undefined
}

function subscript(tokens: Token[]) {
  const open = tokens.findIndex((token) => token.text === '[')
  if (open < 1 || tokens.at(-1)?.text !== ']') return undefined
  const head = tokens[open - 1]?.text ?? ''
  return { head, args: splitTop(tokens.slice(open + 1, -1), ',') }
}

type Subscript = ReturnType<typeof subscript>

function annotatedType(args: Token[][], depth: number): Annotated {
  const inner = annotationOf(args[0] ?? [], depth + 1)
  const found = args.slice(1).flatMap((part) => marker(part) ?? [])
  return { ...inner, markers: [...inner.markers, ...found] }
}

function unionMembers(tokens: Token[], wrapper: Subscript) {
  if (wrapper?.head === 'Optional') return { members: wrapper.args, optional: true, union: true }
  if (wrapper?.head === 'Union') return { members: wrapper.args, optional: false, union: true }
  const members = splitTop(tokens, '|')
  return { members, optional: false, union: members.length > 1 }
}

function plainHead(tokens: Token[], wrapper: ReturnType<typeof subscript>) {
  return wrapper?.head ?? joined(tokens).split('.').at(-1) ?? ''
}

/** Unwrap Optional, Union, "| None" and Annotated without evaluating any type. */
export function annotationOf(tokens: Token[], depth = 0): Annotated {
  const single = splitTop(tokens, '|').length === 1 && depth < 5
  const wrapper = single ? subscript(tokens) : undefined
  if (wrapper?.head === 'Annotated') return annotatedType(wrapper.args, depth)
  const { members, optional, union } = unionMembers(tokens, wrapper)
  const present = members.filter((part) => joined(part) !== 'None')
  const nullable = optional || present.length < members.length
  const [only, ...others] = present
  if (only && union && depth < 5) {
    const inner = annotationOf(only, depth + 1)
    const core = [...inner.core, ...others.map((part) => joined(part))]
    return { ...inner, core, nullable: nullable || inner.nullable }
  }
  const head = plainHead(tokens, wrapper)
  return { core: [head], nullable, anything: head === 'Any', markers: [] }
}

/** Classify the single declared type, which decides what a length limit counts. */
export function kindOf(core: string[]): Kind {
  const [head = '', ...rest] = core
  if (rest.length) return 'unknown'
  if (head === 'str' || head === 'EmailStr') return 'string'
  if (itemTypes.has(head)) return 'items'
  return scalarTypes.has(head) ? 'primitive' : 'unknown'
}

type Entry = [string, HintValue, (Omission | undefined)?]

function keywordEntry(field: string, key: string, tokens: Token[], kind: Kind): Entry[] {
  const bound = bounds.get(key)
  const side = lengths.get(key)
  const name = bound ?? (side ? side + (kind === 'items' ? 'Items' : 'Length') : undefined)
  if (name) {
    const value = literalNumber(tokens)
    return [value === undefined ? [name, null, 'non-literal'] : [name, value]]
  }
  if (key !== 'pattern' && key !== 'regex') return []
  const text = literalString(tokens)
  if (text === undefined) return [['pattern', null, 'non-literal']]
  const published = publishText(field, text, 200)
  return [['pattern', published.value, published.omitted ?? undefined]]
}

function initialValue(field: Declared, found: Call | undefined, inDefault: boolean) {
  if (!found) return field.initial
  const own = found.keywords.get('default') ?? found.positional[0]
  return inDefault ? own : (field.initial ?? own)
}

function typeDoubts(type: Annotated, models: ReadonlySet<string>) {
  const unknown = type.core.filter((name) => !knownTypes.has(name) && !models.has(name))
  const constrained = type.core.some((name) => /^con(?:int|str|float|list|decimal)\b/u.test(name))
  return [
    ...(type.anything ? ['any-type'] : []),
    ...(constrained
      ? ['constrained-type-not-read']
      : unknown.length
        ? ['type-alias-possible']
        : []),
  ]
}

/** A declaration is required when nothing supplies a value: no factory and at most `...`. */
function isRequired(found: Call | undefined, initial: Token[] | undefined) {
  if (found?.keywords.has('default_factory')) return false
  return initial === undefined || joined(initial) === '...'
}

/** Describe requiredness and nullability separately, plus the literal limits of one declaration. */
export function pythonConstraints(field: Declared, models: ReadonlySet<string>): Constraint[] {
  const type = annotationOf(field.annotation)
  const assigned = marker(field.initial)
  const found = assigned ?? type.markers[0]
  const initial = initialValue(field, found, assigned !== undefined)
  const required = isRequired(found, initial)
  const keywords = [...type.markers, ...(assigned ? [assigned] : [])].flatMap((call) => [
    ...call.keywords,
  ])
  const entries: Entry[] = [
    ['required', found?.callee.endsWith('Path') ? true : required],
    ['nullable', type.nullable || type.anything],
    ...(required ? [] : [['default', true] satisfies Entry]),
    ...keywords.flatMap(([key, tokens]) =>
      keywordEntry(field.name, key, tokens, kindOf(type.core)),
    ),
  ]
  const shared = typeDoubts(type, models)
  if (keywords.some(([key]) => aliases.includes(key))) shared.push('alias-declared')
  return entries.map(([constraint, value, omitted]) => ({
    line: field.line,
    constraint,
    value,
    omitted: omitted ?? null,
    ambiguity: [...shared, ...(omitted === 'non-literal' ? ['non-literal-value'] : [])],
  }))
}

/** Split a `name: annotation = initial` declaration. */
export function declaration(tokens: Token[]): Declared | undefined {
  const [name, colon] = tokens
  if (name?.type !== 'name' || colon?.text !== ':') return undefined
  const [annotation = [], ...rest] = splitTop(tokens.slice(2), '=')
  const initial = rest.length ? rest.flat() : undefined
  return { name: name.text, line: name.line, annotation, initial }
}
