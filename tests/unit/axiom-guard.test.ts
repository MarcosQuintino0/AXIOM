import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { after, test } from 'node:test'

import { Gate, type Guard } from '../../src/modules/axiom/guard.js'

// Synthetic repositories only, isolated from the person's own Git settings.
const root = mkdtempSync(join(tmpdir(), 'axiom-guard-'))
writeFileSync(join(root, 'empty-config'), '')
for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete process.env[name]
Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: join(root, 'empty-config'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Synthetic',
  GIT_AUTHOR_EMAIL: 'synthetic@example.invalid',
  GIT_COMMITTER_NAME: 'Synthetic',
  GIT_COMMITTER_EMAIL: 'synthetic@example.invalid',
})
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))

function git(folder: string, ...args: string[]) {
  const result = spawnSync('git', ['-C', folder, ...args], { encoding: 'utf8' })
  return { code: result.status, out: result.stdout.trim(), err: result.stderr }
}
function must(folder: string, ...args: string[]) {
  const result = git(folder, ...args)
  assert.equal(result.code, 0, `git ${args.join(' ')}: ${result.err}`)
  return result.out
}
function change(folder: string, name = 'file.txt') {
  appendFileSync(join(folder, name), 'line\n')
  must(folder, 'add', name)
}
let count = 0
const fresh = (prefix: string) => join(root, `${prefix}-${++count}`).replaceAll('\\', '/')

/** A bare remote with one commit, and a clone of it. */
function fixture() {
  const remote = fresh('remote')
  const clone = fresh('clone')
  must(root, 'init', '--bare', '-b', 'main', remote)
  must(root, 'clone', remote, clone)
  must(clone, 'switch', '-c', 'main')
  change(clone)
  must(clone, 'commit', '-m', 'first')
  must(clone, 'push', '-u', 'origin', 'main')
  return { remote, clone, gate: new Gate(fresh('home')) }
}
const locked: Guard = { commit: 'blocked', push: 'blocked' }
const free: Guard = { commit: 'allowed', push: 'allowed' }
const head = (folder: string, ref = 'HEAD') => must(folder, 'rev-parse', ref)

test('the lock refuses commit and push in every usual form, and unlock releases', async () => {
  const { remote, clone, gate } = fixture()
  change(clone)
  must(clone, 'commit', '-m', 'local work')
  const before = head(clone)
  const published = head(remote, 'main')
  assert.deepEqual(await gate.read(clone), free)
  assert.deepEqual(await gate.apply(clone, locked), locked)
  change(clone)
  for (const args of [
    ['commit', '-m', 'x'],
    ['commit', '--no-verify', '-m', 'x'],
    ['commit', '--amend', '-m', 'x'],
    ['commit', '--amend', '--no-verify', '--no-edit'],
    ['push'],
    ['push', '--no-verify'],
    ['push', 'origin', 'main'],
    ['push', '--force', remote, 'main'],
    ['push', remote, 'HEAD:refs/heads/other'],
  ])
    assert.notEqual(git(clone, ...args).code, 0, args.join(' '))
  assert.equal(head(clone), before)
  assert.equal(head(remote, 'main'), published)
  assert.equal(git(remote, 'rev-parse', '--verify', 'other').code, 128)
  assert.deepEqual(await gate.apply(clone, free), free)
  must(clone, 'commit', '-m', 'released')
  must(clone, 'push')
  assert.equal(head(remote, 'main'), head(clone))
})

test('commit and push are locked separately', async () => {
  const { remote, clone, gate } = fixture()
  await gate.apply(clone, { commit: 'allowed', push: 'blocked' })
  change(clone)
  must(clone, 'commit', '-m', 'ok')
  assert.notEqual(git(clone, 'push').code, 0)
  await gate.apply(clone, { commit: 'blocked', push: 'allowed' })
  change(clone)
  assert.notEqual(git(clone, 'commit', '-m', 'no').code, 0)
  must(clone, 'push')
  assert.equal(head(remote, 'main'), head(clone))
})

test('reading and updating stay free while locked', async () => {
  const { remote, clone, gate } = fixture()
  const other = fresh('other')
  must(root, 'clone', remote, other)
  must(clone, 'branch', 'existing')
  await gate.apply(clone, locked)
  change(other)
  must(other, 'commit', '-m', 'from elsewhere')
  must(other, 'push')
  must(clone, 'fetch')
  must(clone, 'pull', '--ff-only')
  assert.equal(head(clone), head(other))
  must(clone, 'switch', 'existing')
  must(clone, 'switch', '-c', 'new-branch')
  must(clone, 'switch', 'main')
  change(clone)
  must(clone, 'stash')
  must(clone, 'stash', 'pop')
  assert.notEqual(git(clone, 'commit', '-m', 'no').code, 0)
})

test('a worktree of the locked clone is locked too', async () => {
  const { clone, gate } = fixture()
  await gate.apply(clone, locked)
  const tree = fresh('tree')
  must(clone, 'worktree', 'add', '-b', 'side', tree)
  change(tree)
  assert.notEqual(git(tree, 'commit', '-m', 'no').code, 0)
  assert.notEqual(git(tree, 'push', 'origin', 'side').code, 0)
  assert.deepEqual(await gate.read(tree), locked)
})

test('a previous core.hooksPath comes back after unlock', async () => {
  const { clone, gate } = fixture()
  must(clone, 'config', 'core.hooksPath', 'my-hooks')
  await gate.apply(clone, locked)
  await gate.apply(clone, locked)
  assert.notEqual(must(clone, 'config', 'core.hooksPath'), 'my-hooks')
  await gate.apply(clone, free)
  assert.equal(must(clone, 'config', 'core.hooksPath'), 'my-hooks')
  assert.equal(git(clone, 'config', 'axiom.previousHooksPath').code, 1)
})

test('refuses a pushurl, a subfolder and a folder that is not a repository', async () => {
  const { remote, clone, gate } = fixture()
  must(clone, 'config', 'remote.origin.pushurl', remote)
  await assert.rejects(gate.apply(clone, { commit: 'allowed', push: 'blocked' }), /pushurl/)
  assert.equal((await gate.read(clone)).push, 'allowed')
  must(clone, 'config', '--unset', 'remote.origin.pushurl')
  mkdirSync(join(clone, 'sub'))
  const plain = fresh('plain')
  mkdirSync(plain)
  for (const folder of [join(clone, 'sub'), plain, join(root, 'missing')]) {
    await assert.rejects(gate.read(folder), /não é a raiz/)
    await assert.rejects(gate.apply(folder, locked), /não é a raiz/)
  }
  assert.equal(git(clone, 'config', 'core.hooksPath').code, 1)
})

test('the state comes from the clone, not from memory', async () => {
  const { clone, gate } = fixture()
  await gate.apply(clone, locked)
  must(clone, 'config', '--unset', 'core.hooksPath')
  assert.deepEqual(await gate.read(clone), { commit: 'allowed', push: 'blocked' })
  must(clone, 'config', 'remote.origin.pushurl', 'elsewhere')
  assert.deepEqual(await gate.read(clone), free)
})

test('unpushed local work does not stop stash and new branches', async () => {
  const { clone, gate } = fixture()
  change(clone)
  must(clone, 'commit', '-m', 'not pushed yet')
  await gate.apply(clone, locked)
  change(clone)
  must(clone, 'stash')
  must(clone, 'switch', '-c', 'from-local-work')
})

test('push is also refused to the other remotes of the clone', async () => {
  const { clone, gate } = fixture()
  const backup = fresh('backup')
  must(root, 'init', '--bare', '-b', 'main', backup)
  must(clone, 'remote', 'add', 'backup', backup)
  await gate.apply(clone, locked)
  assert.notEqual(git(clone, 'push', 'backup', 'main').code, 0)
})

test('a lock whose hook file is gone is not reported as blocked', async () => {
  const home = fresh('home')
  const { clone } = fixture()
  const gate = new Gate(home)
  await gate.apply(clone, locked)
  rmSync(join(home, 'hooks'), { recursive: true })
  assert.equal((await gate.read(clone)).commit, 'allowed')
})

test('a lock made from another AXIOM folder is seen and can be released', async () => {
  const { clone, gate } = fixture()
  await gate.apply(clone, locked)
  const second = new Gate(fresh('home'))
  assert.equal((await second.read(clone)).commit, 'blocked')
})

test('the commit lock keeps the other hooks of the clone working', async () => {
  const { clone, gate } = fixture()
  const hook = join(clone, '.git', 'hooks', 'pre-push')
  writeFileSync(hook, '#!/bin/sh\nexit 1\n')
  chmodSync(hook, 0o755)
  change(clone)
  must(clone, 'commit', '-m', 'work')
  await gate.apply(clone, { commit: 'blocked', push: 'allowed' })
  assert.notEqual(git(clone, 'push').code, 0, 'the clone pre-push hook must still run')
})

test('a relative AXIOM folder and a worktree setting never give a false lock', async () => {
  const { clone } = fixture()
  const home = relative(process.cwd(), fresh('home'))
  await new Gate(home).apply(clone, locked)
  change(clone)
  assert.notEqual(git(clone, 'commit', '-m', 'refused').code, 0)
  must(clone, 'config', 'extensions.worktreeConfig', 'true')
  must(clone, 'config', '--worktree', 'core.hooksPath', '.git/hooks')
  assert.equal((await new Gate(home).read(clone)).commit, 'allowed')
})

test('a hooks path from an older lock does not come back', async () => {
  const { clone, gate } = fixture()
  must(clone, 'config', 'core.hooksPath', '.husky')
  await gate.apply(clone, locked)
  must(clone, 'config', '--unset', 'core.hooksPath')
  await gate.apply(clone, locked)
  await gate.apply(clone, { commit: 'allowed', push: 'allowed' })
  assert.equal(git(clone, 'config', '--local', '--get', 'core.hooksPath').code, 1)
})
