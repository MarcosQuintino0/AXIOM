import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

import { version } from '../../src/cli/documentation.js'
import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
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

function gh(root: string, args: string[]) {
  return execFileSync('gh', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 20_000,
  })
}

function runsOf(text: string) {
  const rows: unknown = JSON.parse(text)
  requireThat(Array.isArray(rows) && rows.every(isRecord), 'Unexpected run list')
  return rows
}

/** What the push on develop says about a merge, as it is now. Never waits and never fails. */
function developRun(root: string, sha: string, run: typeof gh) {
  const query = ['run', 'list', '--commit', sha, '--branch', 'develop', '--event', 'push']
  try {
    const rows = runsOf(run(root, [...query, '--json', 'status,conclusion,url']))
    const done = rows.filter((row) => row.status === 'completed')
    const red = done.find((row) => !['success', 'skipped'].includes(String(row.conclusion)))
    if (red) return { state: 'vermelha', link: String(red.url) }
    const open = rows.find((row) => row.status !== 'completed')
    if (open) return { state: 'em andamento', link: String(open.url) }
    return { state: rows.length ? 'verde' : 'sem execução para este commit' }
  } catch {
    return { state: 'não consultada: confira na aba Actions' }
  }
}

/** Report evidence without changing anything. Squashed heads need PR verification before cleanup. */
export function delivery(root: string, args: string[], run = gh) {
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
  const cleanDetached = trees.filter((tree) => !tree.branch && tree.state === 'clean').length
  return {
    build: version() + '+g' + head.slice(0, 12),
    head,
    develop,
    confirmed,
    developRun: confirmed ? developRun(root, confirmed, run) : null,
    branches,
    stash,
    worktrees: trees,
    cleanDetached,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(delivery(process.cwd(), process.argv.slice(2)), null, 2))
}
