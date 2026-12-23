import type { inventoryCases } from '../standards/inventory.js'
import type {
  CaseReference,
  Manifest,
  ResolvedCase,
  ResolvedRule,
  Rule,
  RuleFinding,
} from './model.js'
import { entryState } from './paths.js'

type Inventory = ReturnType<typeof inventoryCases>

interface Context {
  inventory: Inventory
  document: string
  findings: RuleFinding[]
}

function blocker(context: Context, code: string, message: string, at: Partial<RuleFinding>) {
  context.findings.push({ severity: 'blocker', code, message, ...at })
}

function review(context: Context, code: string, message: string, at: Partial<RuleFinding>) {
  context.findings.push({ severity: 'review', code, message, ...at })
}

function specProblem({ selection, specs }: Inventory, spec: string) {
  const { project, specRoot } = selection
  if (specRoot !== '.' && !spec.startsWith(specRoot + '/'))
    return ['spec-outside-root', 'The cited spec is outside the selected spec root'] as const
  if (specs.includes(spec)) return undefined
  const state = entryState(project, spec)
  if (state === 'unsafe')
    return ['linked-path', 'The cited spec is linked or is not a regular file'] as const
  return state === 'missing'
    ? (['missing-spec', 'The cited spec does not exist'] as const)
    : (['unrecognized-spec', 'The runner inventory does not include the cited file'] as const)
}

function missingCase(context: Context, { id, spec }: CaseReference, rule: string) {
  const elsewhere = context.inventory.cases.filter((item) => item.id === id)
  const at = { rule, file: spec }
  if (elsewhere.length) {
    const files = [...new Set(elsewhere.map((item) => item.file))].sort().join(', ')
    blocker(context, 'case-in-other-spec', 'Case ' + id + ' is declared in ' + files, at)
  } else {
    const message =
      'Case ' +
      id +
      ' was not found in a literal title of the cited spec; check spelling and syntax'
    blocker(context, 'case-not-found', message, at)
  }
}

function resolveCase(context: Context, reference: CaseReference, rule: string): ResolvedCase {
  const { id, spec } = reference
  const unconfirmed: ResolvedCase = { id, spec, state: 'unconfirmed' }
  const problem = specProblem(context.inventory, spec)
  if (problem) {
    blocker(context, problem[0], problem[1], { rule, file: spec })
    return unconfirmed
  }
  const matching = context.inventory.cases.filter((item) => item.id === id)
  if (matching.length > 1) {
    blocker(context, 'ambiguous-case', 'Multiple declarations of case ' + id, { rule, file: spec })
    return unconfirmed
  }
  const declared = matching.filter((item) => item.file === spec)
  if (!declared.length) {
    missingCase(context, reference, rule)
    return unconfirmed
  }
  if (!declared.some((item) => item.excluded)) return { id, spec, state: 'found' }
  review(context, 'excluded-case', 'Case ' + id + ' has a pending or conditional exclusion', {
    rule,
    file: spec,
  })
  return { id, spec, state: 'excluded' }
}

function checkRepeatedCases(context: Context, rule: Rule) {
  const seen = new Set<string>()
  for (const { id, spec } of rule.cases) {
    const key = JSON.stringify([id.toLowerCase(), spec])
    if (seen.has(key))
      blocker(context, 'duplicate-case', 'Case ' + id + ' is repeated in this rule', {
        rule: rule.code,
        file: spec,
      })
    seen.add(key)
  }
}

function checkSource(context: Context, { code, source }: Rule) {
  if (!source.path) return true
  const state = entryState(context.inventory.selection.project, source.path)
  if (state === 'file') return true
  const at = { rule: code, file: source.path }
  if (state === 'unsafe')
    blocker(context, 'linked-path', 'The source path is linked or is not a regular file', at)
  else blocker(context, 'missing-source', 'The source file does not exist', at)
  return false
}

function checkDocumentConflict(context: Context, { code, source, cases }: Rule) {
  const cited = [source.path, ...cases.map((item) => item.spec)]
  const document = context.document.toLowerCase()
  if (cited.some((path) => path?.toLowerCase() === document))
    blocker(context, 'document-conflict', 'The document would overwrite a cited source or spec', {
      rule: code,
      file: context.document,
    })
}

function resolveRule<T extends Rule>(context: Context, rule: T): Omit<T, 'cases'> & ResolvedRule {
  checkRepeatedCases(context, rule)
  checkDocumentConflict(context, rule)
  const sourceFound = checkSource(context, rule)
  const cases = rule.cases.map((item) => resolveCase(context, item, rule.code))
  const at = { rule: rule.code }
  if (!cases.length) {
    review(context, 'uncovered-rule', 'The rule has no linked case', at)
    return { ...rule, cases, sourceFound, mapping: 'uncovered' }
  }
  if (rule.gap)
    review(context, 'stale-gap', 'The rule cites cases and still declares a gap reason', at)
  const mapping = cases.every((item) => item.state === 'found') ? 'mapped' : 'pending'
  return { ...rule, cases, sourceFound, mapping }
}

function checkDuplicateCodes(context: Context, rules: Rule[]) {
  const seen = new Set<string>()
  for (const { code } of rules) {
    const key = code.toLowerCase()
    if (seen.has(key))
      blocker(context, 'duplicate-code', 'The rule code is repeated, ignoring letter case', {
        rule: code,
      })
    seen.add(key)
  }
}

function checkUncitedCases(context: Context, rules: Rule[]) {
  const cited = new Set(rules.flatMap((rule) => rule.cases.map((item) => item.id)))
  const reported = new Set<string>()
  for (const { id, file } of context.inventory.cases) {
    const key = JSON.stringify([id, file])
    if (cited.has(id) || reported.has(key)) continue
    reported.add(key)
    review(context, 'uncited-case', 'No rule code cites case ' + id, { file })
  }
}

/** Compare the manifest with the static spec inventory and the cited files, without writing. */
export function resolveRules<T extends Rule>(
  manifest: Omit<Manifest, 'rules'> & { rules: T[] },
  inventory: Inventory,
) {
  const findings: RuleFinding[] = inventory.problems.map(({ severity, code, message, file }) => ({
    severity: severity === 'blocker' ? 'blocker' : 'review',
    code,
    message,
    file,
  }))
  const context = { inventory, document: manifest.document, findings }
  checkDuplicateCodes(context, manifest.rules)
  const rules = manifest.rules.map((rule) => resolveRule(context, rule))
  checkUncitedCases(context, manifest.rules)
  return { rules, findings }
}
