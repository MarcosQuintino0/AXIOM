import { pathToFileURL } from 'node:url'

import { version } from '../../src/cli/documentation.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { git } from './base.js'

const base = 'refs/remotes/origin/develop'

function confirm(root: string, args: string[], develop: string) {
  if (!args.length) return null
  const [flag, sha] = args
  requireThat(
    flag === '--confirmar' && args.length === 2 && sha && /^[a-f0-9]{40}$/.test(sha),
    'Expected --confirmar <full merge commit SHA>',
  )
  requireThat(git(root, 'cat-file', '-t', sha) === 'commit', 'Expected a commit')
  requireThat(
    git(root, 'rev-list', '--count', sha, '--not', develop) === '0',
    'Commit not found in origin/develop. Fetch and verify the PR merge commit.',
  )
  return sha
}

function status(path: string) {
  try {
    const changes = git(
      path,
      '--no-optional-locks',
      'status',
      '--porcelain',
      '--untracked-files=normal',
    )
    return changes ? 'dirty' : 'clean'
  } catch {
    return 'unavailable'
  }
}

/** Parse NUL-separated paths, including whitespace, without exposing changed file names. */
export function worktrees(raw: string, inspect = status) {
  return raw
    .split('\0\0')
    .filter(Boolean)
    .map((entry) => {
      const fields = entry.split('\0')
      const field = (prefix: string) =>
        fields.find((s) => s.startsWith(prefix))?.slice(prefix.length)
      const path = field('worktree ')
      requireThat(path, 'Missing worktree path')
      return {
        path,
        branch: field('branch refs/heads/') ?? null,
        head: field('HEAD '),
        state: inspect(path),
      }
    })
}

/** Report local evidence only. Squashed heads need PR verification before any cleanup. */
export function delivery(root: string, args: string[]) {
  const develop = git(root, 'rev-parse', '--verify', base)
  const confirmed = confirm(root, args, develop)
  const head = git(root, 'rev-parse', 'HEAD')
  const trees = worktrees(git(root, 'worktree', 'list', '--porcelain', '-z'))
  const refs = git(
    root,
    'for-each-ref',
    '--format=%(refname) %(objectname)',
    'refs/heads',
    'refs/remotes/origin',
  )
  const branches = refs
    .split('\n')
    .filter((ref) => !/^refs\/(?:heads|remotes\/origin)\/(?:main|develop|HEAD) /.test(ref))
  const stash = git(root, 'stash', 'list', '--format=%H').split('\n').filter(Boolean)
  const attention = trees.filter((tree) => tree.branch || tree.state !== 'clean')
  return {
    build: version() + '+g' + head.slice(0, 12),
    head,
    develop,
    confirmed,
    branches,
    stash,
    worktrees: attention,
    cleanDetached: trees.length - attention.length,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(delivery(process.cwd(), process.argv.slice(2)), null, 2))
}
