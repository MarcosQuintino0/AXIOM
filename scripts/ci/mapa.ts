/** Join what every part of a complete run recorded into the map of one system. */
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'

import type { TestMap, Use } from './plan.ts'

/** The build mirrors src: what a test used in dist stands for its origin. */
export function origins(path: string) {
  if (path !== 'dist' && !path.startsWith('dist/')) return [path]
  const copy = 'src' + path.slice('dist'.length)
  const source = copy.replace(/\.(?:js|js\.map|d\.ts|d\.ts\.map)$/, '.ts')
  return source === copy ? [copy] : [copy, source]
}

/** Lines are "test, kind, path". A line that does not fit means the record cannot be trusted. */
function parse(line: string) {
  const [test = '', kind = '', path, ...rest] = line.split('\t')
  if (!/^[LMDRX]$/.test(kind) || !path || rest.length || !test.startsWith('tests/'))
    throw new Error('Invalid record: ' + line)
  // type rationale: the letter was checked right above; a loaded module is also a use.
  return { test, path, kind: (kind === 'M' ? 'L' : kind) as 'L' | 'D' | 'R' | 'X' }
}

/** The map of one system, from the records of all its parts. */
export function join(records: string[], sha: string): TestMap {
  const tests = new Map<string, { L: Set<string>; D: Set<string>; R: Set<string>; X?: string }>()
  for (const line of records.flatMap((record) => record.split('\n')).filter(Boolean)) {
    const { test, kind, path } = parse(line)
    const use = tests.get(test) ?? { L: new Set(), D: new Set(), R: new Set() }
    tests.set(test, use)
    if (kind === 'X') use.X = path
    else for (const origin of origins(path)) use[kind].add(origin)
  }
  if (!tests.size) throw new Error('Nothing was recorded')
  const uses = [...tests].sort().map(([test, use]): [string, Use] => {
    const sorted = { L: [...use.L].sort(), D: [...use.D].sort(), R: [...use.R].sort() }
    return [test, { ...sorted, ...(use.X && { X: use.X }) }]
  })
  return { sha, tests: Object.fromEntries(uses) }
}

function main(folder: string, output: string, sha: string) {
  const found = globSync(folder.replaceAll('\\', '/') + '/**/uso-*.tsv')
  const map = join(
    found.map((file) => readFileSync(file, 'utf8')),
    sha,
  )
  mkdirSync(dirname(output), { recursive: true })
  writeFileSync(output, JSON.stringify(map))
  const uses = Object.values(map.tests)
  const opaque = uses.filter((use) => use.X).length
  console.log('Mapa de ' + uses.length + ' testes, ' + opaque + ' com processo que não vê.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder, output] = process.argv.slice(2)
  if (!folder || !output) throw new Error('Uso: node scripts/ci/mapa.ts PASTA ARQUIVO')
  main(folder, output, process.env.GITHUB_SHA ?? '')
}
