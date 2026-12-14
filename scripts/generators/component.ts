import { format } from 'prettier'

import { skillFiles } from './skill.js'
import { codeFiles } from './source.js'
import type { ComponentKind, Files } from './types.js'

const forbidden = /^(?:con|aux|prn|nul|com[0-9]|lpt[0-9])$/
const kebab = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

function validateName(kind: ComponentKind, name: string) {
  if (name.length > 63 || !kebab.test(name) || forbidden.test(name)) {
    throw new Error('Expected a portable lowercase kebab-case name of at most 63 characters')
  }
  if (kind === 'skill' && !/^qa-[a-z]/.test(name)) {
    throw new Error('Expected a skill name such as qa-jornada')
  }
}

/** Build and format all files in memory before the first filesystem change. */
export async function componentFiles(args: readonly string[]): Promise<Files> {
  const [kind, name] = args
  if (
    args.length !== 2 ||
    !name ||
    (kind !== 'skill' && kind !== 'tool' && kind !== 'module' && kind !== 'integration')
  ) {
    throw new Error('Usage: create-component <skill|tool|module|integration> <name>')
  }
  validateName(kind, name)
  const files = kind === 'skill' ? skillFiles(name) : codeFiles(kind, name)
  for (const [path, source] of Object.entries(files)) {
    files[path] = path.endsWith('.ts')
      ? await format(source, {
          parser: 'typescript',
          semi: false,
          singleQuote: true,
          printWidth: 100,
        })
      : source.trim() + '\n'
  }
  return files
}
