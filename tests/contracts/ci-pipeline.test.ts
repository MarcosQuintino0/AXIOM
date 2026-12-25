import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

  assert.equal(node('times.ts', {}, 'artifacts').status, 0)
  assert.match(readFileSync(join(root, 'quality/test-times.json'), 'utf8'), /tests\/unit\/b/)

  write('tests/unit/c.test.ts', passing)
  const missing = node('verify.ts', env)
  assert.equal(missing.status, 1)
  assert.match(missing.stdout, /Arquivo não rodou: tests\/unit\/c/)

  write('tests/unit/c.test.ts', "import test from 'node:test'\ntest('no', () => { throw 1 })\n")
  write('tests/unit/d.test.ts', "import test from 'node:test'\ntest.skip('later')\n")
  const failed = node('shard.ts', { PLAN: plan, SHARD: '1', QA_COVERAGE: 'false' })
  assert.equal(failed.status, 1)
  assert.match(failed.stderr, /Problema em tests\/unit\/c[\s\S]*Problema em tests\/unit\/d/)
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
