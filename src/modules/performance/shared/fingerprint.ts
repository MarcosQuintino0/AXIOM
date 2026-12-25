import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { digest } from '../../../core/shared/hash.js'
import type { LoadedPerformanceMission } from './mission.js'
import { listFiles } from './tree.js'

/** True for a path that exists and is a regular file. */
export const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

const PACKAGED = /\.(jar|war|ear|exe)$/i
/** Tools that compile before running, so the sources already determine what runs. */
const BUILDERS = /^(mvnw?|gradlew?)(\.(cmd|bat|exe))?$/i
const OUTPUTS = /(^|\/)(target|build|out)\//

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

/** A mission with declared versions, backend or frontend. */
export interface Versioned {
  cwd: string
  mission: Pick<LoadedPerformanceMission['mission'], 'versoes'>
}

/**
 * Declaration of a version plus what its command runs: the files it names, such as a jar, or the
 * whole folder when no packaged file identifies the code.
 */
export function versionDigest(loaded: Versioned, name: string): unknown[] {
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

/** Short identifier of a list of parts. */
export const short = (parts: unknown[]) => digest(JSON.stringify(parts)).slice(0, 16)
