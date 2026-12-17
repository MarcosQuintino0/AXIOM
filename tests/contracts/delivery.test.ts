import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { git } from '../../scripts/engineering/base.js'
import { delivery, worktrees } from '../../scripts/engineering/delivery.js'

test('local delivery checks ancestry separately from the worktree and never publishes or removes work', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa delivery '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const run = (...args: string[]) => git(root, ...args)
  run('init', '-q', '-b', 'develop')
  run('config', 'user.name', 'QA')
  run('config', 'user.email', 'qa@example.invalid')
  const commit = (msg: string) => run('commit', '--no-gpg-sign', '--allow-empty', '-m', msg)
  commit('base')
  const first = run('rev-parse', 'HEAD')
  run('update-ref', 'refs/remotes/origin/develop', first)
  run('branch', 'main')
  run('branch', 'pending')
  run('update-ref', 'refs/remotes/origin/pending', first)
  run('switch', '-q', '-c', 'task')
  writeFileSync(join(root, 'private.txt'), 'confidential')
  run('add', 'private.txt')
  run('stash', 'push', '-q')
  const stash = run('rev-parse', 'refs/stash')
  commit('not yet delivered')
  const task = run('rev-parse', 'HEAD')
  const report = delivery(root, [])
  assert.equal(report.confirmed, null)
  assert.equal(report.worktrees[0]?.state, 'clean')
  assert.deepEqual(report.stash, [stash])
  assert.match(report.build, new RegExp('\\+g' + task.slice(0, 12) + '$'))
  assert.deepEqual(report.branches, [
    'refs/heads/pending ' + first,
    'refs/heads/task ' + task,
    'refs/remotes/origin/pending ' + first,
  ])
  assert.throws(() => delivery(root, ['--confirmar', task]), /not found/)
  assert.throws(
    () => delivery(root, ['--confirmar', run('rev-parse', 'HEAD^{tree}')]),
    /Expected a commit/,
  )
  for (const args of [
    ['--publish', first],
    ['--confirmar'],
    ['--confirmar', 'HEAD'],
    ['--confirmar', first, 'extra'],
  ])
    assert.throws(() => delivery(root, args), /Expected --confirmar/)
  run('switch', '-q', '--detach')
  commit('detached only')
  const detached = delivery(root, [])
  assert.equal(detached.worktrees[0]?.head, run('rev-parse', 'HEAD'))
  assert.equal(detached.worktrees[0]?.state, 'clean')
  assert.equal(detached.worktrees[0]?.branch, null)
  assert.equal(detached.cleanDetached, 1)
  run('switch', '-q', 'develop')
  commit('squashed')
  const merged = run('rev-parse', 'HEAD')
  commit('later')
  run('update-ref', 'refs/remotes/origin/develop', 'HEAD')
  writeFileSync(join(root, 'private.txt'), 'confidential')
  const checked = delivery(root, ['--confirmar', merged])
  assert.equal(checked.confirmed, merged)
  assert.notEqual(checked.develop, merged)
  assert.equal(checked.worktrees[0]?.state, 'dirty')
  assert.doesNotMatch(JSON.stringify(checked), /private|confidential/)
  assert.throws(() => delivery(root, ['--confirmar', task]), /not found/)
  assert.equal(run('rev-parse', 'refs/stash'), stash)
  assert.equal(run('status', '--porcelain'), '?? private.txt')
  assert.equal(run('remote'), '')
})

test('detached and unavailable worktrees retain paths even with spaces and newlines', () => {
  const raw = 'worktree /a b\nnext\0HEAD abc\0detached\0\0worktree /gone\0branch refs/heads/old\0\0'
  const trees = worktrees(raw)
  assert.equal(trees[0]?.branch, null)
  assert.equal(trees[0]?.path, '/a b\nnext')
  assert.equal(trees[1]?.branch, 'old')
  assert.equal(trees[1]?.state, 'unavailable')
  assert.throws(() => worktrees('HEAD abc\0'), /Missing worktree path/)
})
