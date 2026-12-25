import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { readMap, unpack, type Use } from '../../scripts/ci/plan.js'
import { passing, project } from '../support/ci-project.js'

/** One row for each way of using a repository path: the code, and what the map must say. */
const uses: [string, 'L' | 'D' | 'R', ...string[]][] = [
  ["fs.readFileSync('use/read-sync')", 'L', 'use/read-sync'],
  ["new Promise((done) => fs.readFile('use/read', done))", 'L', 'use/read'],
  ["fs.createReadStream('use/stream').on('error', () => {})", 'L', 'use/stream'],
  ["fs.openSync('use/open')", 'L', 'use/open'],
  ["fs.openAsBlob('use/blob')", 'L', 'use/blob'],
  ["fs.statSync('use/stat')", 'L', 'use/stat'],
  ["fs.lstatSync('use/lstat')", 'L', 'use/lstat'],
  ["fs.accessSync('use/access')", 'L', 'use/access'],
  ["existsSync('use/exists')", 'L', 'use/exists'],
  ["fs.realpathSync('use/real')", 'L', 'use/real'],
  ["fs.realpathSync.native('use/native')", 'L', 'use/native'],
  ["fs.readlinkSync('use/readlink')", 'L', 'use/readlink'],
  ["fsp.readFile('use/promise-read')", 'L', 'use/promise-read'],
  ["fsp.open('use/promise-open')", 'L', 'use/promise-open'],
  ["fsp.stat('use/promise-stat')", 'L', 'use/promise-stat'],
  ["fsp.access('use/promise-access')", 'L', 'use/promise-access'],
  ["fsp.realpath('use/promise-real')", 'L', 'use/promise-real'],
  ["pathToFileURL('use/address')", 'L', 'use/address'],
  ["fs.copyFileSync('use/copy', target())", 'L', 'use/copy'],
  ["fsp.copyFile('use/promise-copy', target())", 'L', 'use/promise-copy'],
  ["fs.cpSync('tree/sync', target(), deep)", 'R', 'tree/sync'],
  ["fs.cpSync('tree/content', target(), deep)", 'L', 'tree/content/in/x'],
  ["fsp.cp('tree/promise', target(), deep)", 'R', 'tree/promise'],
  ["fs.readdirSync('list/flat')", 'D', 'list/flat'],
  ["fsp.readdir('list/promise')", 'D', 'list/promise'],
  ["fs.opendirSync('list/opened').closeSync()", 'D', 'list/opened'],
  ["fs.readdirSync('list/walked', deep)", 'R', 'list/walked'],
  ["fsp.readdir('list/promise-walked', deep)", 'R', 'list/promise-walked'],
  ["fs.globSync('list/names/*.md')", 'D', 'list/names'],
  ["fs.globSync('list/tree/**/*.md')", 'R', 'list/tree'],
  ["Array.fromAsync(fsp.glob('list/async/*/*.md'))", 'R', 'list/async'],
  ["fs.globSync('use/literal')", 'L', 'use/literal'],
]

const reader = `import * as fsModule from 'node:fs'
import { existsSync } from 'node:fs'
import fsp from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const fs = fsModule.default
const deep = { recursive: true }
const target = () => join(fs.mkdtempSync(join(tmpdir(), 'use-')), 'copy')
// Most paths do not exist: asking for them is already a use.
test('uses', async () => {
  for (const use of [
${uses.map(([code]) => '    () => ' + code + ',').join('\n')}
  ])
    try {
      await use()
    } catch {}
})
`

/** One test file for each way of starting something, and whether the map must mistrust it. */
const starts: [string, boolean, string][] = [
  ['git-outside', false, "execFileSync('git', ['init', '-q'], outside)"],
  ['git-history', false, "execFileSync('git', ['rev-parse', 'HEAD'])"],
  ['git-inside', true, "execFileSync('git', ['status', '--porcelain'])"],
  ['git-pointed', true, "execFileSync('git', ['-C', process.cwd(), 'status'], outside)"],
  ['argument', true, "execFileSync('git', ['hash-object', resolve('package.json')], outside)"],
  [
    'variable',
    true,
    "execFileSync('git', ['--version'], { ...outside, env: { ...process.env, GIT_DIR: resolve('.git') } })",
  ],
  ['node-traced', false, "execFileSync(process.execPath, ['-e', '1'])"],
  ['node-bare', true, "execFileSync(process.execPath, ['-e', '1'], { env: {} })"],
  ['worker-file', false, 'new Worker(noop)'],
  ['worker-text', true, "new Worker('1', { eval: true })"],
  ['worker-env', true, 'new Worker(noop, { env: {} })'],
  ['worker-arguments', true, 'new Worker(noop, { execArgv: [] })'],
  ['esbuild', true, "import('esbuild').catch(() => {})"],
  ['shell', true, "execSync('git --version')"],
  [
    'link',
    true,
    "symlinkSync(resolve('quality'), join(mkdtempSync(tmpdir() + '/l'), 'x'), 'junction')",
  ],
]

const starter = (call: string) => `import { execFileSync, execSync } from 'node:child_process'
import { mkdtempSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
const outside = { cwd: tmpdir() }
const noop = resolve('tests/support/noop.mjs')
test('starts', async () => {
  await ${call}
})
`

test('the map says what each test used and which ones it cannot follow', (t) => {
  const { root, write, node, commit } = project(t)
  for (const folder of ['sync', 'content', 'promise']) write(`tree/${folder}/in/x`, 'x')
  write('tests/support/noop.mjs', '')
  write('tests/unit/reads.test.ts', reader)
  for (const [name, , call] of starts) write(`tests/unit/${name}.test.ts`, starter(call))
  const base = commit()
  const plan = JSON.stringify({ mode: 'completo', windows: true, tests: 'all', shards: [1] })
  const part = node('shard.ts', { PLAN: plan, SHARD: '1', QA_COVERAGE: 'false' })
  assert.equal(part.status, 0, part.stdout + part.stderr)
  const joined = node('mapa.ts', { GITHUB_SHA: base }, 'artifacts', 'map.json')
  assert.equal(joined.status, 0, joined.stderr)
  const { tests } = readMap(join(root, 'map.json'))
  const used = tests['tests/unit/reads.test.ts']
  assert.ok(used)
  const missed = uses.filter(([, kind, path]) => !used[kind].includes(path ?? ''))
  assert.deepEqual(missed, [])
  // A simple listing must not count as a walk, nor the other way around.
  const mixed = uses.filter(([, kind, path]) => kind === 'D' && used.R.includes(path ?? ''))
  assert.deepEqual(mixed, [])
  for (const [name, marked] of starts)
    assert.equal(Boolean(tests[`tests/unit/${name}.test.ts`]?.X), marked, name)
})

test('a change the PR undoes and folders that come or go still count', (t) => {
  const { root, write, git, node, commit } = project(t)
  const use = (change: Partial<Use>): Use => ({ L: [], D: [], R: [], ...change })
  const maps = {
    reverted: use({ L: ['src/a.ts'] }),
    'base-only': use({ D: ['docs'] }),
    'new-folder': use({ L: ['src/new'] }),
    'new-sibling': use({ D: ['src'] }),
    'old-folder': use({ L: ['old'] }),
  }
  const file = (name: string) => `tests/unit/${name}.test.ts`
  for (const name of ['a', 'b', ...Object.keys(maps)]) write(file(name), passing)
  write('.gitignore', 'artifacts/\noutputs\n')
  write('src/a.ts', '1')
  write('docs/kept.md', 'kept')
  write('old/x.md', 'x')
  const sha = commit()
  write('src/a.ts', '2')
  write('docs/from-develop.md', 'new')
  const base = commit()
  const known = Object.entries({ a: use({}), b: use({}), ...maps })
  const map = { sha, tests: Object.fromEntries(known.map(([name, u]) => [file(name), u])) }
  for (const system of ['linux', 'windows'])
    write(`artifacts/mapa/${system}.json`, JSON.stringify(map))
  const chosen = (change: () => void) => {
    git('reset', '-q', '--hard', base)
    change()
    git('add', '-A')
    git('commit', '-qm', 'pr')
    const output = join(root, 'outputs')
    write('outputs', '')
    const event = { QA_EVENT: 'pull_request', QA_TARGET: 'develop', QA_BASE_SHA: base }
    node('plan.ts', { ...event, GITHUB_OUTPUT: output })
    return unpack(/^plan=(.*)$/m.exec(readFileSync(output, 'utf8'))?.[1] ?? '').tests
  }
  // The base already differs from the map in src/a.ts and in docs, so those two tests are there
  // anyway. Undoing either one leaves no difference from the map: only the base shows it.
  const drifted = [file('base-only'), file('reverted')]
  assert.deepEqual(
    chosen(() => write('src/a.ts', '1')),
    drifted,
  )
  assert.deepEqual(
    chosen(() => git('rm', '-q', 'docs/from-develop.md')),
    drifted,
  )
  assert.deepEqual(
    chosen(() => write('src/new/deep/x.ts', 'x')),
    [file('base-only'), file('new-folder'), file('new-sibling'), file('reverted')],
  )
  assert.deepEqual(
    chosen(() => git('rm', '-q', 'old/x.md')),
    [file('base-only'), file('old-folder'), file('reverted')],
  )
})
