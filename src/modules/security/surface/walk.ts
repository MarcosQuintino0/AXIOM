import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, extname, join, relative, resolve, sep } from 'node:path'

import type { Lang, SourceFile } from './types.js'

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'vendor',
  'venv',
  '.venv',
  'env',
  '__pycache__',
  'target',
  '.next',
  '.nuxt',
  'coverage',
  '.qa',
  'bin',
  'obj',
  '.idea',
  '.gradle',
  'site-packages',
  'bower_components',
  '.terraform',
  '.cache',
  '.turbo',
  'storybook-static',
])
const EXTENSIONS: Readonly<Record<string, Lang>> = {
  '.js': 'js',
  '.jsx': 'js',
  '.ts': 'js',
  '.tsx': 'js',
  '.mjs': 'js',
  '.cjs': 'js',
  '.vue': 'js',
  '.py': 'py',
  '.java': 'java',
  '.kt': 'java',
  '.go': 'go',
  '.php': 'php',
  '.rb': 'rb',
  '.cs': 'cs',
  '.graphql': 'graphql',
  '.gql': 'graphql',
  '.yml': 'config',
  '.yaml': 'config',
  '.toml': 'config',
  '.env': 'config',
  '.ini': 'config',
  '.properties': 'config',
  '.conf': 'config',
}
const MAX_BYTES = 600_000
const MAX_FILES = 6000
const TEST_PATH =
  /(^|\/)(tests?|__tests__|spec|specs|e2e|fixtures|__mocks__)\/|\.(test|spec)\.[a-z]+$|_test\.(go|py)$/i
const MANIFESTS = new Set([
  'package.json',
  'requirements.txt',
  'pyproject.toml',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'go.mod',
  'composer.json',
  'Gemfile',
  'Pipfile',
])

export interface Collected {
  files: SourceFile[]
  manifests: { path: string; text: string }[]
  truncated: boolean
}

function displayPath(absolute: string, cwd: string) {
  const rel = relative(cwd, absolute)
  const outside = rel.startsWith('..') || resolve(rel) === rel
  return (outside ? absolute : rel).split(sep).join('/')
}

function languageOf(name: string): Lang | undefined {
  if (name.startsWith('.env') || name === 'Dockerfile') return 'config'
  if (/\.min\.[a-z]+$/.test(name)) return undefined
  return EXTENSIONS[extname(name).toLowerCase()]
}

function minified(text: string) {
  const lines = text.split('\n')
  return lines.length < 5 && text.length > 20_000
}

function* entries(root: string): Generator<string> {
  const stack = [root]
  while (stack.length) {
    const dir = stack.pop()!
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) stack.push(join(dir, entry.name))
      else if (entry.isFile()) yield join(dir, entry.name)
    }
  }
}

/** Read the source tree once. Heavy folders, binaries, minified bundles and huge files are skipped. */
export function collectSources(roots: readonly string[], cwd = process.cwd()): Collected {
  const result: Collected = { files: [], manifests: [], truncated: false }
  for (const root of roots) {
    const start = resolve(cwd, root)
    if (!existsSync(start)) continue
    const paths = statSync(start).isFile() ? [start] : entries(start)
    for (const file of paths) {
      if (result.files.length + result.manifests.length >= MAX_FILES) {
        result.truncated = true
        return result
      }
      addFile(result, file, cwd)
    }
  }
  return result
}

function addFile(result: Collected, file: string, cwd: string) {
  const name = basename(file)
  const lang = languageOf(name)
  const manifest = MANIFESTS.has(name) || name.endsWith('.csproj')
  if (!lang && !manifest) return
  if (statSync(file).size > MAX_BYTES) return
  const text = readFileSync(file, 'utf8')
  if (text.includes('\u0000') || minified(text)) return
  const path = displayPath(file, cwd)
  if (manifest) result.manifests.push({ path, text })
  if (lang)
    result.files.push({ path, lang, text, lines: text.split('\n'), isTest: TEST_PATH.test(path) })
}
