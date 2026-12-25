/**
 * Decide what the CI must run for a set of changed files.
 * Plain Node without dependencies: the workflow runs the copy from the PR base, so a PR
 * cannot relax its own plan. When anything is unclear the answer is the complete run.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, globSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { pathToFileURL } from 'node:url'

// The suite gets more machines as it grows. The ceiling leaves room for another PR in the queue.
const SHARDS = 6
const MOST_SHARDS = 8
const SHARD_MS = 420_000

export interface Plan {
  mode: 'texto' | 'rascunho' | 'codigo' | 'completo'
  windows: boolean
  tests: 'all' | string[]
  shards: number[]
}

export interface Change {
  event: string
  target: string
  draft: boolean
  files: string[]
}

// Everything outside this list (configuration, CI, engineering scripts, core, contracts,
// shared test support or any unknown path) runs complete on both systems.
const ordinary =
  /^(?:src\/(?:modules|context|tools|cli)\/|src\/cli\.(?:ts|mjs)$|tests\/(?:unit|contracts|integration|browser|fixtures|types)\/|examples\/|skills\/|engineering-skills\/|evals\/|docs\/)/
const testFile = /^tests\/(?:unit|contracts|integration|browser)\/.+\.test\.ts$/
const importPattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g
// Tests that start the built CLI reach the whole source tree without importing it.
const startsBuild = /\bdist\b|src\/cli|cli\.(?:mjs|js)\b/

// A selection gets one machine for each 200 s of measured work, which four processes share.
const PART_MS = 200_000
const UNMEASURED_MS = 3_000

const count = (length: number, most = SHARDS) =>
  Array.from({ length: Math.min(most, length) }, (_, index) => index + 1)

/** The file is edited by hand and by tools: anything but a positive number is not a time. */
const measured = (ms: unknown) =>
  typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : UNMEASURED_MS

const workOf = (tests: string[], times: Repository['times']) =>
  tests.reduce((total, file) => total + measured(times[file]), 0)

/** Parts of the whole suite, from the versioned durations. */
function suiteParts({ tests, times }: Pick<Repository, 'tests' | 'times'>) {
  return count(Math.max(SHARDS, Math.ceil(workOf(tests, times) / SHARD_MS)), MOST_SHARDS)
}

/** Every test on both systems: the answer whenever there is doubt. */
const complete = (shards = count(SHARDS)): Plan => ({
  mode: 'completo',
  windows: true,
  tests: 'all',
  shards,
})

function sized(mode: Plan['mode'], tests: Plan['tests'], repository: Repository): Plan {
  const shards =
    tests === 'all'
      ? suiteParts(repository)
      : count(Math.ceil(workOf(tests, repository.times) / PART_MS))
  return { mode, windows: false, tests, shards }
}

type Read = (file: string) => string | undefined

function target(from: string, specifier: string, read: Read) {
  const path = posix.join(posix.dirname(from), specifier)
  const options = [path.replace(/\.js$/, '.ts'), path, path + '.ts', path + '/index.ts']
  return options.find((option) => read(option) !== undefined)
}

function closure(test: string, read: Read) {
  const seen = new Set<string>()
  const pending = [test]
  let build = false
  for (let file = pending.pop(); file; file = pending.pop()) {
    if (seen.has(file)) continue
    seen.add(file)
    const text = read(file) ?? ''
    if (file.startsWith('tests/') && startsBuild.test(text)) build = true
    for (const match of text.matchAll(importPattern)) {
      const next = target(file, match[1] ?? '', read)
      if (next) pending.push(next)
    }
  }
  return { seen, build }
}

/** Tests linked to the changed code, or 'all' when a change cannot be traced to a test. */
export function related(files: string[], tests: string[], read: Read): Plan['tests'] {
  const graph = tests.map((test) => ({ test, ...closure(test, read) }))
  const selected = new Set<string>()
  for (const file of files) {
    const direct = graph.filter((entry) => entry.seen.has(file))
    const source = file.startsWith('src/')
    if (!direct.length || !(source || testFile.test(file))) return 'all'
    for (const entry of graph) if (source && entry.build) selected.add(entry.test)
    for (const entry of direct) selected.add(entry.test)
  }
  return [...selected].sort()
}

interface Repository {
  tests: string[]
  textTests: string[]
  times: Record<string, number>
  read: Read
}

/** Pure decision, so that each rule can be exercised without Git. */
export function decide(change: Change, repository: Repository): Plan {
  const { event, target: branch, draft, files } = change
  const everything = () => complete(suiteParts(repository))
  if (event !== 'pull_request' || branch !== 'develop' || !files.length) return everything()
  const code = files.filter((file) => !file.endsWith('.md'))
  const text = repository.textTests.filter((test) => repository.tests.includes(test))
  if (!code.length) return text.length ? sized('texto', text, repository) : everything()
  if (code.some((file) => !ordinary.test(file))) return everything()
  if (!draft) return sized('codigo', 'all', repository)
  const linked = related(code, repository.tests, repository.read)
  if (linked === 'all') return sized('rascunho', 'all', repository)
  const withText = code.length < files.length ? [...linked, ...text] : linked
  return sized('rascunho', [...new Set(withText)].sort(), repository)
}

/** Test files, the document readers list and a cached reader of the checkout. */
export function repository(): Repository {
  const cache = new Map<string, string | undefined>()
  const read = (file: string) => {
    if (!cache.has(file)) {
      try {
        cache.set(file, readFileSync(file, 'utf8'))
      } catch {
        cache.set(file, undefined)
      }
    }
    return cache.get(file)
  }
  const tests = globSync('tests/**/*.test.ts')
    .map((file) => file.replaceAll('\\', '/'))
    .sort()
  const listed: unknown = JSON.parse(read('quality/text-tests.json') ?? '[]')
  const textTests = Array.isArray(listed) ? listed.filter((item) => typeof item === 'string') : []
  // type rationale: versioned file under review; without it every file counts the same.
  const saved = JSON.parse(read('quality/test-times.json') ?? '{}') as {
    linux?: Record<string, number>
  }
  return { tests, textTests, times: saved.linux ?? {}, read }
}

/** Files changed by the PR since it left the base. */
function changedFiles(base: string, head: string) {
  if (![base, head].every((sha) => /^[a-f0-9]{40}$/.test(sha))) return []
  const args = ['diff', '--name-only', '--no-renames', '-z', base + '...' + head, '--']
  return execFileSync('git', args, { encoding: 'utf8' }).split('\0').filter(Boolean)
}

function fromEnvironment(env: NodeJS.ProcessEnv) {
  try {
    const change = {
      event: env.QA_EVENT ?? '',
      target: env.QA_TARGET ?? '',
      draft: env.QA_DRAFT === 'true',
      files: changedFiles(env.QA_BASE_SHA ?? '', env.QA_HEAD_SHA ?? ''),
    }
    return decide(change, repository())
  } catch (error) {
    console.error('Plan unavailable, running everything.', error)
    return complete()
  }
}

/** Publish the plan as step outputs for the other jobs. */
export function publish(plan: Plan, output: string | undefined, now = Date.now()) {
  const lines = [
    'plan=' + JSON.stringify(plan),
    'mode=' + plan.mode,
    'windows=' + plan.windows,
    'shards=' + JSON.stringify(plan.shards),
    'started=' + now,
  ]
  if (output) appendFileSync(output, lines.join('\n') + '\n')
  return 'Plano: ' + plan.mode + ', ' + (plan.tests === 'all' ? 'todos os' : plan.tests.length)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const plan = fromEnvironment(process.env)
  console.log(publish(plan, process.env.GITHUB_OUTPUT) + ' testes.')
}
