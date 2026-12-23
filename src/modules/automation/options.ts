import { requireThat as check } from '../../core/shared/assertions.js'

/** Read `--name value` pairs, refusing unknown, repeated, blank or missing values with `usage`. */
export function namedOptions(args: string[], allowed: readonly string[], usage: string) {
  const values = new Map<string, string>()
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index]
    const value = args[index + 1]
    check(name && allowed.includes(name) && !values.has(name), usage)
    check(value && value.trim() && !value.startsWith('--'), usage)
    values.set(name, value)
  }
  return values
}
