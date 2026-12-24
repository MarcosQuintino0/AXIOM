import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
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
import { listFiles } from './tree.js'
import { versionEnv } from './versions.js'

const EXTENSIONS = new Set(
  (
    'java kt kts scala groovy gradle xml properties yml yaml toml conf json sql ' +
    'js mjs cjs ts mts cts jsx tsx py go rs rb php cs csproj html css ftl mustache vm sh'
  )
    .split(' ')
    .map((name) => '.' + name),
)
const NAMES = new Set(['Dockerfile', 'Makefile', 'go.mod'])
const IGNORED = ['target', 'build', 'out', 'dist', 'logs', 'log', 'data', 'dados']
// Git for Windows rejects the device path that node:os calls devNull.
const NO_CONFIG = process.platform === 'win32' ? 'NUL' : '/dev/null'
const BINARIES = /\.(jar|war|ear)$/i

const isSourceFile = (path: string) => EXTENSIONS.has(extname(path)) || NAMES.has(basename(path))

/** Source and configuration files of a version folder, without outputs, logs or data. */
function sourceFiles(folder: string, excluded: readonly string[] = []): string[] {
  const skipped = excluded
    .map((path) => relative(folder, path).replaceAll('\\', '/'))
    .filter((path) => path && !path.startsWith('..') && !isAbsolute(path))
  return listFiles(folder, { skip: IGNORED, isSource: (parents) => parents.includes('src') })
    .filter(isSourceFile)
    .filter((path) => !skipped.some((prefix) => path.startsWith(prefix + '/')))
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

/** Masked diff between the folders of two versions. Throws when nothing differs. */
export function versionDiff(loaded: DiffSource, original: string, changed: string): string {
  const [before, after] = [versionFolder(loaded, original), versionFolder(loaded, changed)]
  const k6 = loaded.mission.pasta_k6
  const excluded = [loaded.dir, ...(k6 ? [resolve(loaded.cwd, k6)] : [])]
  const files = new Set([...sourceFiles(before, excluded), ...sourceFiles(after, excluded)])
  const root = mkdtempSync(join(tmpdir(), 'qa-perf-diff-'))
  try {
    stage(root, before, after, [...files].sort())
    const text = gitDiff(root)
    if (!text.trim())
      throw new Error(
        `Não há diferença de código ou configuração entre as versões "${original}" e "${changed}". Aponte a versão alterada para a cópia que tem a mudança.`,
      )
    const secrets = [original, changed].flatMap((name) =>
      secretValues(versionEnv(loaded, name), loaded.mission.segredos_k6),
    )
    return maskSecrets(text, secrets)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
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
export function staleBinaryWarnings(loaded: LoadedPerformanceMission, name: string): string[] {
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
