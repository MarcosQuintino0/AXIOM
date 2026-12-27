/**
 * Which tests reach a changed file through their static imports. Each source is read at most once
 * per run, absences included, and nothing survives the run.
 */
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'

const importPattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g

export type Read = (file: string) => string | undefined

/** Text of a file, or nothing when it cannot be read. */
export function source(file: string) {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

/** Remember what was read, including what does not exist. */
export function once(read: Read): Read {
  const seen = new Map<string, string | undefined>()
  return (file) => {
    if (!seen.has(file)) seen.set(file, read(file))
    return seen.get(file)
  }
}

/** Files imported by one source. A changed file counts even if it no longer exists. */
function dependencies(file: string, changed: Set<string>, read: Read) {
  const found: string[] = []
  for (const [, specifier = ''] of (read(file) ?? '').matchAll(importPattern)) {
    const path = posix.join(posix.dirname(file), specifier)
    const options = [path.replace(/\.js$/, '.ts'), path, path + '.ts', path + '/index.ts']
    const next = options.find((option) => changed.has(option) || read(option) !== undefined)
    if (next) found.push(next)
  }
  return found
}

/** Walk the graph of all tests once, keeping who imports each file. */
function importers(tests: string[], changed: Set<string>, read: Read) {
  const reverse = new Map<string, string[]>()
  const seen = new Set<string>()
  const pending = [...tests]
  for (let file = pending.pop(); file; file = pending.pop()) {
    // A changed file already settles whoever reaches it.
    if (seen.has(file) || changed.has(file)) continue
    seen.add(file)
    for (const next of dependencies(file, changed, read)) {
      const users = reverse.get(next)
      if (users) users.push(file)
      else reverse.set(next, [file])
      pending.push(next)
    }
  }
  return reverse
}

/** Every file that is changed or imports, directly or not, a changed one. */
export function reaching(tests: string[], changed: Set<string>, read: Read = source) {
  const reverse = importers(tests, changed, once(read))
  const found = new Set(changed)
  const pending = [...changed]
  for (let file = pending.pop(); file; file = pending.pop())
    for (const user of reverse.get(file) ?? [])
      if (!found.has(user)) {
        found.add(user)
        pending.push(user)
      }
  return found
}
