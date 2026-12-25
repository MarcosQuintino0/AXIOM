import { existsSync, mkdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import type { Rodada } from '../../../contracts/performance.js'
import { read, save } from '../../../core/persistence/json.js'
import { now } from '../../../core/shared/clock.js'
import { runK6 } from '../../../tools/performance/k6.js'
import { secretValues } from '../../../tools/performance/server.js'
import type { LoadedPerformanceMission } from '../shared/mission.js'
import { checkId, withServer } from '../shared/versions.js'
import { roundFingerprint } from './fingerprint.js'
import { type QuickCalls, runQuick } from './quick.js'
import { K6_IMAGE } from './safety.js'

/** Folder of one round inside the mission. */
export const roundDir = (loaded: LoadedPerformanceMission, id: string) =>
  join(loaded.dir, 'rodadas', id)

export interface RoundInput {
  id: string
  versao: string
  teste: string
  /** Present in a quick round: the calls sent by the CLI itself, without k6. */
  chamadas?: QuickCalls
}

/** The rate the scripts plan must be a real number inside the authorized limit. */
export function checkPlannedRate(loaded: LoadedPerformanceMission): void {
  const { ambiente_k6: env, limites } = loaded.mission
  if (limites.requisicoes_por_segundo < 1)
    throw new Error('limites.requisicoes_por_segundo precisa ser pelo menos 1')
  const text = env?.REQUISICOES_POR_SEGUNDO
  if (text === undefined) return
  const planned = Number(text)
  if (!Number.isFinite(planned) || planned <= 0)
    throw new Error('ambiente_k6.REQUISICOES_POR_SEGUNDO precisa ser um número positivo')
  if (planned > limites.requisicoes_por_segundo)
    throw new Error('ambiente_k6.REQUISICOES_POR_SEGUNDO passa do limite autorizado')
}

function k6Input(loaded: LoadedPerformanceMission, input: RoundInput, dir: string) {
  const { mission } = loaded
  checkPlannedRate(loaded)
  return {
    image: K6_IMAGE,
    scripts: resolve(loaded.cwd, mission.pasta_k6),
    test: input.teste,
    output: dir,
    rps: Math.floor(mission.limites.requisicoes_por_segundo),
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

interface Execution {
  codigo: number
  versao: string
  teste: string
  impressao: string
}

/** A saved round is only reused for the same version, test and code. */
function savedRound(dir: string, input: RoundInput, impressao: string): Rodada {
  const file = join(dir, 'execucao.json')
  const done = existsSync(file) ? read<Partial<Execution>>(file) : {}
  if (done.versao !== input.versao || done.teste !== input.teste || done.impressao !== impressao)
    throw new Error(
      `Já existe uma rodada "${input.id}" de outra versão, outro teste ou outro código. Use outro --id.`,
    )
  return read<Rodada>(join(dir, 'rodada.json'))
}

/** Restore, start, measure and stop. An identical round already saved with the id is reused. */
export async function runRound(
  loaded: LoadedPerformanceMission,
  input: RoundInput,
): Promise<Rodada> {
  const dir = roundDir(loaded, checkId(input.id))
  const saved = join(dir, 'rodada.json')
  const impressao = roundFingerprint(loaded, input.versao, input.teste, input.chamadas)
  if (existsSync(saved)) return savedRound(dir, input, impressao)
  mkdirSync(dir, { recursive: true })
  const inicio = now()
  const measured = await withServer(loaded, input.versao, join(dir, 'servidor.log'), (env) =>
    input.chamadas
      ? runQuick({
          calls: input.chamadas,
          base: loaded.mission.api.endereco,
          env,
          dir,
          rps: loaded.mission.limites.requisicoes_por_segundo,
          timeoutMs: loaded.mission.limites.minutos * 60_000,
        })
      : runK6(k6Input(loaded, input, dir)),
  )
  const path = (file: string) => relative(loaded.dir, file).replaceAll('\\', '/')
  const round: Rodada = {
    id: input.id,
    versao: input.versao,
    teste: input.teste,
    inicio,
    ...measured.metrics,
    log: path(measured.logFile),
    resumo: path(measured.summaryFile),
  }
  checkRate(loaded, round)
  const execution: Execution = {
    codigo: measured.exitCode,
    versao: input.versao,
    teste: input.teste,
    impressao,
  }
  save(join(dir, 'execucao.json'), execution)
  save(saved, round)
  return round
}
