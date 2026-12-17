import assert from 'node:assert/strict'
import { compileFunction } from 'node:vm'

import ts from 'typescript'

/** Exercise our generated specs with explicitly supplied framework doubles. */
export function loadGenerated(
  source: string | undefined,
  dependencies: Record<string, unknown> = {},
) {
  assert.ok(source)
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2024 },
  })
  const exports = {}
  const requireModule = (name: string) => {
    assert.ok(Object.hasOwn(dependencies, name), 'Unexpected import ' + name)
    return dependencies[name]
  }
  compileFunction(outputText, ['exports', 'require'])(exports, requireModule)
  return exports
}
