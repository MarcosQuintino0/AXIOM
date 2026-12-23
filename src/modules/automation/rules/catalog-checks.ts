import type { CatalogManifest, CatalogRule, Expectation, RuleFinding } from './model.js'

interface Declared {
  rule: CatalogRule
  value: Expectation['value']
}

function sameSource(first: CatalogRule, second: CatalogRule) {
  const identity = ({ source }: CatalogRule) =>
    JSON.stringify([source.title, source.revision, source.path, source.anchor])
  return identity(first) === identity(second)
}

function related(first: CatalogRule, second: CatalogRule) {
  if (first.domain === second.domain || sameSource(first, second)) return true
  const cited = new Set(first.cases.map((item) => JSON.stringify([item.id, item.spec])))
  return second.cases.some((item) => cited.has(JSON.stringify([item.id, item.spec])))
}

function divergence(
  rule: CatalogRule,
  { key, value }: Expectation,
  earlier: Declared[],
): RuleFinding | undefined {
  const other = earlier.find(
    (item) => item.value !== value && (item.rule === rule || related(item.rule, rule)),
  )
  if (!other) return undefined
  const own = other.rule === rule
  const where = own ? 'in the same rule' : 'in rule ' + other.rule.code
  return {
    severity: own ? 'blocker' : 'review',
    code: 'divergent-expectation',
    message: 'Expectation "' + key + '" has a different value ' + where,
    rule: rule.code,
  }
}

function expectationFindings(rules: CatalogRule[]) {
  const byKey = new Map<string, Declared[]>()
  const findings: RuleFinding[] = []
  for (const rule of rules)
    for (const expected of rule.expected ?? []) {
      const key = expected.key.toLowerCase()
      const earlier = byKey.get(key) ?? []
      const found = divergence(rule, expected, earlier)
      if (found) findings.push(found)
      earlier.push({ rule, value: expected.value })
      byKey.set(key, earlier)
    }
  return findings
}

function conflict(message: string, file: string, rule?: string): RuleFinding {
  return { severity: 'blocker', code: 'document-conflict', message, file, ...(rule && { rule }) }
}

// The `schema: 1` resolver already reports a `document` that collides with a source or a spec.
function fileConflicts({ document, coverage, references, rules }: CatalogManifest, input: string) {
  const fold = (path: string) => path.toLowerCase()
  const generated = [coverage, ...(references ? [references] : [])]
  const specs = new Set(rules.flatMap((rule) => rule.cases.map((item) => fold(item.spec))))
  const findings = [document, ...generated]
    .filter((path) => fold(path) === fold(input))
    .map((path) => conflict('A generated file would overwrite the manifest', path))
  for (const { code, source, cases } of rules) {
    const cited = new Set(cases.map((item) => fold(item.spec)))
    if (source.path) cited.add(fold(source.path))
    const taken = generated.find((path) => cited.has(fold(path)))
    if (taken)
      findings.push(conflict('A generated file would overwrite a source or spec', taken, code))
    if (source.path && (fold(source.path) === fold(input) || specs.has(fold(source.path))))
      findings.push(conflict('The rule source cannot be the manifest or a spec', source.path, code))
  }
  return findings
}

/** Findings that only `schema: 2` declares: open questions, divergences and file collisions. */
export function catalogFindings(manifest: CatalogManifest, input: string): RuleFinding[] {
  const pending = manifest.rules
    .filter((rule) => rule.pending)
    .map((rule): RuleFinding => ({
      severity: 'review',
      code: 'pending-rule',
      message: 'The rule declares an open question',
      rule: rule.code,
    }))
  return [...fileConflicts(manifest, input), ...expectationFindings(manifest.rules), ...pending]
}
