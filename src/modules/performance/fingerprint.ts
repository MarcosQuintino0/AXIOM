import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { digest } from '../../core/shared/hash.js'
import type { LoadedPerformanceMission } from './mission.js'

export interface FingerprintInput {
  teste: string
  api: string
  original: string
  alterada: string
}

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

/** Every script of the k6 project, because a shared helper or a load profile also changes a result. */
function scriptDigests(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.parentPath.includes('node_modules'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => relative(folder, path) + ':' + digest(readFileSync(path)))
}

/** Declaration of a version plus the content of the files its command runs, such as a jar. */
function versionDigest(loaded: LoadedPerformanceMission, name: string): unknown[] {
  const version = loaded.mission.versoes[name]
  if (!version) throw new Error('Versão não declarada na missão: ' + name)
  const folder = resolve(loaded.cwd, version.pasta)
  const files = version.comando
    .slice(1)
    .map((argument) => resolve(folder, argument))
    .filter(isFile)
  return [version, files.map((path) => digest(readFileSync(path)))]
}

/** Changes when scripts, load, commands or binaries change, so old rounds are never mixed in. */
export function fingerprint(loaded: LoadedPerformanceMission, input: FingerprintInput): string {
  const folder = resolve(loaded.cwd, loaded.mission.pasta_k6)
  if (!isFile(resolve(folder, input.teste)))
    throw new Error('Teste não encontrado na pasta_k6: ' + input.teste)
  const parts = [
    input.teste,
    input.api,
    loaded.mission.ambiente_k6 ?? {},
    scriptDigests(folder),
    versionDigest(loaded, input.original),
    versionDigest(loaded, input.alterada),
  ]
  return digest(JSON.stringify(parts)).slice(0, 16)
}
