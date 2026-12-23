import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Tela } from '../../../contracts/performance.js'
import { save } from '../../../core/persistence/json.js'
import { now } from '../../../core/shared/clock.js'
import type { LoadedPerformanceMission } from '../mission.js'
import { checkId, withServer } from '../rounds.js'
import { assertSafeToLoad } from '../safety.js'
import { type Capture, type CaptureInput, captureScreen } from './capture.js'
import { REMOTE_GAP_MS, REMOTE_MAX_VISITS, screenEnvironment } from './environment.js'
import { expandScript, parseScreenScript, type ScreenScript } from './script.js'

export interface ScreenRequest {
  script: unknown
  ambiente: string
  versao?: string | undefined
  id: string
}

/** Steps that touch containers, processes and browsers, replaceable in tests. */
export interface ScreenDeps {
  assertSafe: typeof assertSafeToLoad
  serve: typeof withServer
  capture: (input: CaptureInput) => Promise<Capture>
}

const DEPS: ScreenDeps = { assertSafe: assertSafeToLoad, serve: withServer, capture: captureScreen }

export interface ScreenResult {
  tela: Tela
  /** Folder with tela.json and the two pictures. */
  pasta: string
  /** Writes and sockets the browser refused. */
  bloqueadas: string[]
}

function captureInput(
  loaded: LoadedPerformanceMission,
  request: ScreenRequest,
  script: ScreenScript,
): CaptureInput {
  const environment = screenEnvironment(loaded.mission, request.ambiente, request.versao)
  if (!environment.local && script.visitas > REMOTE_MAX_VISITS)
    throw new Error(`Fora desta máquina são no máximo ${REMOTE_MAX_VISITS} visitas`)
  return {
    environment,
    script,
    ...expandScript(script, process.env),
    ...(environment.local ? { api: loaded.mission.api.endereco } : {}),
    gapMs: environment.local ? 0 : REMOTE_GAP_MS,
  }
}

async function capture(
  loaded: LoadedPerformanceMission,
  input: CaptureInput,
  versao: string | undefined,
  log: string,
  deps: ScreenDeps,
): Promise<Capture> {
  if (!input.environment.local || !versao) return deps.capture(input)
  deps.assertSafe(loaded, [versao])
  return deps.serve(loaded, versao, log, () => deps.capture(input))
}

function record(request: ScreenRequest, input: CaptureInput, taken: Capture, inicio: string): Tela {
  const { visitas, mediana_ms, visita_da_imagem, navegador } = taken
  return {
    formato: 'performance-tela-v1',
    id: request.id,
    nome: input.script.nome,
    ambiente: input.environment.nome,
    local: input.environment.local,
    versao: request.versao ?? null,
    api: input.script.api,
    inicio,
    visitas,
    mediana_ms,
    navegador,
    imagens: { tela: `telas/${request.id}/tela.png`, rede: `telas/${request.id}/rede.png` },
    visita_da_imagem,
  }
}

/** Open the screen that uses an API and record its pictures and times as evidence. */
export async function runScreen(
  loaded: LoadedPerformanceMission,
  request: ScreenRequest,
  deps: ScreenDeps = DEPS,
): Promise<ScreenResult> {
  const parent = join(loaded.dir, 'telas')
  const pasta = join(parent, checkId(request.id))
  if (existsSync(pasta))
    throw new Error(`Já existe uma tela com o identificador "${request.id}". Use outro --id.`)
  const input = captureInput(loaded, request, parseScreenScript(request.script))
  mkdirSync(parent, { recursive: true })
  const inicio = now()
  const log = join(parent, request.id + '.servidor.log')
  const taken = await capture(loaded, input, request.versao, log, deps)
  const tela = record(request, input, taken, inicio)
  mkdirSync(pasta)
  writeFileSync(join(pasta, 'tela.png'), taken.tela)
  writeFileSync(join(pasta, 'rede.png'), taken.rede)
  save(join(pasta, 'tela.json'), tela)
  return { tela, pasta, bloqueadas: taken.bloqueadas }
}

/** Plain summary of a recorded screen. */
export function describeScreen({ tela, pasta, bloqueadas }: ScreenResult): string {
  const times = tela.visitas.map((visit) => visit.tempo_ms)
  const failed = tela.visitas.filter((visit) => visit.status >= 300)
  return [
    `Tela ${tela.id} (${tela.nome}) no ambiente ${tela.ambiente}: ${tela.api}`,
    `Tempos no navegador: ${times.join(', ')} ms. Mediana ${tela.mediana_ms} ms; as imagens são da visita ${tela.visita_da_imagem + 1} (${times[tela.visita_da_imagem]} ms).`,
    ...(failed.length
      ? [`Atenção: ${failed.length} visita(s) com status ${failed[0]!.status}, fora de 2xx.`]
      : []),
    ...(bloqueadas.length ? ['Bloqueadas no navegador: ' + bloqueadas.join('; ')] : []),
    'Evidências em: ' + pasta,
  ].join('\n')
}
