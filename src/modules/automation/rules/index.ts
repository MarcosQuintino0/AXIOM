import { requireThat as check } from '../../../core/shared/assertions.js'
import type { RulesOptions } from './run.js'

const USAGE =
  'Expected rules render|check --project DIRECTORY --manifest RELATIVE.json [--profile playwright|cypress|api] [--spec-root RELATIVE_DIRECTORY]'
const OPTIONS = new Set(['--project', '--manifest', '--profile', '--spec-root'])

function optionsOf(args: string[]): RulesOptions {
  const [operation, ...rest] = args
  check(operation === 'render' || operation === 'check', USAGE)
  const values = new Map<string, string>()
  for (let index = 0; index < rest.length; index += 2) {
    const name = rest[index]
    const value = rest[index + 1]
    check(name && OPTIONS.has(name) && !values.has(name), USAGE)
    check(value && value.trim() && !value.startsWith('--'), USAGE)
    values.set(name, value)
  }
  const path = values.get('--project')
  const manifest = values.get('--manifest')
  check(path && manifest, USAGE)
  const profile = values.get('--profile')
  const specRoot = values.get('--spec-root')
  return {
    operation,
    manifest,
    project: { path, ...(profile && { profile }), ...(specRoot && { specRoot }) },
  }
}

/** Route `automation rules`. The command only reads; the caller decides whether to save the text. */
export async function rulesCommand(root: string, args: string[]): Promise<unknown> {
  const options = optionsOf(args)
  // Loaded on demand because the spec inventory depends on the TypeScript compiler.
  const { runRules } = await import('./run.js')
  return runRules(root, options)
}
