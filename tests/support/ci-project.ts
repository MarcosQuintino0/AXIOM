import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

const scripts = resolve('scripts/ci')
const tsx = pathToFileURL(resolve('node_modules/tsx/dist/loader.mjs')).href
export const passing = "import test from 'node:test'\ntest('ok', () => {})\n"

/** A small repository with two tests, and ways of writing, committing and running the CI on it. */
export function project(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-ci-'))
  // Windows keeps the working folder of a process that is still ending, as after a stopped part.
  // The removal waits between a few retries, and it still fails if the folder stays held.
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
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
  write('quality/serial-files.json', '[]')
  return { root, write, git, node, commit }
}
