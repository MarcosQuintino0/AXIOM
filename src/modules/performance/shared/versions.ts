import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

import { secretValues, startServer } from '../../../tools/performance/server.js'
import { healthCheck } from './health.js'
import { healthUrl, type LoadedPerformanceMission } from './mission.js'

/** What starting a version of the backend needs from a mission. */
export interface Startable {
  cwd: string
  mission: Pick<
    LoadedPerformanceMission['mission'],
    'versoes' | 'api' | 'restaurar' | 'segredos_k6'
  >
}

/** Environment a version starts with. */
export function versionEnv(
  loaded: { mission: Pick<Startable['mission'], 'versoes'> },
  name: string,
): NodeJS.ProcessEnv {
  const version = loaded.mission.versoes[name]
  if (!version) throw new Error(`Versão não declarada na missão: ${name}`)
  return { ...process.env, ...version.ambiente }
}

/** Identifiers become folder names, so they stay simple. */
export function checkId(id: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(id))
    throw new Error('Identificador inválido (use letras, números, ponto, hífen): ' + id)
  return id
}

/** Return the data to the starting state, when the mission says how. */
function restoreData(loaded: Startable): void {
  const [program, ...args] = loaded.mission.restaurar ?? []
  if (!program) return
  const result = spawnSync(program, args, {
    cwd: loaded.cwd,
    encoding: 'utf8',
    timeout: 15 * 60_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.status !== 0)
    throw new Error(
      'A restauração dos dados falhou: ' +
        (result.error?.message ?? result.stderr?.trim().slice(-500)),
    )
}

/** Run a task while one version is up. The process is always stopped afterwards. */
export async function withServer<T>(
  loaded: Startable,
  version: string,
  logFile: string,
  task: (env: NodeJS.ProcessEnv) => Promise<T>,
): Promise<T> {
  const env = versionEnv(loaded, version)
  const declared = loaded.mission.versoes[version]!
  restoreData(loaded)
  // Read by `startServer`, which lives outside this module.
  const health = { health: healthCheck(loaded.mission.api) }
  const server = await startServer({
    ...health,
    folder: resolve(loaded.cwd, declared.pasta),
    command: declared.comando,
    env,
    healthUrl: healthUrl(loaded.mission.api),
    logFile,
    secrets: secretValues(env, loaded.mission.segredos_k6),
  })
  try {
    return await task(env)
  } finally {
    await server.stop()
  }
}
