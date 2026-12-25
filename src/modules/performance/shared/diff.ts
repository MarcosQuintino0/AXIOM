import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'

import type { Comparacao } from '../../../contracts/performance.js'
import { digest } from '../../../core/shared/hash.js'
import { maskSecrets, secretValues } from '../../../tools/performance/server.js'
import type { LoadedPerformanceMission } from './mission.js'
import { isCacheFolder, listFiles } from './tree.js'
import { versionEnv } from './versions.js'

const EXTENSIONS = new Set(
  // Languages and configuration.
  (
    'java kt kts scala groovy gradle xml properties yml yaml toml conf json json5 jsonc sql ' +
    'js mjs cjs ts mts cts jsx tsx py go rs rb ru php cs csproj vb fs c h cpp hpp swift m ' +
    'ex exs erl clj cljs dart lua pl pm sh graphql gql webmanifest ' +
    // Pages, page templates and styles. Blade templates already end in ".php".
    'html htm xhtml vue svelte astro mdx ejs hbs handlebars mustache pug jade njk liquid twig ' +
    'j2 jinja jinja2 ftl ftlh vm jsp jspx jspf tag tld erb rhtml haml slim cshtml vbhtml razor ' +
    'aspx ascx master phtml eex heex leex css scss sass less styl'
  )
    .split(' ')
    .map((name) => '.' + name),
)
const NAMES = new Set(['Dockerfile', 'Makefile', 'go.mod', 'Gemfile', 'Rakefile', 'Procfile'])
/** Written by running or compiling, so a difference in them says nothing about the change. */
const BYPRODUCTS = /(\.(log|pyc|class|tsbuildinfo)|(^|\/)\.eslintcache)$/i
const MAX_NAMED = 5
/**
 * Written by building or testing. They are left out only at the root of the version or of one of
 * its projects: deeper, "build" or "coverage" are ordinary source folders, such as a page route.
 */
const GENERATED = [
  'target',
  'build',
  'out',
  'dist',
  'coverage',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.output',
  '.astro',
  '.docusaurus',
  '.expo',
]
const IGNORED = [...GENERATED, 'logs', 'log', 'data', 'dados']
// Git for Windows rejects the device path that node:os calls devNull.
const NO_CONFIG = process.platform === 'win32' ? 'NUL' : '/dev/null'
const BINARIES = /\.(jar|war|ear)$/i

const PROJECT_FILES =
  /^(package\.json|pom\.xml|build\.gradle(\.kts)?|go\.mod|Cargo\.toml|pyproject\.toml|setup\.py|.+\.csproj)$/

/** Folders served as they are, where a framework writes what it compiled. */
const SERVED = ['public', 'static', 'wwwroot']

const isProjectRoot = (folder: string) =>
  readdirSync(folder).some((name) => PROJECT_FILES.test(name))

/**
 * True when a folder with an ignored name is kept: below `src/`, or an output name that is neither
 * at the root of the version nor at the root of a project.
 */
export const keepsOutputNames =
  (folder: string) =>
  (parents: readonly string[], name: string): boolean =>
    parents.includes('src') ||
    (parents.length > 0 &&
      GENERATED.includes(name) &&
      !parents.some((name) => SERVED.includes(name)) &&
      !isProjectRoot(join(folder, ...parents)))

const isSourceFile = (path: string) =>
  EXTENSIONS.has(extname(path).toLowerCase()) || NAMES.has(basename(path))

/** Files of a version folder, without outputs, logs or data. */
function versionFiles(folder: string, excluded: readonly string[] = []): string[] {
  const skipped = excluded
    .map((path) => relative(folder, path).replaceAll('\\', '/'))
    .filter((path) => path && !path.startsWith('..') && !isAbsolute(path))
  return listFiles(folder, { skip: IGNORED, isSource: keepsOutputNames(folder) }).filter(
    (path) => !skipped.some((prefix) => path.startsWith(prefix + '/')),
  )
}

/** Source and configuration files of a version folder. */
const sourceFiles = (folder: string, excluded?: readonly string[]) =>
  versionFiles(folder, excluded).filter(isSourceFile)

/** True for a file inside a cache or a build output, which a diff never shows. */
function isGeneratedPath(path: string): boolean {
  const folders = path.split('/').slice(0, -1)
  return folders.some((name, index) => {
    const parents = folders.slice(0, index)
    // A saved diff does not say where the projects are: only the root and dot folders are sure.
    const output = GENERATED.includes(name) && (index === 0 || name.startsWith('.'))
    return isCacheFolder(name, parents) || output
  })
}

const SECTION = /^diff --git "?[ab]\/(.*?)"? "?[ab]\//
const BINARY_LINE = /^Binary file (?:added|removed|changed): (.+) [0-9a-f]{16}$/

/**
 * A saved diff without the files of caches and build outputs, so that a comparison measured before
 * they were ignored does not have to be measured again. The saved file is left as it was.
 */
export function withoutGenerated(diff: string): string {
  let skipping = false
  const kept = diff.split('\n').filter((line) => {
    const binary = BINARY_LINE.exec(line)
    if (binary) return !isGeneratedPath(binary[1]!)
    const section = SECTION.exec(line)
    if (section) skipping = isGeneratedPath(section[1]!)
    return !skipping
  })
  const text = kept.join('\n')
  return text && diff.endsWith('\n') && !text.endsWith('\n') ? text + '\n' : text
}

/** What a diff needs from a mission; the screen side has no k6 folder. */
export interface DiffSource {
  cwd: string
  /** Folder of the mission artifacts, never part of a diff. */
  dir: string
  mission: {
    versoes: LoadedPerformanceMission['mission']['versoes']
    pasta_k6?: string | undefined
    segredos_k6?: string[] | undefined
  }
}

const versionFolder = (loaded: DiffSource, name: string) =>
  resolve(loaded.cwd, loaded.mission.versoes[name]!.pasta)

const bytes = (path: string) => (existsSync(path) ? readFileSync(path) : undefined)

/** Copy only the files that differ into `a/` and `b/`, so the diff shows relative paths. */
function stage(root: string, before: string, after: string, files: readonly string[]): void {
  for (const side of ['a', 'b']) mkdirSync(join(root, side))
  for (const file of files) {
    const [left, right] = [join(before, file), join(after, file)]
    const [old, changed] = [bytes(left), bytes(right)]
    if (old && changed && old.equals(changed)) continue
    for (const [side, source, content] of [
      ['a', left, old],
      ['b', right, changed],
    ] as const) {
      if (!content) continue
      const target = join(root, side, file)
      mkdirSync(dirname(target), { recursive: true })
      copyFileSync(source, target)
    }
  }
}

function gitDiff(root: string): string {
  const settings = ['core.autocrlf=false', 'core.safecrlf=false', 'core.quotepath=false']
  const args = settings.flatMap((value) => ['-c', value])
  args.push('diff', '--no-index', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames')
  args.push('--no-prefix', '--', 'a', 'b')
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 50_000_000,
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: NO_CONFIG },
  })
  // With --no-index, 1 means "there are differences".
  if (result.status !== 0 && result.status !== 1)
    throw new Error('git diff falhou: ' + (result.error?.message ?? result.stderr.slice(0, 500)))
  return result.stdout
}

const same = (left: Buffer | undefined, right: Buffer | undefined) =>
  left !== undefined && right !== undefined && left.equals(right)

export interface VersionChange {
  /** Masked text diff; empty when no compared file differs. */
  text: string
  /** Files that differ between the folders and are not part of the text diff. */
  leftOut: string[]
}

/** What differs between the folders of two versions. */
export function diffVersions(loaded: DiffSource, original: string, changed: string): VersionChange {
  const [before, after] = [versionFolder(loaded, original), versionFolder(loaded, changed)]
  const k6 = loaded.mission.pasta_k6
  const excluded = [loaded.dir, ...(k6 ? [resolve(loaded.cwd, k6)] : [])]
  const all = [...new Set([before, after].flatMap((folder) => versionFiles(folder, excluded)))]
  const leftOut = all
    .filter((file) => !isSourceFile(file) && !BYPRODUCTS.test(file))
    .filter((file) => !same(bytes(join(before, file)), bytes(join(after, file))))
  const root = mkdtempSync(join(tmpdir(), 'qa-perf-diff-'))
  try {
    stage(root, before, after, all.filter(isSourceFile).sort())
    const secrets = [original, changed].flatMap((name) =>
      secretValues(versionEnv(loaded, name), loaded.mission.segredos_k6),
    )
    const text = gitDiff(root)
    return { text: text.trim() ? maskSecrets(text, secrets) : '', leftOut }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/** "a.bin, b.bin e mais 2", naming at most five files. */
function named(files: readonly string[]): string {
  const shown = [...files].sort().slice(0, MAX_NAMED).join(', ')
  return files.length > MAX_NAMED ? `${shown} e mais ${files.length - MAX_NAMED}` : shown
}

/** Why there is nothing to measure, naming the files that differ but are not compared. */
export function nothingToCompare(
  original: string,
  changed: string,
  leftOut: readonly string[],
  what = 'código ou configuração',
): Error {
  const versions = `as versões "${original}" e "${changed}"`
  return new Error(
    leftOut.length
      ? `Entre ${versions} só mudam arquivos que a ferramenta não compara: ${named(leftOut)}. Se a mudança está neles, ela não pode ser medida.`
      : `Não há diferença de ${what} entre ${versions}. Aponte a versão alterada para a cópia que tem a mudança.`,
  )
}

/** Sentence for files that change beside the diff. */
export const leftOutWarning = (leftOut: readonly string[]) =>
  `estes arquivos também mudam entre as versões e não entram no diff: ${named(leftOut)}`

/** Masked diff between the folders of two versions. Throws when no compared file differs. */
export function versionDiff(
  loaded: DiffSource,
  original: string,
  changed: string,
  warn?: (message: string) => void,
): string {
  const { text, leftOut } = diffVersions(loaded, original, changed)
  if (!text) throw nothingToCompare(original, changed, leftOut)
  if (leftOut.length) warn?.(leftOutWarning(leftOut))
  return text
}

/** Save the diff next to its comparison and describe it for the comparison file. */
export function saveDiff(
  loaded: Pick<DiffSource, 'dir'>,
  id: string,
  text: string,
  folder = 'comparacoes',
): NonNullable<Comparacao['mudanca']> {
  const arquivo = `${folder}/${id}.diff`
  mkdirSync(join(loaded.dir, folder), { recursive: true })
  writeFileSync(join(loaded.dir, arquivo), text)
  return { arquivo, sha256: digest(text) }
}

/** Warning when a packaged file that will run is older than some source beside it. */
export function staleBinaryWarnings(loaded: DiffSource, name: string): string[] {
  const folder = versionFolder(loaded, name)
  const newest = Math.max(
    0,
    ...sourceFiles(folder, [loaded.dir]).map((file) => statSync(join(folder, file)).mtimeMs),
  )
  return loaded.mission.versoes[name]!.comando.filter((argument) => BINARIES.test(argument))
    .filter((argument) => {
      const path = resolve(folder, argument)
      return existsSync(path) && statSync(path).mtimeMs < newest
    })
    .map(
      (argument) =>
        `atenção: em "${name}", ${argument} é mais antigo que alguma fonte da pasta. Gere o pacote de novo se a mudança não estiver nele.`,
    )
}
