import { requireThat as check } from '../../../core/shared/assertions.js'
import { fields, list, relativePath, text } from '../input-fields.js'
import { caseReference, source } from './manifest.js'
import type { CatalogManifest, CatalogRule, Domain, Expectation } from './model.js'

const MAX_RULES = 2000
const MAX_CASES = 500
const MAX_DOMAINS = 200
const MAX_EXPECTED = 100
const IDENTIFIER = /^[a-z][A-Za-z0-9]{0,59}$/
const ALIAS = /^(?=.{1,60}$)[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/
const UNSAFE_VALUE = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u
const FORBIDDEN = new Set(
  (
    'arguments async await break case catch class const constructor continue debugger default ' +
    'delete do else enum eval export extends false finally for function if implements import in ' +
    'instanceof interface let new null of package private protected prototype public return ' +
    'static super switch this throw true try type typeof undefined var void while with yield'
  ).split(' '),
)

function identifier(value: unknown, where: string) {
  const name = text(value, where, 60)
  check(
    IDENTIFIER.test(name) && !FORBIDDEN.has(name),
    where + ' must be a camelCase ASCII identifier that is not a reserved word',
  )
  return name
}

function unique(seen: Set<string>, key: string, where: string) {
  const folded = key.toLowerCase()
  check(!seen.has(folded), where + ' is repeated, ignoring letter case')
  seen.add(folded)
}

function expectation(value: unknown, where: string): Expectation {
  const data = fields(value, where, ['key', 'value'])
  const key = text(data.key, where + '.key', 120)
  const expected = data.value
  if (expected === null || typeof expected === 'boolean') return { key, value: expected }
  if (typeof expected === 'number' && Number.isFinite(expected)) return { key, value: expected }
  check(
    typeof expected === 'string' && expected.length <= 600 && !UNSAFE_VALUE.test(expected),
    where + '.value must be null, a boolean, a finite number or a single line of text',
  )
  return { key, value: expected }
}

function rule(value: unknown, where: string): CatalogRule {
  const required = ['code', 'domain', 'name', 'description', 'source', 'cases']
  const data = fields(value, where, required, ['title', 'alias', 'expected', 'gap', 'pending'])
  const result: CatalogRule = {
    code: text(data.code, where + '.code', 80),
    domain: identifier(data.domain, where + '.domain'),
    name: identifier(data.name, where + '.name'),
    description: text(data.description, where + '.description', 600),
    source: source(data.source, where + '.source'),
    cases: list(data.cases, where + '.cases', MAX_CASES).map((item, index) =>
      caseReference(item, where + '.cases[' + index + ']'),
    ),
  }
  if (data.title !== undefined) result.title = text(data.title, where + '.title', 120)
  if (data.alias !== undefined) {
    result.alias = text(data.alias, where + '.alias', 60)
    check(ALIAS.test(result.alias), where + '.alias must be written in UPPER_SNAKE')
  }
  if (data.expected !== undefined)
    result.expected = list(data.expected, where + '.expected', MAX_EXPECTED).map((item, index) =>
      expectation(item, where + '.expected[' + index + ']'),
    )
  if (data.gap !== undefined) result.gap = text(data.gap, where + '.gap', 600)
  if (data.pending !== undefined) result.pending = text(data.pending, where + '.pending', 600)
  return result
}

function domains(value: unknown): Domain[] {
  const seen = new Set<string>()
  return list(value, 'manifest.domains', MAX_DOMAINS).map((item, index) => {
    const where = 'manifest.domains[' + index + ']'
    const data = fields(item, where, ['key', 'title'])
    const key = identifier(data.key, where + '.key')
    unique(seen, key, where + '.key')
    return { key, title: text(data.title, where + '.title', 120) }
  })
}

function page(value: unknown, where: string) {
  const path = relativePath(value, where)
  check(path.startsWith('docs/') && path.endsWith('.md'), where + ' must be a .md file under docs/')
  return path
}

function references(value: unknown) {
  const path = relativePath(value, 'manifest.references')
  check(
    path.startsWith('src/') && path.endsWith('.ts'),
    'manifest.references must be a .ts file under src/',
  )
  return path
}

function checkIdentities(manifest: CatalogManifest) {
  const known = new Set(manifest.domains.map((domain) => domain.key))
  const codes = new Set<string>()
  const aliases = new Set<string>()
  const names = new Set<string>()
  manifest.rules.forEach((item, index) => {
    const where = 'manifest.rules[' + index + ']'
    check(known.has(item.domain), where + '.domain is not declared in manifest.domains')
    unique(codes, item.code, where + '.code')
    unique(names, item.domain + '.' + item.name, where + '.name')
    if (item.alias) unique(aliases, item.alias, where + '.alias')
  })
}

/** Validate a whole `schema: 2` manifest and throw on the first field that breaks the format. */
export function parseCatalog(value: unknown): CatalogManifest {
  const required = ['schema', 'title', 'document', 'coverage', 'domains', 'rules']
  const data = fields(value, 'manifest', required, ['references'])
  check(data.schema === 2, 'manifest.schema must be 2')
  const rules = list(data.rules, 'manifest.rules', MAX_RULES)
  check(rules.length, 'manifest.rules must list at least one rule')
  const manifest: CatalogManifest = {
    title: text(data.title, 'manifest.title', 160),
    document: page(data.document, 'manifest.document'),
    coverage: page(data.coverage, 'manifest.coverage'),
    domains: domains(data.domains),
    rules: rules.map((item, index) => rule(item, 'manifest.rules[' + index + ']')),
  }
  check(
    manifest.document.toLowerCase() !== manifest.coverage.toLowerCase(),
    'manifest.document and manifest.coverage must be different files',
  )
  if (data.references !== undefined) manifest.references = references(data.references)
  checkIdentities(manifest)
  return manifest
}
