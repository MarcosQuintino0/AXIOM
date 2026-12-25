/** Quick local check before pushing: dependencies, build, verifiers and linked tests. */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import { git } from '../engineering/base.js'
import { repository } from './plan.js'

const LIMIT = 40
export const checks = [
  // docs:check also compiles the distribution.
  'docs:check',
  'typecheck',
  'lint',
  'format:check',
  'lint:docs',
  'validar:skills',
  'tools:check',
  'lint:policy',
  'lint:integrity',
]

/** The lockfile repeats the declared dependencies of the package. */
export function lockMatches(pkg: unknown, lock: unknown) {
  const packages = isRecord(lock) ? lock.packages : undefined
  const root = isRecord(packages) ? packages[''] : undefined
  if (!isRecord(pkg) || !isRecord(root)) return false
  const fields = ['dependencies', 'devDependencies', 'engines']
  return fields.every((field) => isDeepStrictEqual(pkg[field], root[field]))
}

const importPattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g

function source(file: string) {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

/** Whether a test reaches one of the files through its static imports. */
export function imports(test: string, files: Set<string>, read = source) {
  const seen = new Set<string>()
  const pending = [test]
  for (let file = pending.pop(); file; file = pending.pop()) {
    if (files.has(file)) return true
    if (seen.has(file)) continue
    seen.add(file)
    for (const [, specifier = ''] of (read(file) ?? '').matchAll(importPattern)) {
      const path = posix.join(posix.dirname(file), specifier)
      const options = [path.replace(/\.js$/, '.ts'), path, path + '.ts', path + '/index.ts']
      const next = options.find((option) => files.has(option) || read(option) !== undefined)
      if (next) pending.push(next)
    }
  }
  return false
}

/** Keep the local run small. The CI, which has the map, covers whatever does not fit here. */
export function localTests(files: string[], tests: string[], read = source) {
  const changed = new Set(files)
  const linked = tests.filter((test) => imports(test, changed, read))
  if (linked.length <= LIMIT) return { files: linked, partial: false }
  return { files: tests.filter((test) => changed.has(test)), partial: true }
}

function changed() {
  const base = git('.', 'merge-base', 'HEAD', 'origin/develop')
  const tracked = git('.', 'diff', '--name-only', '--no-renames', base, '--')
  const untracked = git('.', 'ls-files', '--others', '--exclude-standard')
  return (tracked + '\n' + untracked).split('\n').filter(Boolean)
}

function step(label: string, args: string[]) {
  console.log('\n== ' + label)
  const child = spawnSync(process.execPath, args, { stdio: 'inherit' })
  check(child.status === 0, 'Falhou: ' + label)
}

function main() {
  const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'))
  check(
    lockMatches(read('package.json'), read('package-lock.json')),
    'package-lock.json fora de sincronia com package.json. Rode npm install.',
  )
  const npm = process.env.npm_execpath
  check(npm, 'Rode com npm run antes-de-enviar')
  for (const name of checks) step(name, [npm, 'run', '--silent', name])
  const run = localTests(changed(), repository().tests)
  if (run.partial) console.log('\nMudança ampla: aqui só os testes alterados. A CI roda o resto.')
  if (run.files.length)
    step('testes ligados (' + run.files.length + ')', [
      '--import',
      import.meta.resolve('tsx'),
      '--test',
      '--test-concurrency=1',
      ...run.files,
    ])
  console.log('\nPronto para enviar.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
