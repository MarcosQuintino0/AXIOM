import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'

import { digest } from '../../core/shared/hash.js'
import type { LoadedPerformanceMission } from './mission.js'
import { listFiles } from './tree.js'

export interface FingerprintInput {
  teste: string
  api: string
  original: string
  alterada: string
}

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

const PACKAGED = /\.(jar|war|ear|exe)$/i
/** Tools that compile before running, so the sources already determine what runs. */
const BUILDERS = /^(mvnw?|gradlew?)(\.(cmd|bat|exe))?$/i
const OUTPUTS = /(^|\/)(target|build|out)\//

/** Every script of the k6 project, because a shared helper or a load profile also changes a result. */
function scriptDigests(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.parentPath.includes('node_modules'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => relative(folder, path) + ':' + digest(readFileSync(path)))
}

/** Sources and classes of a version folder, without logs or data. */
function folderDigests(folder: string, builder: boolean): string[] {
  const rules = {
    skip: ['logs', 'log', 'data', 'dados'],
    isSource: (parents: readonly string[]) => parents.includes('src'),
  }
  return listFiles(folder, rules)
    .filter((path) => !path.endsWith('.log') && !(builder && OUTPUTS.test(path)))
    .map((path) => path + ':' + digest(readFileSync(join(folder, path))))
}

/**
 * Declaration of a version plus what its command runs: the files it names, such as a jar, or the
 * whole folder when no packaged file identifies the code.
 */
function versionDigest(loaded: LoadedPerformanceMission, name: string): unknown[] {
  const version = loaded.mission.versoes[name]
  if (!version) throw new Error('Versão não declarada na missão: ' + name)
  const folder = resolve(loaded.cwd, version.pasta)
  const files = version.comando
    .slice(1)
    .map((argument) => resolve(folder, argument))
    .filter(isFile)
  const builder = BUILDERS.test(basename(version.comando[0] ?? ''))
  const identified = !builder && files.some((path) => PACKAGED.test(path))
  return [
    version,
    files.map((path) => digest(readFileSync(path))),
    identified ? [] : folderDigests(folder, builder),
  ]
}

/** Scripts and load shared by every round of a test. */
function testParts(loaded: LoadedPerformanceMission, teste: string): unknown[] {
  const folder = resolve(loaded.cwd, loaded.mission.pasta_k6)
  if (!isFile(resolve(folder, teste))) throw new Error('Teste não encontrado na pasta_k6: ' + teste)
  return [teste, loaded.mission.ambiente_k6 ?? {}, scriptDigests(folder)]
}

const short = (parts: unknown[]) => digest(JSON.stringify(parts)).slice(0, 16)

/** Changes when scripts, load, commands or code change, so old rounds are never mixed in. */
export function fingerprint(loaded: LoadedPerformanceMission, input: FingerprintInput): string {
  return short([
    ...testParts(loaded, input.teste),
    input.api,
    versionDigest(loaded, input.original),
    versionDigest(loaded, input.alterada),
  ])
}

/** Identity of one round: the test and the version that produced it. */
export function roundFingerprint(
  loaded: LoadedPerformanceMission,
  versao: string,
  teste: string,
): string {
  return short([...testParts(loaded, teste), versionDigest(loaded, versao)])
}
