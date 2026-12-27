/** Quick local check before pushing: dependencies, build, verifiers, contracts and linked tests. */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import { git } from '../engineering/base.js'
import { contractTests } from './local-contracts.js'
import { type Result, seconds, type Step, testSteps, together } from './local-run.js'
import { once, reaching, type Read, source } from './local-select.js'
import { repository } from './plan.js'

const LIMIT = 40

// Names of package scripts, in the order of the stages, with an estimate in MB of the memory each
// one uses, which only limits how many run at once. The first stage answers in seconds, the second
// builds what the tests load.
const quick = { registros: 200, 'validar:skills': 200, 'lint:docs': 300 }
// docs:check also compiles the distribution.
const build = { 'docs:check': 1100 }
const verifiers = {
  typecheck: 1400,
  lint: 2100,
  'format:check': 300,
  'tools:check': 200,
  'lint:policy': 400,
  'lint:integrity': 400,
  'lint:architecture': 400,
  'lint:duplicates': 400,
  'lint:unused': 500,
  'inspect:maintainability': 900,
}
export const checks = [quick, build, verifiers].flatMap((stage) => Object.keys(stage))

/** The lockfile repeats the declared dependencies of the package. */
export function lockMatches(pkg: unknown, lock: unknown) {
  const packages = isRecord(lock) ? lock.packages : undefined
  const root = isRecord(packages) ? packages[''] : undefined
  if (!isRecord(pkg) || !isRecord(root)) return false
  const fields = ['dependencies', 'devDependencies', 'engines']
  return fields.every((field) => isDeepStrictEqual(pkg[field], root[field]))
}

/** Whether a test reaches one of the files through its static imports. */
export function imports(test: string, files: Set<string>, read: Read = source) {
  return reaching([test], files, read).has(test)
}

/** Keep the local run small. The CI, which has the map, covers whatever does not fit here. */
export function localTests(files: string[], tests: string[], read: Read = source) {
  const changed = new Set(files)
  const reached = reaching(tests, changed, read)
  const linked = tests.filter((test) => reached.has(test))
  if (linked.length <= LIMIT) return { files: linked, partial: false }
  return { files: tests.filter((test) => changed.has(test)), partial: true }
}

/** Contracts add to the linked tests and never take a place in their limit. */
export function select(files: string[], tests: string[], read: Read = source) {
  const cached = once(read)
  const contracts = contractTests(files, tests, cached)
  const chosen = new Set(contracts)
  const others = tests.filter((test) => !chosen.has(test))
  const linked = localTests(files, others, cached)
  return { contracts, linked: linked.files, partial: linked.partial }
}

function changed() {
  const base = git('.', 'merge-base', 'HEAD', 'origin/develop')
  const tracked = git('.', 'diff', '--name-only', '--no-renames', base, '--')
  const untracked = git('.', 'ls-files', '--others', '--exclude-standard')
  return (tracked + '\n' + untracked).split('\n').filter(Boolean)
}

const json = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'))

/** Files of quality/serial-files.json run alone, as in the CI. */
function serialFiles() {
  // type rationale: versioned file under review, read the same way by the CI.
  const list = json('quality/serial-files.json') as { arquivo: string }[]
  return new Set(list.map((item) => item.arquivo))
}

function scripts(npm: string, stage: Record<string, number>): Step[] {
  return Object.entries(stage).map(([name, mb]) => ({
    name,
    args: [npm, 'run', '--silent', name],
    mb,
  }))
}

/** Stages run in order and the first failed one ends the check, with every failure named. */
export async function stages(list: Step[][], done: Result[] = [], print = console.log) {
  for (const steps of list) {
    const results = await together(steps, undefined, print)
    done.push(...results)
    const failed = results.filter((result) => !result.ok).map((result) => result.name)
    check(!failed.length, 'Falhou: ' + failed.join(', '))
  }
}

function plan(npm: string, chosen: ReturnType<typeof select>): Step[][] {
  const tsx = import.meta.resolve('tsx')
  const serial = serialFiles()
  const tests = (label: string, files: string[]) => testSteps(label, files, serial, tsx)
  return [
    scripts(npm, quick),
    scripts(npm, build),
    ...tests('contratos de documentação e skills', chosen.contracts).map((step) => [step]),
    scripts(npm, verifiers),
    ...tests('testes ligados', chosen.linked).map((step) => [step]),
  ]
}

function report(results: Result[], start: number) {
  const sum = results.reduce((total, result) => total + result.ms, 0)
  console.log('\nTempo de cada passo:')
  for (const { name, ok, ms } of results)
    console.log('  ' + seconds(ms).padStart(8) + '  ' + (ok ? '' : 'FALHOU ') + name)
  console.log('Soma dos passos (há sobreposição): ' + seconds(sum))
  console.log('Total decorrido: ' + seconds(performance.now() - start))
}

async function main() {
  const start = performance.now()
  check(
    lockMatches(json('package.json'), json('package-lock.json')),
    'package-lock.json fora de sincronia com package.json. Rode npm install.',
  )
  const npm = process.env.npm_execpath
  check(npm, 'Rode com npm run antes-de-enviar')
  const chosen = select(changed(), repository().tests)
  console.log('Seleção dos testes: ' + seconds(performance.now() - start))
  if (chosen.partial) console.log('Mudança ampla: aqui só os testes alterados. A CI roda o resto.')
  const results: Result[] = []
  try {
    await stages(plan(npm, chosen), results)
  } finally {
    report(results, start)
  }
  console.log('\nPronto para enviar.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
