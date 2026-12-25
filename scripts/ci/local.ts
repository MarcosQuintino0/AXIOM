/** Quick local check before pushing: dependencies, build, verifiers and linked tests. */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import { git } from '../engineering/base.js'
import { type Plan, related, repository } from './plan.js'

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

/** Keep the local run small. The CI covers whatever does not fit here. */
export function localTests(files: string[], tests: Plan['tests'], text: string[]) {
  const changed = new Set(files)
  const linked = [...(tests === 'all' ? [] : tests), ...text]
  if (tests !== 'all' && new Set(linked).size <= LIMIT)
    return { files: [...new Set(linked)].sort(), partial: false }
  const own = files.filter((file) => /^tests\/.+\.test\.ts$/.test(file) && changed.has(file))
  return { files: own, partial: true }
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
  const files = changed()
  const all = repository()
  const code = files.filter((file) => !file.endsWith('.md'))
  const linked = code.length ? related(code, all.tests, all.read) : []
  const text = code.length < files.length ? all.textTests : []
  const run = localTests(files, linked, text)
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
