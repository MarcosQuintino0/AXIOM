/**
 * Decide which tests the CI must run for a change, from the map of what each test really used.
 * Plain Node without dependencies: the workflow runs the copy from the PR base, so a PR cannot
 * relax its own plan. When anything is unclear the answer is the complete run.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, globSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'

// The suite gets more machines as it grows. The ceiling leaves room for another PR in the queue.
const SHARDS = 6
const MOST_SHARDS = 8
const SHARD_MS = 420_000
// A selection gets one machine for each 200 s of measured work, which four processes share.
const PART_MS = 200_000
const UNMEASURED_MS = 3_000
// One map for each system, both saved by the complete run of develop.
export const MAPS = ['artifacts/mapa/linux.json', 'artifacts/mapa/windows.json']

// What installs, builds, chooses or runs the tests is never decided by the map.
const critical =
  /^(?:package(?:-lock)?\.json$|tsconfig[^/]*\.json$|\.github\/|scripts\/ci\/|scripts\/engineering\/(?:base|cases|feedback|launch|suite-temp|telemetry|test-plan)\.ts$|scripts\/(?:copy-assets|clean-build)\.ts$|quality\/serial-files\.json$|\.gitattributes$|\.npmrc$|\.nvmrc$)/

export interface Plan {
  mode: 'mudanca' | 'completo'
  windows: boolean
  tests: 'all' | string[]
  shards: number[]
}

/** Paths a test loaded or consulted (L), folders it listed (D) or walked (R), and blind spots. */
export interface Use {
  L: string[]
  D: string[]
  R: string[]
  X?: string
}

export interface TestMap {
  sha: string
  tests: Record<string, Use>
}

/** Files that differ, and the files and folders that appeared or disappeared. */
export interface Delta {
  files: string[]
  entries: string[]
}

export interface Change {
  event: string
  target: string
}

export interface Repository {
  tests: string[]
  times: Record<string, number>
}

const count = (length: number, most = SHARDS) =>
  Array.from({ length: Math.min(most, length) }, (_, index) => index + 1)

/** The file is edited by hand and by tools: anything but a positive number is not a time. */
const measured = (ms: unknown) =>
  typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : UNMEASURED_MS

const workOf = (tests: string[], times: Repository['times']) =>
  tests.reduce((total, file) => total + measured(times[file]), 0)

/** Every test on both systems: the answer whenever there is doubt. */
export function complete({ tests, times }: Repository): Plan {
  const parts = Math.max(SHARDS, Math.ceil(workOf(tests, times) / SHARD_MS))
  return { mode: 'completo', windows: true, tests: 'all', shards: count(parts, MOST_SHARDS) }
}

const lower = (paths: string[]) => new Set(paths.map((path) => path.toLowerCase()))

function ancestors(path: string) {
  const found = []
  for (let folder = posix.dirname(path); ; folder = posix.dirname(folder)) {
    found.push(folder)
    if (folder === '.') return found
  }
}

/** Why a change asks for this test, if it does. Windows ignores case, so the comparison does. */
export function matcher({ files, entries }: Delta) {
  const touched = lower([...files, ...entries])
  const parents = lower(entries.map((path) => posix.dirname(path)))
  const above = lower(entries.flatMap(ancestors))
  const any = (paths: string[], set: Set<string>) =>
    paths.some((path) => set.has(path.toLowerCase()))
  return (use: Use | undefined) => {
    if (!use) return 'fora do mapa'
    if (use.X) return 'processo que o mapa não vê'
    if (any(use.L, touched)) return 'usa arquivo alterado'
    if (any(use.D, parents) || any(use.R, above)) return 'lista pasta alterada'
    return undefined
  }
}

/** Pure decision, so that each rule can be exercised without Git. */
export function decide(
  change: Change,
  repository: Repository,
  maps: { map: TestMap; delta: Delta }[],
): Plan {
  if (change.event !== 'pull_request' || change.target !== 'develop' || !maps.length)
    return complete(repository)
  if (maps.some(({ delta }) => delta.files.some((file) => critical.test(file))))
    return complete(repository)
  const rules = maps.map(({ map, delta }) => ({ map, why: matcher(delta) }))
  const tests = repository.tests.filter((test) =>
    rules.some(({ map, why }) => why(map.tests[test])),
  )
  if (!tests.length) return complete(repository)
  const shards = count(Math.ceil(workOf(tests, repository.times) / PART_MS))
  return { mode: 'mudanca', windows: false, tests, shards }
}

const strings = (value: unknown) =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

/** A map that is not exactly what the join step writes is no map. */
export function readMap(file: string): TestMap {
  // type rationale: every field is checked right below.
  const map = JSON.parse(readFileSync(file, 'utf8')) as TestMap
  const uses = Object.values(map.tests ?? {})
  const valid =
    /^[a-f0-9]{40}$/.test(map.sha) &&
    uses.length > 0 &&
    uses.every((use) => strings(use?.L) && strings(use.D) && strings(use.R))
  if (!valid) throw new Error('Invalid test map: ' + file)
  return map
}

const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean)

const folders = (revision: string) =>
  new Set(git('ls-tree', '-r', '-d', '--name-only', '-z', revision))

/** Tree difference between a revision and what is checked out. */
export function delta(revision: string): Delta {
  const rows = git('diff', '--name-status', '--no-renames', '-z', revision, 'HEAD', '--')
  const files = []
  const entries = []
  for (let index = 0; index < rows.length; index += 2) {
    const path = rows[index + 1] ?? ''
    files.push(path)
    if (rows[index] !== 'M') entries.push(path)
  }
  const [before, after] = [folders(revision), folders('HEAD')]
  entries.push(...[...before].filter((folder) => !after.has(folder)))
  entries.push(...[...after].filter((folder) => !before.has(folder)))
  return { files, entries }
}

/** Since the map and since the PR base, so a change undone by the PR still counts. */
function deltas(base: string, maps: TestMap[]) {
  if (!/^[a-f0-9]{40}$/.test(base)) throw new Error('Missing base revision')
  const own = delta(base)
  return maps.map((map) => {
    const since = delta(map.sha)
    return {
      map,
      delta: {
        files: [...since.files, ...own.files],
        entries: [...since.entries, ...own.entries],
      },
    }
  })
}

/** Test files and their measured durations. */
export function repository(): Repository {
  const tests = globSync('tests/**/*.test.ts')
    .map((file) => file.replaceAll('\\', '/'))
    .sort()
  // type rationale: versioned file under review; without it every file counts the same.
  const saved = JSON.parse(readFileSync('quality/test-times.json', 'utf8')) as {
    linux?: Record<string, number>
  }
  return { tests, times: saved.linux ?? {} }
}

function fromEnvironment(env: NodeJS.ProcessEnv) {
  const change = { event: env.QA_EVENT ?? '', target: env.QA_TARGET ?? '' }
  let all: Repository = { tests: [], times: {} }
  try {
    all = repository()
    const wanted = change.event === 'pull_request' && change.target === 'develop'
    const maps = wanted ? deltas(env.QA_BASE_SHA ?? '', MAPS.map(readMap)) : []
    return decide(change, all, maps)
  } catch (error) {
    console.error('Sem mapa utilizável, roda tudo.', error instanceof Error ? error.message : error)
    return complete(all)
  }
}

/** A step output also travels as a variable, which Windows limits: the list goes compressed. */
export function pack(plan: Plan) {
  if (plan.tests === 'all') return JSON.stringify(plan)
  const tests = gzipSync(plan.tests.join('\n')).toString('base64')
  return JSON.stringify({ ...plan, tests })
}

/** Read a plan whose list may be compressed. */
export function unpack(text: string): Plan {
  // type rationale: output of the plan job of this run, written by pack().
  const plan = JSON.parse(text) as Plan | (Omit<Plan, 'tests'> & { tests: string })
  // type rationale: here the list arrived as written, or as the word for all of them.
  if (typeof plan.tests !== 'string' || plan.tests === 'all') return plan as Plan
  const tests = gunzipSync(Buffer.from(plan.tests, 'base64')).toString().split('\n')
  return { ...plan, tests }
}

/** Publish the plan as step outputs for the other jobs. */
export function publish(plan: Plan, output: string | undefined, now = Date.now()) {
  const lines = [
    'plan=' + pack(plan),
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
