import { execFile } from 'node:child_process'
import { lstat, readdir } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

import type {
  EvidenceGap,
  FileChange,
  PatchHunk,
  Relevance,
  RepositoryEvidence,
  RepositorySpec,
} from './evidence-types.js'
import { boundedText, redact, safeLabel, safeRelative, scopedPath } from './safety.js'

const exec = promisify(execFile)
const refName = /^(?:[a-f0-9]{7,64}|[A-Za-z0-9_][A-Za-z0-9_./-]{0,179})$/i
const regularMode = /^(?:100[0-7]{3}|000000)$/

/** Accept only declared commit identifiers or branch names supported by the local reader. */
function validRef(ref: unknown): ref is string {
  return (
    typeof ref === 'string' &&
    refName.test(ref) &&
    !ref.includes('..') &&
    !ref
      .split('/')
      .some((part) => !part || part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock'))
  )
}

function gitEnvironment() {
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^git_/i.test(key)),
  )
  return {
    ...environment,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    GIT_NO_LAZY_FETCH: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_OPTIONAL_LOCKS: '0',
  }
}

type GitCommand = 'rev-parse' | 'diff' | 'merge-base' | 'log'
const readCommands = new Set<GitCommand>(['rev-parse', 'diff', 'merge-base', 'log'])
const fullHash = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/

// Only fixed queries below may construct argv. No mission or agent supplies Git options.
async function runGit(
  directory: string,
  commandArguments: [GitCommand, ...string[]],
  maxBuffer = 512 * 1024,
) {
  if (!readCommands.has(commandArguments[0])) throw Error('Git somente leitura')
  const { stdout } = await exec(
    'git',
    [
      '--no-pager',
      '--literal-pathspecs',
      `--git-dir=${directory}`,
      '-c',
      'core.bare=true',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'core.hooksPath=',
      '-c',
      'core.attributesFile=',
      '-c',
      'diff.submodule=short',
      ...commandArguments,
    ],
    {
      cwd: path.dirname(directory),
      env: gitEnvironment(),
      timeout: 5000,
      maxBuffer,
      windowsHide: true,
    },
  )
  return stdout
}

/** Resolve a declared reference to an immutable commit hash. */
export async function resolveRef(directory: string, ref: string) {
  if (!validRef(ref)) throw Error('Referência inválida')
  const value = (
    await runGit(directory, ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], 1024)
  ).trim()
  if (!fullHash.test(value)) throw Error('Hash de commit inválido')
  return value
}

/** Verify that the first commit is an ancestor of the second. */
export async function isAncestor(directory: string, before: string, after: string) {
  if (!fullHash.test(before) || !fullHash.test(after)) throw Error('Intervalo Git inválido')
  await runGit(directory, ['merge-base', '--is-ancestor', before, after], 1024)
}

/** Read a bounded commit history for one repository-relative file. */
export async function fileHistory(directory: string, good: string, bad: string, file: string) {
  if (!fullHash.test(good) || !fullHash.test(bad) || !safeRelative(file))
    throw Error('Consulta Git inválida')
  return runGit(
    directory,
    [
      'log',
      '--full-history',
      '--format=%H%x00%ct%x00%s',
      '--no-notes',
      '-n',
      '41',
      good + '..' + bad,
      '--',
      file,
    ],
    256 * 1024,
  )
}

async function verifyGitStorage(directory: string) {
  const pending = ['refs', 'objects', 'info'].map((name) => path.join(directory, name))
  let entriesSeen = 0
  for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
    const entries = await readdir(current, { withFileTypes: true }).catch((error) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return []
      throw error
    })
    entriesSeen += entries.length
    if (entriesSeen > 100_000) throw new Error('git-metadata-limit')
    for (const entry of entries) {
      if (entry.isDirectory()) pending.push(path.join(current, entry.name))
      else if (!entry.isFile()) throw new Error('unsupported-git-storage')
    }
  }
}

/** Resolve a workspace repository and check the Git directory before reading history. */
async function verifyGitDirectory(root: string, relative: string) {
  const gitPath = [relative === '.' ? '' : relative, '.git'].filter(Boolean).join('/')
  const directory = await scopedPath(root, gitPath)
  if (!(await lstat(directory)).isDirectory()) throw new Error('unsupported-git-directory')
  const configPath = await scopedPath(root, `${gitPath}/config`)
  const config = await boundedText(configPath, 64 * 1024)
  if (
    /^\uFEFF?\s*\[\s*(?:include|includeif|extensions)(?=[\s".\]])/im.test(config) ||
    /^\s*(?:worktree|promisor)\s*=/im.test(config)
  )
    throw new Error('unsupported-git-configuration')
  for (const entry of [
    'HEAD',
    'objects',
    'objects/info',
    'refs',
    'info',
    'packed-refs',
    'shallow',
    'commondir',
    'objects/info/alternates',
  ]) {
    try {
      await scopedPath(root, `${gitPath}/${entry}`)
      if (entry === 'commondir' || entry.endsWith('/alternates'))
        throw new Error('external-git-storage')
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
    }
  }
  await verifyGitStorage(directory)
  return directory
}

function area(repository: string, name: string): FileChange['layer'] {
  const normalized = (value: string) => value.toLowerCase().split(/[/. _-]+/)
  const fileParts = normalized(name)
  const repoParts = normalized(repository)
  for (const parts of [fileParts, repoParts]) {
    if (
      parts.some((part) => ['frontend', 'ui', 'client', 'web', 'browser', 'mobile'].includes(part))
    )
      return 'frontend'
    if (
      parts.some((part) =>
        [
          'backend',
          'api',
          'server',
          'service',
          'services',
          'database',
          'db',
          'migrations',
        ].includes(part),
      )
    )
      return 'backend'
  }
  if (/\.(?:jsx|tsx|vue|svelte|css|scss|html)$/i.test(name)) return 'frontend'
  return 'unknown'
}

function rawFiles(raw: string) {
  const fields = raw.split('\0')
  const result = []
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const modes = /^:(\d{6}) (\d{6}) [a-f0-9]+ [a-f0-9]+ ([AMDT])$/.exec(fields[index] ?? '')
    const file = fields[index + 1]
    if (
      !modes ||
      !file ||
      !modes[3] ||
      file.includes('\\') ||
      safeRelative(file) !== file ||
      !regularMode.test(modes[1] ?? '') ||
      !regularMode.test(modes[2] ?? '')
    )
      continue
    result.push({ file, status: modes[3] })
  }
  return { files: result, excluded: Math.floor((fields.length - 1) / 2) - result.length }
}

function parseHunks(patch: string): PatchHunk[] {
  const hunks = []
  for (const section of redact(patch)
    .split(/(?=^@@ )/m)
    .slice(1, 7)) {
    const lines = section.trimEnd().split('\n')
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(lines.shift() ?? '')
    if (!match) continue
    const text = lines
      .slice(0, 18)
      .map((line) => line.slice(0, 400))
      .join('\n')
    hunks.push({ oldStart: Number(match[1]), newStart: Number(match[2]), text })
  }
  return hunks
}

interface GitReport {
  changes: FileChange[]
  provenance: RepositoryEvidence[]
  gaps: EvidenceGap[]
  relevance: Relevance
}

interface RevisionPair extends RepositoryEvidence {
  directory: string
}

const diffOptions: [GitCommand, ...string[]] = [
  'diff',
  '--no-ext-diff',
  '--no-textconv',
  '--no-renames',
  '--no-color',
  '--ignore-submodules=all',
]

async function readPatch(
  pair: RevisionPair,
  entry: { file: string; status: string },
  gaps: EvidenceGap[],
) {
  const { file, status } = entry
  const { path: relative, directory, base, head, repository: label } = pair
  const source = relative === '.' ? file : `${relative}/${file}`
  const change: FileChange = {
    repository: label,
    source,
    layer: area(label, file),
    status,
    hunks: [],
  }
  try {
    const patch = await runGit(
      directory,
      [...diffOptions, '--no-function-context', '--unified=2', base, head, '--', file],
      128 * 1024,
    )
    change.hunks = parseHunks(patch)
    if (patch.includes('Binary files ')) gaps.push({ code: 'binary-change', source })
    if ((patch.match(/^@@ /gm)?.length ?? 0) > change.hunks.length || /^.{401}/m.test(patch)) {
      gaps.push({ code: 'git-hunks-clipped', source })
    }
  } catch {
    gaps.push({ code: 'git-patch-unavailable', source })
  }
  return change
}

async function inspectRepository(root: string, repo: RepositorySpec, report: GitReport) {
  const { changes, gaps, relevance, provenance } = report
  const relative = safeRelative(repo?.path, { dot: true })
  if (!repo || !relative || !validRef(repo.base) || !validRef(repo.head)) {
    gaps.push({ code: 'invalid-git-scope' })
    return
  }
  const label = safeLabel(repo.name, 80) || relative
  try {
    const directory = await verifyGitDirectory(root, relative)
    const [base, head] = await Promise.all([
      resolveRef(directory, repo.base),
      resolveRef(directory, repo.head),
    ])
    const raw = await runGit(directory, [
      ...diffOptions,
      '--raw',
      '--diff-filter=AMDT',
      '-z',
      base,
      head,
      '--',
    ])
    const { files, excluded } = rawFiles(raw)
    if (excluded) gaps.push({ code: 'git-paths-omitted', source: label })
    if (files.length > 20) gaps.push({ code: 'git-change-limit', source: label })
    const selected = files
      .sort((left, right) => relevance(right.file) - relevance(left.file))
      .slice(0, 20)

    const evidence = { repository: label, path: relative, base, head }
    provenance.push(evidence)
    const pair = { ...evidence, directory }
    for (let index = 0; index < selected.length; index += 4) {
      const batch = await Promise.all(
        selected.slice(index, index + 4).map((entry) => readPatch(pair, entry, gaps)),
      )
      changes.push(...batch)
    }
  } catch {
    gaps.push({ code: 'git-unavailable', source: label })
  }
}

/** Read bounded diffs from the declared Git references. */
export async function gitEvidence(
  root: string,
  repositories: readonly RepositorySpec[] | undefined,
  relevance: Relevance,
  gaps: EvidenceGap[],
) {
  const changes: FileChange[] = []
  const provenance: RepositoryEvidence[] = []
  if (!repositories || !Array.isArray(repositories)) return { changes, provenance }
  if (repositories.length > 4) gaps.push({ code: 'repository-limit' })
  const scoped: readonly RepositorySpec[] = repositories.slice(0, 4)

  const report = { changes, provenance, gaps, relevance }
  for (const repo of scoped) await inspectRepository(root, repo, report)
  return { changes, provenance }
}

export { validRef, verifyGitDirectory }
