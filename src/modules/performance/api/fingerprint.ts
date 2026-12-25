import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { digest } from '../../../core/shared/hash.js'
import { isFile, short, versionDigest } from '../shared/fingerprint.js'
import type { LoadedPerformanceMission } from '../shared/mission.js'
import { QUICK_TEST } from './statistics.js'

export interface FingerprintInput {
  teste: string
  /** Calls of a quick proof, which take the place of the k6 scripts. */
  chamadas?: unknown
  api: string
  original: string
  alterada: string
}

/** Every script of the k6 project, because a shared helper or a load profile also changes a result. */
function scriptDigests(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.parentPath.includes('node_modules'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => relative(folder, path) + ':' + digest(readFileSync(path)))
}

/** Scripts and load shared by every round of a test. */
function testParts(
  loaded: LoadedPerformanceMission,
  { teste, chamadas }: Pick<FingerprintInput, 'teste' | 'chamadas'>,
): unknown[] {
  if (teste === QUICK_TEST) return [teste, chamadas]
  const folder = resolve(loaded.cwd, loaded.mission.pasta_k6)
  if (!isFile(resolve(folder, teste))) throw new Error('Teste não encontrado na pasta_k6: ' + teste)
  return [teste, loaded.mission.ambiente_k6 ?? {}, scriptDigests(folder)]
}

/** Changes when scripts, load, commands or code change, so old rounds are never mixed in. */
export function fingerprint(loaded: LoadedPerformanceMission, input: FingerprintInput): string {
  return short([
    ...testParts(loaded, input),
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
  chamadas?: unknown,
): string {
  return short([...testParts(loaded, { teste, chamadas }), versionDigest(loaded, versao)])
}
