import { requireThat as check } from '../../../core/shared/assertions.js'
import { namedOptions } from '../options.js'
import type { RulesOptions } from './run.js'

const USAGE =
  'Expected rules render|check --project DIRECTORY --manifest RELATIVE.json [--profile playwright|cypress|api] [--spec-root RELATIVE_DIRECTORY]'
const OPTIONS = ['--project', '--manifest', '--profile', '--spec-root']

function optionsOf(args: string[]): RulesOptions {
  const [operation, ...rest] = args
  check(operation === 'render' || operation === 'check', USAGE)
  const values = namedOptions(rest, OPTIONS, USAGE)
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
  const { runManifest } = await import('./run.js')
  return runManifest(root, options)
}
