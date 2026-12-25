import ts from 'typescript'

import { at, calls, type Syntax, syntaxProblem } from './ast.js'
import { inspectSources, selectProject } from './files.js'
import { specParser } from './fixtures.js'
import type { Finding, Location } from './model.js'
import { checkDeclaration } from './names.js'
import { PARAMETER_CODES } from './parameters.js'
import { runnerControl } from './runner.js'

/** A case found by static analysis. `file` is always the spec that registers it. */
export interface DeclaredCase extends Location {
  id: string
  excluded: boolean
  /** Case data item behind a parameterized registration. */
  data?: Location
}

type Profile = ReturnType<typeof selectProject>['profile']

function within(node: ts.Node, scope: ts.Node) {
  for (let current: ts.Node | undefined = node; current; current = current.parent)
    if (current === scope) return true
  return false
}

/**
 * Collect what each skip or fixme call reaches: the declaration itself, or the enclosing suite,
 * case or file when the call only annotates it. A conditional annotation also counts, because
 * static analysis cannot tell when it applies.
 */
function exclusionScopes(parsed: Syntax, profile: Profile) {
  const scopes: ts.Node[] = []
  for (const call of calls(parsed.source)) {
    const control = runnerControl(call, parsed, profile)
    if (!control?.excluded) continue
    let scope: ts.Node = call
    while (!control.registration && scope !== parsed.source) {
      scope = scope.parent
      if (ts.isCallExpression(scope) && runnerControl(scope, parsed, profile)?.registration) break
    }
    scopes.push(scope)
  }
  return scopes
}

function declaredCases(parsed: Syntax, profile: Profile, problems: Finding[]) {
  const cases: DeclaredCase[] = []
  const scopes = exclusionScopes(parsed, profile)
  for (const call of calls(parsed.source)) {
    const notes: Finding[] = []
    const { declared, expanded } = checkDeclaration(call, parsed, profile, notes)
    problems.push(...notes.filter(({ code }) => PARAMETER_CODES.has(code)))
    const found = expanded ?? (declared ? [declared] : [])
    if (!found.length) continue
    const excluded = scopes.some((scope) => within(call, scope))
    for (const { id, spec, location } of found) {
      const item = { ...at(parsed.source, call.getStart()), id, excluded }
      cases.push(spec ? { ...item, data: location } : item)
    }
  }
  return cases
}

/** List literal case IDs that static analysis finds, together with unreadable or misplaced entries. */
export function inventoryCases(cwd: string, options: Parameters<typeof selectProject>[1]) {
  const selection = selectProject(cwd, options)
  const problems: Finding[] = []
  const sources = inspectSources(selection, problems)
  const parse = specParser(selection.project, selection.profile, selection.specRoot)
  const cases = sources.flatMap((source) => {
    const parsed = { ...parse(source), caseTags: selection.caseTags }
    const problem = syntaxProblem(parsed)
    if (!problem) return declaredCases(parsed, selection.profile, problems)
    problems.push(problem)
    return []
  })
  return { selection, specs: sources.map(({ file }) => file), cases, problems }
}
