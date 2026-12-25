import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import { readMap, unpack } from '../../scripts/ci/plan.js'

const scripts = resolve('scripts/ci')
const tsx = pathToFileURL(resolve('node_modules/tsx/dist/loader.mjs')).href
const passing = "import test from 'node:test'\ntest('ok', () => {})\n"

function project(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-ci-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
      cwd: root,
      encoding: 'utf8',
    }).trim()
  const node = (script: string, env: Record<string, string> = {}, ...args: string[]) => {
    const inherited = { ...process.env }
    delete inherited.NODE_TEST_CONTEXT
    delete inherited.GITHUB_OUTPUT
    delete inherited.GITHUB_STEP_SUMMARY
    return spawnSync(process.execPath, ['--import', tsx, join(scripts, script), ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...inherited, ...env },
    })
  }
  const commit = () => {
    git('add', '-A')
    git('commit', '-qm', 'step')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q')
  write('package.json', '{"type":"module"}')
  write('tests/unit/a.test.ts', passing)
  write('tests/unit/b.test.ts', passing)
  write('quality/test-times.json', '{}')
  return { root, write, git, node, commit }
}

/** A project whose first test reads src/a.ts, lists docs and runs the built copy of src/b.ts. */
function recorded(t: TestContext) {
  const made = project(t)
  const { root, write, node, commit, git } = made
  write('.gitignore', 'artifacts/\ndist/\noutputs\n')
  write('src/a.ts', 'export const a = 1\n')
  write('dist/b.js', 'export const b = 1\n')
  write('src/b.ts', 'export const b = 1\n')
  write('docs/one.md', 'one')
  write(
    'tests/unit/a.test.ts',
    `import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import test from 'node:test'
test('uses', () => {
  existsSync('src/later.ts')
  readdirSync('docs')
  execFileSync(process.execPath, ['-e', "import('./src/a.ts')"])
  execFileSync(process.execPath, ['--input-type=module', '-e', "await import('./dist/b.js')"])
})
`,
  )
  const base = commit()
  const plan = JSON.stringify({ mode: 'completo', windows: true, tests: 'all', shards: [1] })
  const part = node('shard.ts', { PLAN: plan, SHARD: '1', QA_COVERAGE: 'false' })
  assert.equal(part.status, 0, part.stdout + part.stderr)
  const system = process.platform === 'win32' ? 'windows' : 'linux'
  for (const name of ['linux', 'windows']) {
    const joined = node('mapa.ts', { GITHUB_SHA: base }, 'artifacts', `artifacts/mapa/${name}.json`)
    assert.equal(joined.status, 0, joined.stderr)
  }
  const chosen = () => {
    git('add', '-A')
    git('commit', '-q', '--allow-empty', '-m', 'change')
    const output = join(root, 'outputs')
    rmSync(output, { force: true })
    const event = { QA_EVENT: 'pull_request', QA_TARGET: 'develop', QA_BASE_SHA: base }
    const result = node('plan.ts', { ...event, GITHUB_OUTPUT: output })
    const line = /^plan=(.*)$/m.exec(readFileSync(output, 'utf8'))?.[1] ?? ''
    return { tests: unpack(line).tests, log: result.stdout + result.stderr }
  }
  return { ...made, base, system, chosen }
}

test('a recorded run becomes the map that chooses the tests of the next change', (t) => {
  const { write, git, chosen } = recorded(t)
  const [a, b] = ['tests/unit/a.test.ts', 'tests/unit/b.test.ts']
  write('tests/unit/b.test.ts', passing + '// changed\n')
  assert.deepEqual(chosen().tests, [b])
  for (const [file, text] of [
    ['src/a.ts', 'export const a = 2\n'],
    ['src/b.ts', 'export const b = 2\n'],
    ['src/later.ts', 'export const later = 1\n'],
    ['docs/two.md', 'two'],
  ] as const) {
    write(file, text)
    assert.deepEqual(chosen().tests, [a, b], file)
    git('reset', '-q', '--hard', 'HEAD~1')
    write('tests/unit/b.test.ts', passing + '// changed\n')
  }
  git('mv', 'docs/one.md', 'one.txt')
  assert.deepEqual(chosen().tests, [a, b])
})

/** One test file for each way of starting something, and whether the map must mistrust it. */
const starts: [string, boolean, string][] = [
  ['git-outside', false, "execFileSync('git', ['init', '-q'], { cwd: tmpdir() })"],
  ['git-history', false, "execFileSync('git', ['rev-parse', 'HEAD'])"],
  ['git-inside', true, "execFileSync('git', ['status', '--porcelain'])"],
  ['git-pointed', true, "execFileSync('git', ['-C', process.cwd(), 'status'], { cwd: tmpdir() })"],
  ['node-traced', false, "execFileSync(process.execPath, ['-e', '1'])"],
  ['node-bare', true, "execFileSync(process.execPath, ['-e', '1'], { env: {} })"],
  ['worker-text', true, "new Worker('1', { eval: true })"],
  ['shell', true, "execSync('git --version')"],
  [
    'link',
    true,
    "symlinkSync(resolve('quality'), join(mkdtempSync(tmpdir() + '/l'), 'x'), 'junction')",
  ],
]

test('only what the recorder cannot follow marks a test to run always', (t) => {
  const { root, write, node, commit } = project(t)
  for (const [name, , call] of starts)
    write(
      `tests/unit/${name}.test.ts`,
      `import { execFileSync, execSync } from 'node:child_process'
import { mkdtempSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
test('starts', () => {
  ${call}
})
`,
    )
  const base = commit()
  const plan = JSON.stringify({ mode: 'completo', windows: true, tests: 'all', shards: [1] })
  const part = node('shard.ts', { PLAN: plan, SHARD: '1', QA_COVERAGE: 'false' })
  assert.equal(part.status, 0, part.stdout + part.stderr)
  const joined = node('mapa.ts', { GITHUB_SHA: base }, 'artifacts', 'map.json')
  assert.equal(joined.status, 0, joined.stderr)
  const { tests } = readMap(join(root, 'map.json'))
  for (const [name, marked] of starts)
    assert.equal(Boolean(tests[`tests/unit/${name}.test.ts`]?.X), marked, name)
})

test('without a usable map everything runs', (t) => {
  const { write, chosen, node, base } = recorded(t)
  write('src/unused.ts', 'export {}\n')
  write('tests/unit/b.test.ts', passing + '// changed\n')
  assert.deepEqual(chosen().tests, ['tests/unit/b.test.ts'])
  for (const broken of [
    'not json',
    '{}',
    `{"sha":"${base}","tests":{}}`,
    `{"sha":"${base}","tests":{"x":{"L":1}}}`,
    `{"sha":"${'0'.repeat(40)}","tests":{"x":{"L":[],"D":[],"R":[]}}}`,
  ]) {
    write('artifacts/mapa/windows.json', broken)
    assert.equal(chosen().tests, 'all', broken)
  }
  const event = { QA_EVENT: 'pull_request', QA_TARGET: 'develop' }
  assert.match(node('plan.ts', event).stderr, /Sem mapa utilizável/)
})

test('plan, parts and approval agree on a project, and a broken part is refused', (t) => {
  const { root, write, node, commit } = project(t)
  commit()
  const plan = JSON.stringify({ mode: 'completo', windows: true, tests: 'all', shards: [1] })
  const part = node('shard.ts', { PLAN: plan, SHARD: '1', QA_COVERAGE: 'false' })
  assert.equal(part.status, 0, part.stderr)
  const success = { result: 'success' }
  const needs = JSON.stringify({ plan: success, static: success, test: success, coverage: success })
  const env = {
    PLAN: plan,
    NEEDS: needs,
    QA_PLATFORM: process.platform === 'win32' ? 'windows' : 'linux',
  }
  const approved = node('verify.ts', env)
  assert.equal(approved.status, 0, approved.stdout + approved.stderr)

  const late = node('verify.ts', { ...env, STARTED: '1' })
  assert.match(late.stdout, /::warning::/)
  rmSync(join(root, 'quality/test-times.json'))
  assert.equal(node('times.ts', {}, 'artifacts').status, 0)
  assert.match(readFileSync(join(root, 'quality/test-times.json'), 'utf8'), /tests\/unit\/b/)

  write('tests/unit/c.test.ts', passing)
  const missing = node('verify.ts', env)
  assert.equal(missing.status, 1)
  assert.match(missing.stdout, /Arquivo não rodou: tests\/unit\/c/)

  write('tests/unit/c.test.ts', "import test from 'node:test'\ntest('no', () => { throw 1 })\n")
  write('tests/unit/d.test.ts', "import test from 'node:test'\ntest.skip('later')\n")
  write('tests/unit/e.test.ts', 'export const nothing = 1\n')
  const failed = node('shard.ts', { PLAN: plan, SHARD: '1', QA_COVERAGE: 'false' })
  assert.equal(failed.status, 1)
  assert.match(
    failed.stderr,
    /Problema em tests\/unit\/c[\s\S]*Problema em tests\/unit\/d[\s\S]*tests\/unit\/e/,
  )
})

test('the local check stops on a failing verifier and otherwise runs the linked tests', (t) => {
  const { root, write, git, node, commit } = project(t)
  write('package-lock.json', '{"packages":{"":{}}}')
  write('npm.mjs', 'if (process.argv.includes(process.env.FAIL)) process.exit(1)\n')
  git('update-ref', 'refs/remotes/origin/develop', commit())
  write('tests/unit/a.test.ts', passing + '// changed\n')
  const env = { npm_execpath: join(root, 'npm.mjs') }
  const ready = node('local.ts', env)
  assert.equal(ready.status, 0, ready.stderr)
  assert.match(ready.stdout, /testes ligados \(1\)[\s\S]*Pronto para enviar/)
  const broken = node('local.ts', { ...env, FAIL: 'typecheck' })
  assert.notEqual(broken.status, 0)
  assert.match(broken.stderr, /Falhou: typecheck/)
  write('package.json', '{"type":"module","dependencies":{"x":"1"}}')
  assert.match(node('local.ts', env).stderr, /fora de sincronia/)
})

test('the local check runs only the changed tests after a broad change', (t) => {
  const { write, git, node, commit } = project(t)
  write('package-lock.json', '{"packages":{"":{}}}')
  write('npm.mjs', '')
  git('update-ref', 'refs/remotes/origin/develop', commit())
  write('src/core/rule.ts', 'export const rule = 1\n')
  for (let index = 0; index < 41; index++)
    write(`tests/unit/r${index}.test.ts`, "import '../../src/core/rule.js'\n" + passing)
  git('add', 'tests/unit')
  git('-c', 'user.name=t', 'commit', '-qm', 'tests')
  git('update-ref', 'refs/remotes/origin/develop', 'HEAD')
  write('src/core/rule.ts', 'export const rule = 2\n')
  write('tests/unit/b.test.ts', passing + '// changed\n')
  const broad = node('local.ts', { npm_execpath: 'npm.mjs' })
  assert.equal(broad.status, 0, broad.stderr)
  assert.match(broad.stdout, /Mudança ampla[\s\S]*testes ligados \(1\)/)
})

function part(
  t: TestContext,
  files: Record<string, string>,
  { shard = '1', tests = Object.keys(files), silence = '300000' } = {},
) {
  const { root, write, node } = project(t)
  for (const [file, text] of Object.entries(files)) write(file, text)
  const temp = join(root, 'temp')
  mkdirSync(temp)
  const plan = JSON.stringify({ mode: 'mudanca', windows: false, tests, shards: [1] })
  const env = {
    PLAN: plan,
    SHARD: shard,
    TMPDIR: temp,
    TMP: temp,
    TEMP: temp,
    QA_SILENCE_MS: silence,
  }
  const result = node('shard.ts', env)
  return { ...result, manifest: existsSync(join(root, 'artifacts/ci')) }
}

test('a part whose results cannot be attributed fails instead of being recorded', (t) => {
  const files = { 'tests/unit/a.test.ts': passing }
  // A planned name that the runner reports under another spelling cannot be matched.
  const broken = part(t, files, { tests: ['./tests/unit/a.test.ts'] })
  assert.notEqual(broken.status, 0)
  assert.match(broken.stderr, /outside this part/)
  assert.doesNotMatch(broken.stdout, /Parte 1:/)
  const unknown = part(t, files, { shard: '2' })
  assert.match(unknown.stderr, /Unknown part: 2/)
  assert.equal(unknown.manifest, false)
})

test('a file that never ends fails the part with its name in the log', (t) => {
  // Ends by itself later, so that no process is left on the computer.
  const open = passing + 'setTimeout(() => {}, 15_000)\n'
  const files = { 'tests/unit/a.test.ts': passing, 'tests/unit/open.test.ts': open }
  const stuck = part(t, files, { silence: '4000' })
  assert.equal(stuck.status, 1, stuck.stderr)
  // A slow machine may still be running the other file, which is then listed too.
  assert.match(stuck.stderr, /Parado há 4 s: .*tests\/unit\/open\.test\.ts/)
  assert.doesNotMatch(stuck.stdout, /Parte 1:/)
})

test('a cleanup failure after complete results does not fail the part', (t) => {
  const locked = part(t, {
    'tests/unit/removes.test.ts': `import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import test from 'node:test'
test('removes the temporary folder', () => rmSync(tmpdir(), { recursive: true, force: true }))
`,
  })
  assert.equal(locked.status, 0, locked.stderr)
  assert.match(locked.stderr, /Temporary folder left behind/)
  assert.match(locked.stdout, /Parte 1: 1 arquivos, 1 testes/)
})

test('an approval without its plan or results is refused', (t) => {
  const { node } = project(t)
  const empty = node('verify.ts', { QA_PLATFORM: 'linux' })
  assert.equal(empty.status, 1)
  assert.match(empty.stdout, /Trabalho exigido sem sucesso: plan/)
})
