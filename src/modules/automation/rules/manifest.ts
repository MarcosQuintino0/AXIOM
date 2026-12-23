import { safeRelative } from '../../../context/safety.js'
import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { CASE_ID } from '../case-id.js'
import type { CaseReference, Manifest, Rule, RuleSource } from './model.js'

const MAX_RULES = 2000
const MAX_CASES = 500
const UNSAFE_TEXT = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u

function fields(value: unknown, where: string, required: string[], optional: string[] = []) {
  check(isRecord(value), where + ' must be an object')
  const allowed = new Set([...required, ...optional])
  const unknown = Object.keys(value).find((key) => !allowed.has(key))
  check(unknown === undefined, where + ' has an unknown field: ' + unknown)
  const missing = required.find((key) => !Object.hasOwn(value, key))
  check(missing === undefined, where + ' requires the field ' + missing)
  return value
}

function text(value: unknown, where: string, max: number) {
  check(
    typeof value === 'string' && value.trim() && value.length <= max && !UNSAFE_TEXT.test(value),
    where + ' must be a single line of 1 to ' + max + ' characters without control characters',
  )
  return value.trim()
}

function relativePath(value: unknown, where: string) {
  const declared = text(value, where, 500)
  const path = safeRelative(declared)
  check(
    path,
    where +
      ' must be a relative path inside the project without private names (e.g. .env, token, password, secret)',
  )
  return path
}

function list(value: unknown, where: string, max: number): unknown[] {
  check(Array.isArray(value) && value.length <= max, where + ' must be a list of up to ' + max)
  return value
}

function source(value: unknown, where: string): RuleSource {
  const data = fields(value, where, ['title', 'revision'], ['path'])
  const result: RuleSource = {
    title: text(data.title, where + '.title', 200),
    revision: text(data.revision, where + '.revision', 80),
  }
  if (data.path === undefined) return result
  const declared = text(data.path, where + '.path', 700)
  const split = declared.indexOf('#')
  result.path = relativePath(split < 0 ? declared : declared.slice(0, split), where + '.path')
  if (split >= 0) result.anchor = text(declared.slice(split + 1), where + '.path anchor', 200)
  return result
}

function caseReference(value: unknown, where: string): CaseReference {
  const data = fields(value, where, ['id', 'spec'])
  const id = text(data.id, where + '.id', 240)
  check(CASE_ID.test(id), where + '.id is not a valid case ID')
  return { id, spec: relativePath(data.spec, where + '.spec') }
}

function rule(value: unknown, where: string): Rule {
  const data = fields(value, where, ['code', 'description', 'source', 'cases'], ['area', 'gap'])
  const result: Rule = {
    code: text(data.code, where + '.code', 80),
    description: text(data.description, where + '.description', 600),
    source: source(data.source, where + '.source'),
    cases: list(data.cases, where + '.cases', MAX_CASES).map((item, index) =>
      caseReference(item, where + '.cases[' + index + ']'),
    ),
  }
  if (data.area !== undefined) result.area = text(data.area, where + '.area', 120)
  if (data.gap !== undefined) result.gap = text(data.gap, where + '.gap', 600)
  return result
}

/** Validate the whole manifest and throw on the first field that breaks the format. */
export function parseManifest(value: unknown): Manifest {
  const data = fields(value, 'manifest', ['schema', 'title', 'document', 'rules'])
  check(data.schema === 1, 'manifest.schema must be 1')
  const document = relativePath(data.document, 'manifest.document')
  check(
    document.startsWith('docs/') && document.endsWith('.md'),
    'manifest.document must be a .md file under docs/',
  )
  const rules = list(data.rules, 'manifest.rules', MAX_RULES)
  check(rules.length, 'manifest.rules must list at least one rule')
  return {
    title: text(data.title, 'manifest.title', 160),
    document,
    rules: rules.map((item, index) => rule(item, 'manifest.rules[' + index + ']')),
  }
}
