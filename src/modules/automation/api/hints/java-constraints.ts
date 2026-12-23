import type { Annotation, JavaMember } from './java-model.js'
import { joined, literalNumber, literalString, type Token } from './lexer.js'
import { publishText } from './safe-value.js'
import type { Constraint, HintValue, Omission } from './types.js'

type Kind = 'string' | 'items' | 'primitive' | 'unknown'
type Entry = [string, HintValue, (Omission | undefined)?]
type Reader = (annotation: Annotation, field: JavaMember) => Entry[]

const collections = new Set(['List', 'Set', 'Collection', 'Map'])
const primitives = new Set(['int', 'long', 'short', 'byte', 'float', 'double', 'boolean', 'char'])
const validationPackages = ['jakarta.validation.', 'javax.validation.', 'org.hibernate.validator.']

function typeKind(type: Token[]): Kind {
  const names = type.map((token) => token.text)
  const head = names[0] ?? ''
  if (names.includes('[') || collections.has(head)) return 'items'
  if (head === 'String' || head === 'CharSequence') return 'string'
  return primitives.has(head) ? 'primitive' : 'unknown'
}

function numeric(name: string, tokens: Token[] | undefined): Entry {
  const value = tokens ? literalNumber(tokens) : undefined
  return value === undefined ? [name, null, 'non-literal'] : [name, value]
}

function decimal(annotation: Annotation, inclusive: string, exclusive: string): Entry[] {
  const open = joined(annotation.args.get('inclusive') ?? []) === 'false'
  const text = literalString(annotation.args.get('value') ?? [])
  const value =
    text !== undefined && /^-?\d{1,30}(?:\.\d{1,30})?$/u.test(text) ? Number(text) : null
  const name = open ? exclusive : inclusive
  return [value === null ? [name, null, 'non-literal'] : [name, value]]
}

function size(annotation: Annotation, field: JavaMember): Entry[] {
  const kind = typeKind(field.type)
  const suffix = kind === 'string' ? 'Length' : kind === 'items' ? 'Items' : 'Size'
  return ['min', 'max'].flatMap((bound) => {
    const tokens = annotation.args.get(bound)
    return tokens ? [numeric(bound + suffix, tokens)] : []
  })
}

function pattern(annotation: Annotation, field: JavaMember): Entry[] {
  const text = literalString(annotation.args.get('regexp') ?? [])
  if (text === undefined) return [['pattern', null, 'non-literal']]
  const published = publishText(field.name, text, 200)
  return [['pattern', published.value, published.omitted ?? undefined]]
}

const present: Entry[] = [
  ['required', true],
  ['nullable', false],
]
const readers = new Map<string, Reader>([
  ['NotNull', () => present],
  ['NotBlank', () => [...present, ['notBlank', true]]],
  ['NotEmpty', () => [...present, ['notEmpty', true]]],
  ['Size', size],
  ['Min', (annotation) => [numeric('minimum', annotation.args.get('value'))]],
  ['Max', (annotation) => [numeric('maximum', annotation.args.get('value'))]],
  ['DecimalMin', (annotation) => decimal(annotation, 'minimum', 'exclusiveMinimum')],
  ['DecimalMax', (annotation) => decimal(annotation, 'maximum', 'exclusiveMaximum')],
  ['Positive', () => [['exclusiveMinimum', 0]]],
  ['PositiveOrZero', () => [['minimum', 0]]],
  ['Negative', () => [['exclusiveMaximum', 0]]],
  ['NegativeOrZero', () => [['maximum', 0]]],
  ['Pattern', pattern],
  ['Email', () => [['format', 'email']]],
])

function originDoubt(name: string, imports: string[]) {
  const explicit = imports.find((entry) => entry.endsWith('.' + name))
  if (explicit)
    return validationPackages.some((prefix) => explicit.startsWith(prefix))
      ? []
      : ['non-validation-import']
  const wildcard = imports.some((entry) => /^(?:jakarta|javax)\.validation\..*\*$/u.test(entry))
  return wildcard ? [] : ['annotation-origin-unverified']
}

function doubts(annotation: Annotation, field: JavaMember, entry: Entry) {
  const found: string[] = []
  if (annotation.args.has('groups')) found.push('validation-groups')
  if (entry[2] === 'non-literal') found.push('non-literal-value')
  if (/Size$/u.test(entry[0])) found.push('size-kind-unknown')
  if (entry[0] === 'required' && typeKind(field.type) === 'primitive') found.push('primitive-type')
  if (field.annotations.some((other) => other.name === 'JsonProperty')) found.push('alias-declared')
  return found
}

function fromAnnotation(
  annotation: Annotation,
  field: JavaMember,
  imports: string[],
  extra: string[],
): Constraint[] {
  const entries = readers.get(annotation.name)?.(annotation, field) ?? []
  const origin = entries.length ? originDoubt(annotation.name, imports) : []
  return entries.map((entry) => ({
    line: annotation.line,
    constraint: entry[0],
    value: entry[1],
    omitted: entry[2] ?? null,
    ambiguity: [...origin, ...extra, ...doubts(annotation, field, entry)],
  }))
}

/** Translate the validation annotations of one field or parameter into unreviewed constraints. */
export function javaConstraints(field: JavaMember, imports: string[]): Constraint[] {
  const direct = field.annotations.flatMap((annotation) =>
    fromAnnotation(annotation, field, imports, []),
  )
  const nested = field.elementAnnotations.flatMap((annotation) =>
    fromAnnotation(annotation, field, imports, ['type-argument-constraint']),
  )
  return [...direct, ...nested]
}
