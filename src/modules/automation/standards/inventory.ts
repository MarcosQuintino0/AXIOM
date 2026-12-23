import ts from 'typescript'

import { at, calls, type Syntax, syntaxProblem } from './ast.js'
import { inspectSources, selectProject } from './files.js'
import { specParser } from './fixtures.js'
import type { Finding, Location } from './model.js'
import { checkDeclaration } from './names.js'
import { runnerControl } from './runner.js'

interface DeclaredCase extends Location {
  id: string
  excluded: boolean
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

function declaredCases(parsed: Syntax, profile: Profile) {
  const cases: DeclaredCase[] = []
  const scopes = exclusionScopes(parsed, profile)
  for (const call of calls(parsed.source)) {
    const { declared } = checkDeclaration(call, parsed, profile, [])
    if (!declared) continue
    const excluded = scopes.some((scope) => within(call, scope))
    cases.push({ ...at(parsed.source, call.getStart()), id: declared.id, excluded })
  }
  return cases
}

/** List literal case IDs that static analysis finds, together with unreadable or misplaced entries. */
export function inventoryCases(cwd: string, options: Parameters<typeof selectProject>[1]) {
  const selection = selectProject(cwd, options)
  const problems: Finding[] = []
  const sources = inspectSources(selection, problems)
  const parse = specParser(selection.project, selection.profile)
  const cases = sources.flatMap((source) => {
    const parsed = parse(source)
    const problem = syntaxProblem(parsed)
    if (!problem) return declaredCases(parsed, selection.profile)
    problems.push(problem)
    return []
  })
  return { selection, specs: sources.map(({ file }) => file), cases, problems }
}
