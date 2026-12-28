/**
 * Which declared test each result of a report belongs to. The repository, the file named by the
 * report and the title have to agree. A result that fits several tests belongs to none of them.
 */
import type { TestResult } from '../junit.js'
import type { KnownTest } from './model.js'

/** Results of one test. Undefined means that the report cannot tell which test they are of. */
export type Assigned = ReadonlyMap<KnownTest, TestResult[] | undefined>

const separator = /\s*(?:›|»|>|::)\s*/g
const scriptFile = /\.(?:[cm]?[jt]s|[jt]sx|py|java)$/i

/** Repository that holds a file, in a comparable form. */
export const repositoryOf = (key: string, path: string) =>
  key.slice(0, -path.length - 1).toLowerCase()

/** The whole name and what follows each separator, longest first, with the groups before it. */
const titlesIn = (name: string) => [
  { title: name, groups: '' },
  ...[...name.matchAll(separator)].map((found) => ({
    title: name.slice(found.index + found[0].length),
    groups: name.slice(0, found.index),
  })),
]

/** File written by the reporter, without the line and the column. */
function fileIn(result: TestResult, groups: string) {
  return [result.file, ...groups.split(separator)]
    .map((part) =>
      part
        .trim()
        .replace(/(?::\d+)+$/, '')
        .replaceAll('\\', '/')
        .replace(/^\.\//, ''),
    )
    .find((part) => scriptFile.test(part))
}

const isAbsolute = (file: string) => /^(?:\/|[a-z]:\/)/i.test(file)

/** Known files that the written one can be. A report may omit the first folders. */
function filesFor(written: string, paths: readonly string[]) {
  if (!isAbsolute(written))
    return paths.filter((path) => path === written || path.endsWith(`/${written}`))
  const inside = paths.filter((path) => written.endsWith(`/${path}`))
  return inside.toSorted((a, b) => b.length - a.length).slice(0, 1)
}

/** Pytest writes the module with dots, and then the classes. */
function isModule(written: string, path: string) {
  const module = path.replace(/\.py$/i, '').replaceAll('/', '.')
  const parts = written.split('.')
  return parts.some((_part, index) => {
    const name = parts.slice(0, index + 1).join('.')
    const classes = parts.slice(index + 1)
    const same = module === name || module.endsWith(`.${name}`)
    return same && classes.every((item) => /^[A-Z]/.test(item))
  })
}

/** Finds the declared tests that one result can be of. */
function ownersIn(tests: readonly KnownTest[]) {
  const byTitle = Map.groupBy(tests, (test) => test.title)
  const paths = [...new Set(tests.map((test) => test.path))]
  const files = new Map<string, string[]>()
  const filesOf = (written: string) => {
    const known = files.get(written) ?? filesFor(written, paths)
    files.set(written, known)
    return known
  }
  const fits = (test: KnownTest, result: TestResult, groups: string) => {
    const written = fileIn(result, groups)
    if (written) return filesOf(written).includes(test.path)
    return !/\.py$/i.test(test.path) || !result.file || isModule(result.file, test.path)
  }
  return (result: TestResult) => {
    for (const { title, groups } of titlesIn(result.name)) {
      const found = byTitle.get(title)?.filter((test) => fits(test, result, groups)) ?? []
      if (found.length) return found
    }
    return []
  }
}

/** Retries and several browsers repeat a test. The name of the browser does not make another. */
const identityOf = ({ file, name }: TestResult) =>
  JSON.stringify([file, name.replace(/^\s*\[[^\]]*\]\s*(?:›|»|>|::)\s*/, '')])

/** Tie the results of one report to the tests declared in its repository. */
export function assignResults(
  tests: readonly KnownTest[],
  results: readonly TestResult[],
  repository: string,
): Assigned {
  const ownersOf = ownersIn(
    tests.filter((test) => repositoryOf(test.file, test.path) === repository),
  )
  const assigned = new Map<KnownTest, TestResult[] | undefined>()
  for (const result of results) {
    const owners = ownersOf(result)
    for (const test of owners) {
      const before = assigned.has(test) ? assigned.get(test) : []
      const first = before?.[0] ?? result
      const clear = owners.length === 1 && identityOf(first) === identityOf(result)
      assigned.set(test, before && clear ? [...before, result] : undefined)
    }
  }
  return assigned
}
