import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import type { Rodada } from '../../contracts/performance.js'
import { read, save } from '../../core/persistence/json.js'
import { now } from '../../core/shared/clock.js'
import { runK6 } from '../../tools/performance/k6.js'
import { secretValues, startServer } from '../../tools/performance/server.js'
import { healthUrl, type LoadedPerformanceMission } from './mission.js'
import { K6_IMAGE, versionEnv } from './safety.js'

/** Folder of one round inside the mission. */
export const roundDir = (loaded: LoadedPerformanceMission, id: string) =>
  join(loaded.dir, 'rodadas', id)

/** Identifiers become folder names, so they stay simple. */
export function checkId(id: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(id))
    throw new Error('Identificador inválido (use letras, números, ponto, hífen): ' + id)
  return id
}

/** Return the data to the starting state, when the mission says how. */
export function restoreData(loaded: LoadedPerformanceMission): void {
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
  loaded: LoadedPerformanceMission,
  version: string,
  logFile: string,
  task: (env: NodeJS.ProcessEnv) => Promise<T>,
): Promise<T> {
  const env = versionEnv(loaded, version)
  const declared = loaded.mission.versoes[version]!
  restoreData(loaded)
  const server = await startServer({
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

export interface RoundInput {
  id: string
  versao: string
  teste: string
}

function k6Input(loaded: LoadedPerformanceMission, input: RoundInput, dir: string) {
  const { mission } = loaded
  const planned = Number(mission.ambiente_k6?.REQUISICOES_POR_SEGUNDO ?? 0)
  if (planned > mission.limites.requisicoes_por_segundo)
    throw new Error('ambiente_k6.REQUISICOES_POR_SEGUNDO passa do limite autorizado')
  return {
    image: K6_IMAGE,
    scripts: resolve(loaded.cwd, mission.pasta_k6),
    test: input.teste,
    output: dir,
    address: mission.api.endereco,
    env: mission.ambiente_k6 ?? {},
    secretNames: mission.segredos_k6 ?? [],
    secrets: secretValues(process.env, mission.segredos_k6),
    timeoutMs: mission.limites.minutos * 60_000,
  }
}

/** Refuse results produced above the authorized rate. */
function checkRate(loaded: LoadedPerformanceMission, round: Rodada): void {
  const limit = loaded.mission.limites.requisicoes_por_segundo
  if (round.requisicoes_por_segundo > limit * 1.1)
    throw new Error(
      `A rodada ${round.id} enviou ${round.requisicoes_por_segundo} req/s, acima do limite autorizado de ${limit}.`,
    )
}

/** True when k6 reported every threshold met, false when one failed. */
export function thresholdsMet(loaded: LoadedPerformanceMission, id: string): boolean | null {
  const file = join(roundDir(loaded, id), 'execucao.json')
  return existsSync(file) ? read<{ codigo: number }>(file).codigo === 0 : null
}

/** Restore, start, measure and stop. A round already saved with the same id is reused. */
export async function runRound(
  loaded: LoadedPerformanceMission,
  input: RoundInput,
): Promise<Rodada> {
  const dir = roundDir(loaded, checkId(input.id))
  const saved = join(dir, 'rodada.json')
  if (existsSync(saved)) return read<Rodada>(saved)
  mkdirSync(dir, { recursive: true })
  const inicio = now()
  const measured = await withServer(loaded, input.versao, join(dir, 'servidor.log'), () =>
    runK6(k6Input(loaded, input, dir)),
  )
  const path = (file: string) => relative(loaded.dir, file).replaceAll('\\', '/')
  const round: Rodada = {
    id: input.id,
    versao: input.versao,
    inicio,
    ...measured.metrics,
    log: path(measured.logFile),
    resumo: path(measured.summaryFile),
  }
  checkRate(loaded, round)
  save(join(dir, 'execucao.json'), { codigo: measured.exitCode })
  save(saved, round)
  return round
}
