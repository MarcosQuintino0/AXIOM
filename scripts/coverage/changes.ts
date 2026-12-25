import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Paths use Git's repository-relative spelling. Only lines on the new side are measurable. */
export interface SourceChange {
  path: string
  previous?: string
  kind: 'added' | 'modified' | 'renamed' | 'deleted' | 'untracked'
  lines: number[]
  binary: boolean
}

function git(root: string, ...args: string[]) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  })
}

function addedLines(patch: string) {
  const lines: number[] = []
  for (const hunk of patch.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(hunk[1])
    const size = Number(hunk[2] ?? 1)
    for (let offset = 0; offset < size; offset++) lines.push(start + offset)
  }
  return lines
}

function changeKind(status: string) {
  switch (status[0]) {
    case 'A':
      return 'added'
    case 'D':
      return 'deleted'
    case 'M':
      return 'modified'
    case 'R':
      return 'renamed'
    default:
      throw new Error('Unsupported Git change: ' + status)
  }
}

function parseChanges(raw: string): SourceChange[] {
  if (!raw) return []
  // Git emits a NUL-delimited name table followed by patches in the same order.
  // Reading paths from the table preserves spaces, tabs, non-ASCII names and renames.
  const separator = raw.indexOf('\0\0')
  if (separator === -1) throw new Error('Incomplete Git diff')
  const names = raw.slice(0, separator).split('\0')
  const patches = raw
    .slice(separator + 2)
    .split(/^diff --git /m)
    .slice(1)
  const changes: SourceChange[] = []
  let index = 0
  while (index < names.length) {
    const header = names[index++]
    const kind = changeKind(header?.split(' ').at(-1) ?? '')
    const previous = kind === 'renamed' ? names[index++] : undefined
    const path = names[index++]
    const patch = patches[changes.length]
    if (!path || !patch) throw new Error('Git path and patch counts do not match')
    changes.push({
      path,
      kind,
      ...(previous && { previous }),
      lines: addedLines(patch),
      binary: /^Binary files /m.test(patch),
    })
  }
  if (changes.length !== patches.length) throw new Error('Unexpected Git patch count')
  return changes
}

function untrackedFile(root: string, path: string): SourceChange {
  const file = join(root, path)
  if (!lstatSync(file).isFile()) throw new Error('Unsupported untracked entry: ' + path)
  const contents = readFileSync(file, 'utf8')
  const lines = contents.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return {
    path,
    kind: 'untracked',
    binary: contents.includes('\0'),
    lines: lines.map((_, index) => index + 1),
  }
}

const tracked = [
  'src',
  'scripts/gates',
  'scripts/coverage',
  'scripts/engineering',
  'scripts/generators',
  'scripts/observatory',
  'scripts/ci',
  'scripts/integrar.ts',
]

/** Compare a verified commit with the checkout, including local files not yet staged. */
export function sourceChanges(root: string, revision: string | undefined) {
  if (!revision || !/^[a-f0-9]{7,40}$/i.test(revision))
    throw new Error('Set QA_BASE_SHA to a commit SHA (7 to 40 hexadecimal digits).')
  const base = git(root, 'rev-parse', '--verify', revision + '^{commit}').trim()
  const head = git(root, 'rev-parse', 'HEAD').trim()
  const raw = git(
    root,
    'diff',
    '--raw',
    '-z',
    '--patch',
    '--find-renames',
    '--unified=0',
    '--inter-hunk-context=0',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    base,
    '--',
    ...tracked,
  )
  const changes = parseChanges(raw)
  for (const path of git(
    root,
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    ...tracked,
  ).split('\0')) {
    if (path) changes.push(untrackedFile(root, path))
  }
  return { base, head, changes }
}
