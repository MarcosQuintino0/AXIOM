import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { relative, sep } from 'node:path'

import { inspectIntegrity, isFix } from './gates/integrity.js'
import { enforceIntegrity } from './gates/integrity-loss.js'

function git(...args: string[]) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 32 * 1024 * 1024,
  })
}

function optionalGit(...args: string[]) {
  try {
    return git(...args).trim()
  } catch {
    return ''
  }
}

function baseRevision() {
  const revision = process.env.QA_BASE_SHA
  if (!revision) return optionalGit('merge-base', 'HEAD', 'origin/develop')
  if (!/^[a-f0-9]{40}$/i.test(revision))
    throw new Error('Invalid QA_BASE_SHA. Supply a full commit SHA.')
  return git('rev-parse', '--verify', revision + '^{commit}').trim()
}

function readWorkingTree() {
  const files = new Map<string, string>()
  for (const root of ['src', 'skills', 'engineering-skills', 'tests']) {
    if (!existsSync(root)) continue
    const entries = readdirSync(root, { recursive: true, withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile()) continue
      const path = relative('.', entry.parentPath + sep + entry.name)
        .split(sep)
        .join('/')
      if (root === 'tests' && !/\.[cm]?[jt]sx?$/.test(path)) continue
      files.set(path, readFileSync(path, 'utf8'))
    }
  }
  return files
}

function baseTests(sha: string, current: Map<string, string>) {
  // Index unchanged files without spawning one Git process per test file.
  const paths = git('ls-tree', '--name-only', '-r', '-z', sha, '--', 'tests').split('\0')
  const changed = new Set(
    git('diff', '--no-renames', '--name-only', '-z', sha, '--', 'tests').split('\0'),
  )
  const base = new Map<string, string>()
  for (const path of paths) {
    if (!/\.[cm]?[jt]sx?$/.test(path)) continue
    const unchanged = changed.has(path) ? undefined : current.get(path)
    base.set(path, unchanged ?? git('show', sha + ':' + path))
  }
  return base
}

function check() {
  const branch = process.env.GITHUB_HEAD_REF || optionalGit('branch', '--show-current')
  const sha = baseRevision()
  const subjects = sha ? git('log', '--no-merges', '--format=%s', sha + '..HEAD').split('\n') : []
  const fix = isFix(branch, '') || subjects.some((subject) => isFix('', subject))
  const current = readWorkingTree()
  const base = sha ? baseTests(sha, current) : undefined
  const report = inspectIntegrity(current, base, fix)
  const reviewFile = 'quality/integrity-reviews/' + sha + '.json'
  const input: unknown =
    sha && existsSync(reviewFile)
      ? JSON.parse(readFileSync(reviewFile, 'utf8').replace(/^\uFEFF/, ''))
      : []
  const reviewed = enforceIntegrity(report, input)
  return { ...report, reviewed, base: sha || null, fix }
}

function run() {
  try {
    return check()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      base: null,
      fix: null,
      errors: ['Integrity check unavailable: ' + message],
      warnings: [],
    }
  }
}

const report = run()
mkdirSync('artifacts/engineering', { recursive: true })
writeFileSync('artifacts/engineering/integrity.json', JSON.stringify(report, null, 2) + '\n')
for (const warning of report.warnings) console.warn('Warning: ' + warning)
for (const error of report.errors) console.error('Error: ' + error)
console.log(
  'Integrity: ' + report.errors.length + ' blockers, ' + report.warnings.length + ' warnings.',
)
if (report.errors.length) process.exitCode = 1
