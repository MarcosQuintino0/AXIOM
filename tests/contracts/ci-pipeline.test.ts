import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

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
  write('quality/text-tests.json', '["tests/unit/a.test.ts"]')
  return { root, write, git, node, commit }
}

test('plan, parts and approval agree on a project, and a broken part is refused', (t) => {
  const { root, write, node, commit } = project(t)
  const base = commit()
  write('README.md', 'text')
  const head = commit()
  const output = join(root, 'outputs')
  const planned = node('plan.ts', {
    QA_EVENT: 'pull_request',
    QA_TARGET: 'develop',
    QA_BASE_SHA: base,
    QA_HEAD_SHA: head,
    GITHUB_OUTPUT: output,
  })
  assert.match(planned.stdout, /Plano: texto, 1 testes/)
  assert.match(readFileSync(output, 'utf8'), /mode=texto/)

  // A revision Git does not know, or no list of document tests, runs everything.
  const event = { QA_EVENT: 'pull_request', QA_TARGET: 'develop', QA_HEAD_SHA: head }
  const unknown = node('plan.ts', { ...event, QA_BASE_SHA: '0'.repeat(40) })
  assert.match(unknown.stdout, /Plano: completo/)
  rmSync(join(root, 'quality/text-tests.json'))
  assert.match(node('plan.ts', { ...event, QA_BASE_SHA: base }).stdout, /Plano: completo/)
  write('quality/text-tests.json', '{}')
  assert.match(node('plan.ts', { ...event, QA_BASE_SHA: base }).stdout, /Plano: completo/)
  write('quality/text-tests.json', '["tests/unit/a.test.ts"]')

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
  write('README.md', 'text')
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

function planned(t: TestContext) {
  const made = project(t)
  const { write, node, commit } = made
  write('src/modules/a.ts', "import './b.js'\nexport const a = 1\n")
  write('src/modules/b.ts', "import './a.js'\nexport const b = 1\n")
  write('tests/unit/a.test.ts', "import '../../src/modules/a.js'\n" + passing)
  const base = commit()
  const plan = (draft = 'false') =>
    node('plan.ts', {
      QA_EVENT: 'pull_request',
      QA_TARGET: 'develop',
      QA_DRAFT: draft,
      QA_BASE_SHA: base,
      QA_HEAD_SHA: commit(),
    }).stdout
  return { ...made, plan }
}

test('a deleted or renamed source file is never treated as a text change', (t) => {
  const { root, git, plan } = planned(t)
  git('mv', 'src/modules/b.ts', 'src/modules/b.md')
  assert.match(plan(), /Plano: codigo, todos os/)
  git('mv', 'src/modules/b.md', 'src/modules/b.ts')
  rmSync(join(root, 'src/modules/a.ts'))
  // The test still imports the deleted file by name, so nothing can be skipped.
  assert.match(plan('true'), /Plano: rascunho, todos os/)
})

test('a draft follows cyclic imports to the linked test', (t) => {
  const { write, plan } = planned(t)
  write('src/modules/b.ts', "import './a.js'\nexport const b = 2\n")
  assert.match(plan('true'), /Plano: rascunho, 1 testes/)
})

test('the local check runs only the changed tests after a broad change', (t) => {
  const { write, git, node, commit } = project(t)
  write('package-lock.json', '{"packages":{"":{}}}')
  write('npm.mjs', '')
  git('update-ref', 'refs/remotes/origin/develop', commit())
  write('src/core/rule.ts', 'export const rule = 1\n')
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
  const plan = JSON.stringify({ mode: 'rascunho', windows: false, tests, shards: [1] })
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
  assert.match(stuck.stderr, /Parado há 4 s: tests\/unit\/open\.test\.ts/)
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
  const { write, node } = project(t)
  write('quality/text-tests.json', '[]')
  const empty = node('verify.ts', { QA_PLATFORM: 'linux' })
  assert.equal(empty.status, 1)
  assert.match(empty.stdout, /Trabalho exigido sem sucesso: plan/)
})
