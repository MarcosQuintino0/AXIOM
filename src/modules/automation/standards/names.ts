import ts from 'typescript'

import { CASE_ID, FINAL_CASE_BRACKETS } from '../case-id.js'
import { at, literal, type Syntax, tagOf, withCaseTag } from './ast.js'
import type { Finding, Location, Selection, TestCase } from './model.js'
import { finding } from './model.js'
import { expandTitle, type Expansion } from './parameters.js'
import { runnerControl } from './runner.js'

const SLUG = /^[a-z\d]+(?:-[a-z\d]+)*$/
const ID_SUFFIX = /^(.*?)\s+\[([^[\]]*)\]$/
const PLACEHOLDERS = new Set([
  'test',
  'teste',
  'test case',
  'caso de teste',
  'todo',
  'placeholder',
  'example',
  'exemplo',
  'scenario',
  'cenario',
  'it works',
])
const HEADER_LABELS = /^(scope|escopo|limit|limite|rule|regra|source|fonte)\s*:\s*(.*)$/i
const HEADER_FIELDS = [
  ['Scope', ['scope', 'escopo']],
  ['Limit', ['limit', 'limite']],
  ['Source', ['source', 'fonte', 'rule', 'regra']],
] as const

function specNameProblem(path: string, type: string, generated: boolean) {
  const [domain, name] = path.split('/')
  if (!domain || !name || path !== domain + '/' + name)
    return 'Place the spec in exactly one domain directory under the spec root'
  if (!SLUG.test(domain))
    return 'The domain directory must use lowercase letters, digits and single hyphens'
  const suffix = new RegExp('\\.' + type + '\\.([cm]?[jt]sx?)$')
  const match = suffix.exec(name)
  if (!match) return 'Use the runner suffix .' + type + ' followed by a supported file extension'
  if (generated && match[1] !== 'ts') return 'Generated specs require the .' + type + '.ts suffix'
  if (!SLUG.test(name.replace(suffix, '')))
    return 'The behavior file name must use lowercase letters, digits and single hyphens before the suffix'
  return undefined
}

/** Check the selected suite's file naming convention without inferring domain from prose. */
export function checkFileName(file: string, selection: Selection, notes: Finding[]) {
  const path = file.slice(selection.specRoot.length + 1)
  const type = selection.profile === 'cypress' ? 'cy' : 'spec'
  const message = specNameProblem(path, type, selection.generated)
  if (message) {
    notes.push(
      finding(
        {
          rule: 'QA-01',
          code: 'spec-name',
          severity: 'blocker',
          message,
        },
        { file },
      ),
    )
  }
}

function headerText(source: ts.SourceFile) {
  let offset = 0
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) && !ts.isImportEqualsDeclaration(statement)) break
    offset = statement.end
  }
  const starts = offset ? [0, offset] : [0]
  return starts
    .flatMap((start) => ts.getLeadingCommentRanges(source.text, start) ?? [])
    .flatMap(({ pos, end }) => source.text.slice(pos, end).split(/\r?\n/))
    .map((line) =>
      line
        .replace(/^\s*(?:\/\/|\/\*+|\*+\/?)?\s*/, '')
        .replace(/\s*\*\/$/, '')
        .trim(),
    )
    .filter(Boolean)
}

function fieldValue(raw: string) {
  return raw.replace(/^["'`\s]+|["'`\s]+$/g, '').trim()
}

/** Verify that the purpose, limit, and reference are present in a structured header. */
export function checkHeader(source: ts.SourceFile, notes: Finding[]) {
  const text = headerText(source)
  const fields = new Map<string, string>()
  for (const line of text) {
    const match = HEADER_LABELS.exec(line)
    const [, key, value] = match ?? []
    if (key && value !== undefined) fields.set(key.toLowerCase(), fieldValue(value))
  }
  const file = source.fileName
  if (!fields.size && text.length) {
    notes.push(
      finding(
        {
          rule: 'QA-02',
          code: 'unstructured-header',
          severity: 'review',
          message: 'Verify scope, limit and rule reference in the prose header',
        },
        { file },
      ),
    )
    return
  }
  const problems = HEADER_FIELDS.flatMap(([label, aliases]) => {
    if (aliases.some((alias) => fields.get(alias))) return []
    const problem = aliases.some((alias) => fields.has(alias)) ? 'blank' : 'missing'
    return [label + ' is ' + problem]
  })
  if (problems.length) {
    notes.push(
      finding(
        {
          rule: 'QA-02',
          code: 'missing-header-fields',
          severity: 'blocker',
          message: 'Fill the required spec header fields (' + problems.join(', ') + ')',
        },
        { file },
      ),
    )
  }
}

function caseLabel(title: string) {
  return title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

function suitePath(call: ts.CallExpression, parsed: Syntax, profile: Selection['profile']) {
  const path: string[] = []
  for (let node: ts.Node = call.parent; node !== parsed.source; node = node.parent) {
    if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) continue
    const container = node.parent
    if (!ts.isCallExpression(container)) continue
    const control = runnerControl(container, parsed, profile)
    if (control?.kind === 'suite') {
      const title = literal(container.arguments[0])
      path.unshift(title === undefined ? '#' + container.getStart() : caseLabel(title))
    }
  }
  return path
}

function staticTitle(
  node: ts.Expression | undefined,
  kind: 'suite' | 'case',
  location: Location,
  notes: Finding[],
) {
  const rule = kind === 'case' ? 'QA-04' : 'QA-02'
  const title = literal(node)?.trim()
  if (node && title === undefined) {
    notes.push(
      finding(
        {
          rule: rule,
          code: 'dynamic-title',
          severity: 'review',
          message: 'Verify the title and identity from the runner inventory',
        },
        location,
      ),
    )
    return undefined
  }
  if (!title) {
    notes.push(
      finding(
        {
          rule: rule,
          code: 'empty-title',
          severity: 'blocker',
          message: 'Runner declaration requires a nonempty title',
        },
        location,
      ),
    )
    return undefined
  }
  return title
}

function hasMultipleIds(token: string, prefix: string) {
  const listed = token.split(/[,;|]/)
  if (listed.length > 1 && listed.every((id) => CASE_ID.test(id.trim()))) return true
  const adjacent = FINAL_CASE_BRACKETS.exec(prefix)?.[1]
  return adjacent !== undefined && CASE_ID.test(adjacent) && CASE_ID.test(token)
}

function caseIdProblem(title: string) {
  if (!title.includes('[') && !title.includes(']')) return 'Case title is missing the [ID] suffix'
  const ending = FINAL_CASE_BRACKETS.exec(title)
  const token = ending?.[1]
  if (!ending || token === undefined)
    return 'Close the brackets around the [ID] suffix and place it at the end of the case title'
  const prefix = title.slice(0, ending.index)
  if (!prefix.trim()) return 'Case title is missing a behavioral description before [ID]'
  if (!token.trim()) return 'The case ID inside the brackets is empty'
  if (hasMultipleIds(token, prefix))
    return 'Use one [ID] suffix for each case title. This suffix contains multiple IDs'
  if (!CASE_ID.test(token))
    return 'Case ID must start with a letter or digit and use up to 240 letters, digits, dots, underscores, colons and hyphens'
  if (!/\s$/.test(prefix)) return 'Leave a space before the [ID] suffix'
  return 'Use a single-line behavioral description before the [ID] suffix'
}

function caseIdentity(title: string, location: Location, notes: Finding[]) {
  const [, description, id] = ID_SUFFIX.exec(title) ?? []
  if (!description?.trim() || !id || !CASE_ID.test(id)) {
    notes.push(
      finding(
        {
          rule: 'QA-04',
          code: 'case-id',
          severity: 'blocker',
          message: caseIdProblem(title),
        },
        location,
      ),
    )
    return undefined
  }
  const normalized = caseLabel(description)
  if (PLACEHOLDERS.has(normalized)) {
    notes.push(
      finding(
        {
          rule: 'QA-04',
          code: 'placeholder-title',
          severity: 'blocker',
          message: 'Replace the placeholder with an observable case title',
        },
        location,
      ),
    )
  }
  return { title: normalized, id }
}

function checkSuite(suite: string[], location: Location, notes: Finding[]) {
  if (suite.length) return
  notes.push(
    finding(
      {
        rule: 'QA-02',
        code: 'missing-suite',
        severity: 'blocker',
        message: 'Place the case inside a named runner suite',
      },
      location,
    ),
  )
}

/** Validate every expanded title exactly like a literal one, pointing to its data item. */
function expandedCases(
  expansion: Expansion,
  { location, suite }: { location: Location; suite: string[] },
  notes: Finding[],
): TestCase[] {
  if ('problem' in expansion) {
    const blocks = ['empty-case-list', 'invalid-case-data-syntax']
    const severity = blocks.includes(expansion.problem.code) ? 'blocker' : 'review'
    notes.push(finding({ rule: 'QA-04', ...expansion.problem, severity }, location))
    return []
  }
  return expansion.titles.flatMap((item) => {
    const node = ts.factory.createStringLiteral(item.title)
    const title = staticTitle(node, 'case', item.location, notes)
    const identified = title ? caseIdentity(title, item.location, notes) : undefined
    return identified
      ? [{ ...identified, location: item.location, spec: location.file, suite }]
      : []
  })
}

/** The title followed by the ID of its tag. Without a readable tag the case has no identity. */
function taggedTitle(call: ts.CallExpression, title: string, location: Location, notes: Finding[]) {
  const tag = literal(tagOf(call))
  if (tag?.startsWith('@')) return withCaseTag(title, tag)
  const message = "Write the case ID as a literal tag after the title: { tag: '@BUS-01' }"
  notes.push(finding({ rule: 'QA-04', code: 'case-id', severity: 'blocker', message }, location))
  return undefined
}

function checkTitle(
  call: ts.CallExpression,
  kind: 'suite' | 'case',
  { parsed, profile }: { parsed: Syntax; profile: Selection['profile'] },
  notes: Finding[],
): { declared?: TestCase | undefined; expanded?: TestCase[] } {
  const node = call.arguments[0]
  const location = at(parsed.source, node?.getStart() ?? call.getStart())
  if (kind === 'suite') {
    staticTitle(node, kind, location, notes)
    return {}
  }
  const expansion = literal(node) === undefined ? expandTitle(call, parsed, profile) : undefined
  const written = expansion ? undefined : staticTitle(node, kind, location, notes)
  const title = parsed.caseTags && written ? taggedTitle(call, written, location, notes) : written
  const suite = suitePath(call, parsed, profile)
  checkSuite(suite, location, notes)
  if (expansion) return { expanded: expandedCases(expansion, { location, suite }, notes) }
  const identified = title ? caseIdentity(title, location, notes) : undefined
  return { declared: identified ? { ...identified, location, suite } : undefined }
}

function checkFixtureParameter(call: ts.CallExpression, location: Location, notes: Finding[]) {
  const callback = call.arguments.at(-1)
  if (!callback || !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) return
  const first = callback.parameters[0]
  if (!first || ts.isObjectBindingPattern(first.name)) return
  notes.push(
    finding(
      {
        rule: 'QA-25',
        severity: 'blocker',
        code: 'invalid-fixture-parameter',
        message: 'Playwright requires object destructuring for the first fixture parameter',
      },
      location,
    ),
  )
}

/** Record direct runner declarations and detect focus, exclusion and title issues independently. */
export function checkDeclaration(
  call: ts.CallExpression,
  parsed: Syntax,
  profile: Selection['profile'],
  notes: Finding[],
) {
  const control = runnerControl(call, parsed, profile)
  if (!control) return {}
  const location = at(parsed.source, call.getStart())
  if (profile === 'api' && control.registration && control.kind === 'case')
    checkFixtureParameter(call, location, notes)
  if (control.focused) {
    notes.push(
      finding(
        {
          rule: 'QA-13',
          code: 'focused-test',
          severity: 'blocker',
          message: 'Focused runner declaration can omit other cases',
        },
        location,
      ),
    )
  }
  if (control.excluded) {
    notes.push(
      finding(
        {
          rule: 'QA-14',
          code: 'excluded-test',
          severity: 'review',
          message: 'Check required scope and an approved, current exception for this exclusion',
        },
        location,
      ),
    )
  }
  const titled: ReturnType<typeof checkTitle> = control.registration
    ? checkTitle(call, control.kind, { parsed, profile }, notes)
    : {}
  return {
    registration: control.registration,
    isCase: control.registration && control.kind === 'case',
    declared: titled.declared,
    expanded: titled.expanded,
  }
}

function duplicateNotes(cases: TestCase[], key: (test: TestCase) => string, code: string) {
  const byKey = new Map<string, TestCase[]>()
  for (const item of cases) {
    const identity = key(item)
    const variants = byKey.get(identity)
    if (variants) variants.push(item)
    else byKey.set(identity, [item])
  }
  return [...byKey.values()]
    .filter((variants) => variants.length > 1)
    .flatMap((variants) =>
      variants.map((item) =>
        finding(
          {
            rule: 'QA-04',
            code: code,
            severity: 'blocker',
            message: 'Duplicate case identity (' + variants.length + ' declarations)',
          },
          item.location,
        ),
      ),
    )
}

/** Enforce unique case IDs across all scanned specs, and titles within the same suite and file. */
export function checkDuplicates(cases: TestCase[], notes: Finding[]) {
  notes.push(...duplicateNotes(cases, (item) => item.id.toLowerCase(), 'duplicate-id'))
  notes.push(
    ...duplicateNotes(
      cases,
      (item) => JSON.stringify([item.spec ?? item.location.file, item.suite, item.title]),
      'duplicate-title',
    ),
  )
}
