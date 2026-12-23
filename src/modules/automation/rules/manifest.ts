import { requireThat as check } from '../../../core/shared/assertions.js'
import { CASE_ID } from '../case-id.js'
import { fields, list, relativePath, text } from '../input-fields.js'
import type { CaseReference, Manifest, Rule, RuleSource } from './model.js'

const MAX_RULES = 2000
const MAX_CASES = 500

/** Validate the source of a rule, splitting the optional anchor from its path. */
export function source(value: unknown, where: string): RuleSource {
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

/** Validate one case citation: a well formed ID and a safe spec path. */
export function caseReference(value: unknown, where: string): CaseReference {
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
