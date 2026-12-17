import { basename } from 'node:path'

import { isRecord } from '../../../contracts/record.js'
import type { DependencyInfo } from './types.js'

type Summary = Omit<DependencyInfo, 'lockfile'>

const RISKY_VERSION = /^(?:\*|latest|next|git|git\+|https?:|file:|github:|link:|workspace:\*)/i

function stringMap(source: unknown, key: string): Record<string, string> {
  const value = isRecord(source) ? source[key] : undefined
  const entries = isRecord(value) ? Object.entries(value) : []
  return Object.fromEntries(
    entries.flatMap(([name, item]) => (typeof item === 'string' ? [[name, item]] : [])),
  )
}

function jsonManifest(path: string, text: string): Summary {
  let manifest: unknown
  try {
    manifest = JSON.parse(text)
  } catch {
    return { file: path, ecosystem: 'json', direct: 0, dev: 0, risky: ['JSON inválido'] }
  }
  const dependencies = stringMap(manifest, 'require')
  const runtime = Object.keys(dependencies).length
    ? dependencies
    : stringMap(manifest, 'dependencies')
  const scripts = stringMap(manifest, 'scripts')
  const risky = Object.entries(runtime)
    .filter(([, version]) => RISKY_VERSION.test(version))
    .map(([name, version]) => name + '@' + version)
  for (const hook of ['preinstall', 'install', 'postinstall'])
    if (scripts[hook]) risky.push('script ' + hook)
  const dev = Object.keys({
    ...stringMap(manifest, 'devDependencies'),
    ...stringMap(manifest, 'require-dev'),
  })
  return {
    file: path,
    ecosystem: 'npm/composer',
    direct: Object.keys(runtime).length,
    dev: dev.length,
    risky: risky.slice(0, 6),
  }
}

interface LineRule {
  ecosystem: string
  entry: RegExp
  loose: RegExp
}

const LINE_RULES: Readonly<Record<string, LineRule>> = {
  'pom.xml': { ecosystem: 'maven', entry: /<artifactId>/, loose: /SNAPSHOT|LATEST|RELEASE/ },
  'build.gradle': {
    ecosystem: 'gradle',
    entry: /^\s*(?:implementation|api|compile|runtimeOnly)\b/,
    loose: /\+['"]|latest/,
  },
  'go.mod': { ecosystem: 'go', entry: /^\s*[\w./-]+\s+v\d/, loose: /\+incompatible|-0\.\d{14}/ },
  Gemfile: { ecosystem: 'ruby', entry: /^\s*gem\s/, loose: /git:|github:|>=/ },
  default: {
    ecosystem: 'python/nuget',
    entry: /^\s*[A-Za-z][\w.-]*\s*(?:[=<>~!]|$|\[)|PackageReference/,
    loose: /^[A-Za-z][\w.-]*\s*$|>=|\*|git\+/,
  },
}

function lineManifest(path: string, text: string): Summary {
  const name = basename(path)
  const rule =
    LINE_RULES[name === 'build.gradle.kts' ? 'build.gradle' : name] ?? LINE_RULES['default']!
  const entries = text.split('\n').filter((line) => rule.entry.test(line))
  const risky = entries
    .filter((line) => rule.loose.test(line))
    .map((line) => line.trim().slice(0, 50))
  return {
    file: path,
    ecosystem: rule.ecosystem,
    direct: entries.length,
    dev: 0,
    risky: risky.slice(0, 6),
  }
}

const LOCKFILES: Readonly<Record<string, readonly string[]>> = {
  'package.json': ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'],
  'pyproject.toml': ['poetry.lock', 'uv.lock'],
  Pipfile: ['Pipfile.lock'],
  'go.mod': ['go.sum'],
  'composer.json': ['composer.lock'],
  Gemfile: ['Gemfile.lock'],
}

/** Summarise dependency manifests: size, unpinned or remote versions and install hooks. */
export function dependencyInfo(
  path: string,
  text: string,
  exists: (path: string) => boolean,
): DependencyInfo {
  const name = basename(path)
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''
  const summary = name.endsWith('.json') ? jsonManifest(path, text) : lineManifest(path, text)
  const locks = LOCKFILES[name]
  const locked = locks
    ? locks.some((lock) => exists(dir + lock))
    : name === 'requirements.txt' && /==/.test(text)
  return { ...summary, lockfile: locked }
}
